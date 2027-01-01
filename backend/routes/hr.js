// routes/hr.js — the human resource pool
const peopleCache = require('../lib/peopleCache');
const { pool } = require('../db/pool');
const { sendStoredFile } = require('../lib/safeDownload');
const { lookupNstbResult, LookupError, makeLimiter } = require('../lib/nstbResult');
const { linkRuleHolders } = require('../lib/ruleHolders');
const { vocationalRuleFor, isStaleRule, occupationAtLevel, backfillVocationalRules } = require('../lib/vocationalRules');
const nstbLimit = makeLimiter();
const { authenticate, requireHRAccess, requireAdmin, requireSuperAdmin } = require('../middleware/auth');

/**
 * Skill levels as an order, for the optional cap on a qualification rule.
 *
 * 0 for anything unrecognised, including a blank: an occupation that records no
 * level cannot contradict a cap, and treating it as "above" would silently hide
 * every unlevelled trade from every capped rule.
 */
const LEVEL_RANK = (col) => `CASE lower(coalesce(${col}, ''))
  WHEN 'level 1' THEN 1 WHEN 'level 2' THEN 2 WHEN 'level 3' THEN 3
  WHEN 'professional' THEN 4 ELSE 0 END`;

/**
 * Who may train what, derived rather than stored.
 *
 * Four ways an occupation is granted, and they exist because the two examples
 * this was built from behave differently:
 *
 *   sector                 — a Diploma in Civil Engineering covers plumber,
 *                            mason, shuttering carpenter and building painter
 *                            alike, so the rule grants a whole sector.
 *   occupations            — the same idea where a sector is too wide, so the
 *                            rule names the trades explicitly.
 *   certificate_occupation — a Building Electrician Level 2 certificate
 *                            qualifies for Building Electrician and nothing
 *                            else. The trade is on the certificate, not in the
 *                            rule, so one rule covers every trade.
 *   (no rule)              — a trade certificate recorded before anyone wrote a
 *                            rule for it still names its occupation, and should
 *                            not be ignored for want of a rule.
 *
 * Then the human judgements on top: an `add` for someone whose field experience
 * earns them a trade the rules do not grant, a `remove` for someone who must
 * not be put forward for one the rules do. A `remove` wins over every grant,
 * including an `add` — the two together mean somebody changed their mind, and
 * the safer reading of "do not propose this person for this trade" is to obey.
 *
 * Derived on every read so that correcting a rule corrects everyone holding
 * that qualification. Storing the computed list would freeze it at the moment
 * it was written, and nobody would know which rows were stale.
 */
const ELIGIBILITY_CTE = `
  -- Qualifications that can qualify someone to train: everything but SLC / SEE and +2 (see isBasicEducation).
  eq AS (
    SELECT * FROM hr_qualifications
     WHERE NOT (coalesce(kind, 'Academic') = 'Academic' AND coalesce(stream, 'General') <> 'Vocational'
                AND education_level IN ('SLC/SEE', '+2/HSEB'))
  ),
  granted AS (
    SELECT q.person_id, o.id AS occupation_id
      FROM eq q
      JOIN hr_qualification_rules r ON r.id = q.rule_id AND r.is_active
      JOIN occupations o ON o.is_active AND o.sector = r.sector
     WHERE r.grant_scope = 'sector'
       AND (coalesce(r.max_level,'') = '' OR ${LEVEL_RANK('o.level')} <= ${LEVEL_RANK('r.max_level')})
    UNION
    SELECT q.person_id, ro.occupation_id
      FROM eq q
      JOIN hr_qualification_rules r ON r.id = q.rule_id AND r.is_active
      JOIN hr_rule_occupations ro ON ro.rule_id = r.id
      JOIN occupations o0 ON o0.id = ro.occupation_id
     WHERE r.grant_scope = 'occupations'
       -- A trade with no ladder level ("N/A", blank) is granted as itself even
       -- when levels are marked: the levels would otherwise match nothing.
       AND (coalesce(cardinality(ro.levels), 0) = 0 OR ${LEVEL_RANK('o0.level')} = 0)
    UNION
    -- Levels marked on a rule's trade: every occupation of that name at those levels.
    SELECT q.person_id, o2.id
      FROM eq q
      JOIN hr_qualification_rules r ON r.id = q.rule_id AND r.is_active
      JOIN hr_rule_occupations ro ON ro.rule_id = r.id AND cardinality(ro.levels) > 0
      JOIN occupations o1 ON o1.id = ro.occupation_id
      JOIN occupations o2 ON o2.is_active AND lower(trim(o2.name)) = lower(trim(o1.name))
                         AND o2.level = ANY(ro.levels)
     WHERE r.grant_scope = 'occupations'
    UNION
    SELECT q.person_id, q.occupation_id
      FROM eq q
      JOIN hr_qualification_rules r ON r.id = q.rule_id AND r.is_active
     WHERE r.grant_scope = 'certificate_occupation' AND q.occupation_id IS NOT NULL
    UNION
    SELECT q.person_id, q.occupation_id
      FROM eq q
     WHERE q.occupation_id IS NOT NULL
       AND (q.rule_id IS NULL OR q.stream = 'Vocational')
    UNION
    -- The NSTB ladder: a Plumber Level 2 certificate also teaches Plumber
    -- Level 1, a Level 3 teaches 1 to 3. Same trade name, any level at or below
    -- the certificate's. Only for certificates that name their own trade
    -- (no rule, or "whatever the certificate says"); a Technician
    -- certificate is not a rung and grants only its own occupation, above.
    SELECT q.person_id, o2.id
      FROM eq q
      LEFT JOIN hr_qualification_rules r ON r.id = q.rule_id
      JOIN occupations o1 ON o1.id = q.occupation_id
      JOIN occupations o2 ON o2.is_active AND lower(trim(o2.name)) = lower(trim(o1.name))
     WHERE q.occupation_id IS NOT NULL
       -- A vocational certificate always teaches its own trade, whatever its rule
       -- (deleted, deactivated, or left without trades) says; rules only add.
       AND (q.rule_id IS NULL OR q.stream = 'Vocational'
            OR (r.is_active AND r.grant_scope = 'certificate_occupation'))
       AND ${LEVEL_RANK('q.level')} > 0
       AND ${LEVEL_RANK('o2.level')} BETWEEN 1 AND ${LEVEL_RANK('q.level')}
  ),
  with_adds AS (
    SELECT person_id, occupation_id FROM granted
    UNION
    SELECT person_id, occupation_id FROM hr_person_occupations WHERE mode = 'add'
  ),
  -- Main-trainer grants a rule marks explicitly: every occupation of the trade's
  -- name at the marked main-trainer levels. Without them the team picker falls
  -- back to "one level above the class".
  main_granted AS (
    SELECT q.person_id, o2.id AS occupation_id
      FROM eq q
      JOIN hr_qualification_rules r ON r.id = q.rule_id AND r.is_active
      JOIN hr_rule_occupations ro ON ro.rule_id = r.id AND cardinality(ro.main_levels) > 0
      JOIN occupations o1 ON o1.id = ro.occupation_id
      JOIN occupations o2 ON o2.is_active AND lower(trim(o2.name)) = lower(trim(o1.name))
                         -- A trade with no levels (Barista) has nothing to match; listing main levels for it means main trainers are allowed.
                         AND (o2.level = ANY(ro.main_levels) OR o2.level IS NULL OR o2.level = 'N/A')
     WHERE r.grant_scope = 'occupations'
  ),
  -- Trades whose levels a rule has spelled out. Where one has, it is exact:
  -- no main-trainer levels listed means no main trainer for that trade.
  level_ruled AS (
    SELECT q.person_id, o2.id AS occupation_id
      FROM eq q
      JOIN hr_qualification_rules r ON r.id = q.rule_id AND r.is_active
      JOIN hr_rule_occupations ro ON ro.rule_id = r.id AND cardinality(ro.levels) > 0
      JOIN occupations o1 ON o1.id = ro.occupation_id
      JOIN occupations o2 ON o2.is_active AND lower(trim(o2.name)) = lower(trim(o1.name))
     WHERE r.grant_scope = 'occupations'
  ),
  eligible AS (
    SELECT w.person_id, w.occupation_id
      FROM with_adds w
     WHERE NOT EXISTS (
       SELECT 1 FROM hr_person_occupations x
        WHERE x.person_id = w.person_id AND x.occupation_id = w.occupation_id AND x.mode = 'remove')
  )`;

/**
 * SLC / SEE and +2 qualify nobody to train anything: someone with only these is support staff. The eligibility
 * query above leaves such rows out (the `eq` set), so a rule attached to one earlier, or by hand, grants
 * nothing. Nothing is deleted: the rows stay on the record, they just count for no trade.
 */
const BASIC_EDUCATION = ['SLC/SEE', '+2/HSEB'];
const isBasicEducation = (q) => !!q && (q.kind || 'Academic') === 'Academic' && q.stream !== 'Vocational'
  && BASIC_EDUCATION.includes(q.education_level);

/** Columns a person row is written from, in the order the SQL below expects. */
const PERSON_FIELDS = [
  'person_type', 'full_name', 'full_name_np', 'father_name', 'grandfather_name',
  'citizenship_no', 'citizenship_district', 'date_of_birth', 'gender', 'phone', 'email',
  'permanent_address', 'temporary_address', 'designation', 'photo', 'remarks', 'is_active',
  // Asked for by the EOI's Form 5 CV and nowhere else in the app.
  'profession', 'nationality', 'years_with_entity', 'professional_memberships', 'key_qualifications',
];
const personValues = (b) => PERSON_FIELDS.map(f =>
  f === 'is_active' ? (b.is_active !== false)
    : f === 'person_type' ? (b.person_type || 'Trainer')
    : f === 'nationality' ? (b.nationality || 'Nepali')
    : (b[f] ?? null));

/**
 * Whether this request's actor can vouch for a person record outright. An
 * editor's own additions/edits need a second pair of eyes; admin and
 * superadmin ARE that second pair, so their own saves count as reviewed.
 */
const isReviewer = (request) => request.user.role === 'admin' || request.user.role === 'superadmin';

/** What is missing from a qualification that must be complete, or null. */
function qualificationProblem(quals, personType) {
  // Same reading as streamOf() in src/constants/education.js.
  const stream = (q) => (q.stream === 'General' || q.stream === 'Vocational') ? q.stream
    : q.kind === 'Skill Test' ? 'Vocational'
    : q.kind && q.kind !== 'Academic' ? null
    : q.level && !q.education_level ? 'Vocational' : 'General';
  const list = quals.filter(Boolean);
  if (list.some(q => stream(q) === 'Vocational' && !q.occupation_id)) {
    return 'A vocational certificate needs its trade (occupation).';
  }
  const general = list.filter(q => stream(q) === 'General');
  if (personType !== 'Support Staff' && list.length && list.every(isBasicEducation)) {
    return 'SLC and +2 alone cannot qualify someone to train. Make them support staff, or add a qualification that does.';
  }
  if (general.some(q => !String(q.title || '').trim())) return 'Each general qualification needs its course / faculty.';
  if (general.some(q => !String(q.institution || '').trim())) return 'Each general qualification needs its college / institute.';
  return null;
}

const { eventsFor } = require('../lib/cvWording');
const { findDuplicate, duplicateMessage, findLikelyDuplicate, likelyMessage, confirmNotDuplicates } = require('../lib/hrDuplicates');

async function plugin(fastify, opts) {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireHRAccess);

  // ─── NSTB result lookup ─────────────────────────────────────────────────────
  // Fills a vocational certificate from the published skill-test result. Not
  // stored, and limited per user: see lib/nstbResult.js.
  fastify.post('/nstb-result', async (request, reply) => {
    if (!nstbLimit(request.user.id)) {
      return reply.code(429).send({ error: 'Too many lookups. Wait a few minutes and try again.' });
    }
    try {
      return await lookupNstbResult(request.body || {});
    } catch (e) {
      if (e instanceof LookupError) return reply.code(e.status).send({ error: e.message });
      throw e;
    }
  });

  // ─── Qualification rules ───────────────────────────────────────────────────

  fastify.get('/rules', async () => {
    const { rows } = await pool.query(`
      SELECT r.*,
             COALESCE(json_agg(json_build_object('id', o.id, 'name', o.name, 'sector', o.sector, 'level', o.level,
                                        'levels', coalesce(ro.levels, '{}'), 'main_levels', coalesce(ro.main_levels, '{}'))
                      ORDER BY o.name) FILTER (WHERE o.id IS NOT NULL), '[]') AS occupations,
             (SELECT COUNT(DISTINCT q.person_id)::int FROM hr_qualifications q WHERE q.rule_id = r.id) AS holders
        FROM hr_qualification_rules r
        LEFT JOIN hr_rule_occupations ro ON ro.rule_id = r.id
        LEFT JOIN occupations o ON o.id = ro.occupation_id AND o.is_active
       WHERE r.is_active
       GROUP BY r.id
       ORDER BY r.kind, r.name`);
    return rows;
  });

  const RULE_LEVELS = ['Level 1', 'Level 2', 'Level 3', 'Professional'];
  const saveRuleOccupations = async (client, ruleId, ids, levelsById = {}, mainById = {}) => {
    await client.query('DELETE FROM hr_rule_occupations WHERE rule_id = $1', [ruleId]);
    const clean = [...new Set((ids || []).map(n => parseInt(n, 10)).filter(Number.isInteger))];
    for (const id of clean) {
      const clean = (list) => [...new Set((list || []).filter(l => RULE_LEVELS.includes(l)))];
      const lv = clean(levelsById?.[id]), main = clean(mainById?.[id]);
      await client.query(
        `INSERT INTO hr_rule_occupations (rule_id, occupation_id, levels, main_levels)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [ruleId, id, lv.length ? lv : null, main.length ? main : null]);
    }
  };

  fastify.post('/rules', { preHandler: requireAdmin }, async (request, reply) => {
    const { name, kind, grant_scope, sector, max_level, notes, occupation_ids, occupation_levels, occupation_main_levels, qual_level } = request.body || {};
    if (!name?.trim()) return reply.code(400).send({ error: 'A name is required' });
    if (grant_scope === 'sector' && !sector) {
      return reply.code(400).send({ error: 'A sector-wide rule needs a sector' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: [rule] } = await client.query(
        `INSERT INTO hr_qualification_rules (name, kind, grant_scope, sector, max_level, notes, qual_level)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [name.trim(), kind || 'Academic', grant_scope || 'occupations',
         sector || null, (kind === 'Skill Test' || qual_level) ? (max_level || null) : null, notes || null, qual_level || null]);
      await saveRuleOccupations(client, rule.id, occupation_ids, occupation_levels, occupation_main_levels);
      const linked = await linkRuleHolders(client, rule.id);
      await client.query('COMMIT');
      return reply.code(201).send({ ...rule, linked });
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  });

  /**
   * Rebuild who may train what. Eligibility is worked out on every read, so what can be out of
   * date is which rule each qualification is linked to: this links them all again.
   */
  fastify.post('/rules/rebuild', { preHandler: requireAdmin }, async () => {
    let linked = await backfillVocationalRules(pool);
    const { rows } = await pool.query(
      `SELECT id FROM hr_qualification_rules WHERE is_active AND kind IN ('Academic', 'TOT') ORDER BY id`);
    for (const r of rows) linked += await linkRuleHolders(pool, r.id);
    return { linked };
  });

  fastify.put('/rules/:id', { preHandler: requireAdmin }, async (request, reply) => {
    const { name, kind, grant_scope, sector, max_level, notes, occupation_ids, occupation_levels, occupation_main_levels, qual_level } = request.body || {};
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `UPDATE hr_qualification_rules
            SET name=$1, kind=$2, grant_scope=$3, sector=$4, max_level=$5, notes=$6, qual_level=$8
          WHERE id=$7 RETURNING *`,
        [name, kind || 'Academic', grant_scope || 'occupations',
         sector || null, (kind === 'Skill Test' || qual_level) ? (max_level || null) : null, notes || null, request.params.id, qual_level || null]);
      if (!rows.length) { await client.query('ROLLBACK'); return reply.code(404).send({ error: 'Not found' }); }
      await saveRuleOccupations(client, request.params.id, occupation_ids, occupation_levels, occupation_main_levels);
      const linked = await linkRuleHolders(client, rows[0].id);
      await client.query('COMMIT');
      return { ...rows[0], linked };
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  });

  /**
   * Deactivated, not deleted. A rule is referenced by every qualification
   * recorded against it, and deleting one would blank those references — the
   * people would silently lose the occupations it granted with nothing on
   * screen to say why.
   */
  fastify.delete('/rules/:id', { preHandler: requireSuperAdmin }, async (request) => {
    await pool.query('UPDATE hr_qualification_rules SET is_active = FALSE WHERE id = $1', [request.params.id]);
    return { deactivated: true };
  });

  // ─── People ────────────────────────────────────────────────────────────────

  /**
   * The roster, with each person's eligible occupations already resolved.
   *
   * `occupation_ids` narrows to people who can cover *any* of them, which is
   * how a tender's requirement is answered — "who could we put forward for
   * these trades". `require_all` asks the stricter question instead: who covers
   * every one of them single-handed.
   */
  /**
   * The institutes already entered on records, so the next person's field can pick from them instead of
   * retyping a name a little differently each time. `kind=training` is where people trained or took a skill
   * test, a TOT or a short course (plus our own institutes); `kind=college` is where general education was done.
   * Spellings that differ only in capitals or spacing are one entry; the most used come first.
   */
  fastify.get('/institutions', async (request) => {
    // `kind=board` is the board or university a general qualification was awarded by (TU, NEB, ...), same shape.
    if (request.query.kind === 'board') {
      const { rows } = await pool.query(
        `SELECT (array_agg(x.norm ORDER BY (x.norm <> lower(x.norm)) DESC, x.norm))[1] AS name, COUNT(*)::int AS n
           FROM (SELECT regexp_replace(btrim(q.board), '\\s+', ' ', 'g') AS norm
                   FROM hr_qualifications q
                  WHERE q.kind = 'Academic' AND COALESCE(q.stream, 'General') = 'General'
                    AND btrim(COALESCE(q.board, '')) <> '') x
          GROUP BY lower(x.norm)
          ORDER BY n DESC, name
          LIMIT 200`);
      return { names: rows.map(r => r.name) };
    }
    const college = request.query.kind === 'college';
    const where = college
      ? "q.kind = 'Academic' AND COALESCE(q.stream, 'General') = 'General'"
      : "(q.stream = 'Vocational' OR q.kind IN ('Skill Test', 'Training', 'TOT'))";
    const { rows } = await pool.query(
      `SELECT (array_agg(x.norm ORDER BY (x.norm <> lower(x.norm)) DESC, x.norm))[1] AS name, COUNT(*)::int AS n
         FROM (SELECT regexp_replace(btrim(q.institution), '\\s+', ' ', 'g') AS norm
                 FROM hr_qualifications q
                WHERE ${where} AND btrim(COALESCE(q.institution, '')) <> '') x
        GROUP BY lower(x.norm)
        ORDER BY n DESC, name
        LIMIT 400`);
    const names = rows.map(r => r.name);
    if (!college) {
      const { rows: own } = await pool.query("SELECT name FROM institutes WHERE btrim(COALESCE(name, '')) <> '' ORDER BY name");
      const have = new Set(names.map(n => n.toLowerCase()));
      for (const r of own) if (!have.has(r.name.trim().toLowerCase())) names.push(r.name.trim());
    }
    return { names };
  });

  fastify.get('/people', async (request) => {
    const { type, q, occupation_ids, require_all, include_inactive } = request.query;
    const wanted = String(occupation_ids || '').split(',')
      .map(n => parseInt(n, 10)).filter(Number.isInteger);

    const params = [];
    let where = 'WHERE 1=1';
    if (!include_inactive) where += ' AND p.is_active';
    if (type) { params.push(type); where += ` AND p.person_type = $${params.length}`; }
    if (q) {
      params.push(`%${q}%`);
      where += ` AND (p.full_name ILIKE $${params.length} OR p.citizenship_no ILIKE $${params.length}
                 OR p.designation ILIKE $${params.length} OR p.phone ILIKE $${params.length})`;
    }
    if (wanted.length) {
      params.push(wanted);
      const n = params.length;
      where += require_all
        ? ` AND (SELECT COUNT(DISTINCT e.occupation_id) FROM eligible e
                  WHERE e.person_id = p.id AND e.occupation_id = ANY($${n}::int[])) = ${wanted.length}`
        : ` AND EXISTS (SELECT 1 FROM eligible e
                         WHERE e.person_id = p.id AND e.occupation_id = ANY($${n}::int[]))`;
    }

    const cacheKey = request.url;
    const held = peopleCache.get(cacheKey);
    if (held) return held;
    const stamp = peopleCache.stamp();

    const { rows } = await pool.query(`
      WITH ${ELIGIBILITY_CTE},
      -- Worked out once for everyone and joined below. As a correlated subquery per person the whole
      -- eligibility set was recomputed for each of them (about a thousand times over), which is what made
      -- this list take seconds instead of milliseconds.
      elig_agg AS (
        SELECT e.person_id, json_agg(json_strip_nulls(json_build_object('id', o.id, 'name', o.name, 'sector', o.sector, 'level', o.level))
                                     ORDER BY o.name) AS j
          FROM eligible e JOIN occupations o ON o.id = e.occupation_id AND o.is_active
         GROUP BY e.person_id),
      main_agg AS (SELECT person_id, json_agg(DISTINCT occupation_id) AS j FROM main_granted GROUP BY person_id),
      level_agg AS (SELECT person_id, json_agg(DISTINCT occupation_id) AS j FROM level_ruled GROUP BY person_id)
      SELECT p.*,
        COALESCE(ea.j, '[]') AS eligible_occupations,
        -- Occupations a rule explicitly lets them lead as main trainer.
        COALESCE(ma.j, '[]') AS main_occupations,
        -- Trades a rule has spelled the levels out for; their main trainers are exactly main_occupations.
        COALESCE(la.j, '[]') AS level_ruled_occupations,
        (SELECT COUNT(*)::int FROM hr_qualifications x WHERE x.person_id = p.id) AS qualification_count,
        -- Enough of each qualification to check someone against a tender's
        -- stated minimums without a second request per candidate.
        COALESCE((SELECT json_agg(json_strip_nulls(json_build_object('kind', x.kind, 'stream', x.stream, 'title', x.title,
                    'education_level', x.education_level, 'level', x.level, 'passed_year', x.passed_year,
                    'occupation_id', x.occupation_id, 'occupation_name', xo.name))
                    ORDER BY x.sort_order, x.id)
                    FROM hr_qualifications x LEFT JOIN occupations xo ON xo.id = x.occupation_id
                   WHERE x.person_id = p.id), '[]') AS qualifications,
        (SELECT COUNT(*)::int FROM hr_experience e WHERE e.person_id = p.id) AS experience_count,
        (SELECT COUNT(*)::int FROM hr_documents d WHERE d.person_id = p.id) AS document_count,
        -- Which kinds are on file, so the roster can say who is missing a CV
        -- or citizenship without opening every record.
        (SELECT u.name FROM users u WHERE u.id = p.created_by) AS created_by_name,
        (SELECT u.name FROM users u WHERE u.id = p.updated_by) AS updated_by_name,
        (SELECT u.name FROM users u WHERE u.id = p.verified_by) AS verified_by_name,
        COALESCE((SELECT array_agg(DISTINCT d.doc_type) FROM hr_documents d WHERE d.person_id = p.id), '{}') AS doc_types,
        (SELECT COUNT(*)::int FROM hr_section_checks c WHERE c.person_id = p.id) AS checked_count
        FROM hr_people p
        LEFT JOIN elig_agg ea ON ea.person_id = p.id
        LEFT JOIN main_agg ma ON ma.person_id = p.id
        LEFT JOIN level_agg la ON la.person_id = p.id
        ${where}
       ORDER BY p.person_type, p.full_name`, params);
    peopleCache.set(cacheKey, rows, stamp);
    return rows;
  });

  fastify.get('/people/:id', async (request, reply) => {
    const { id } = request.params;
    const [person, quals, exp, docs, elig, languages, overrides] = await Promise.all([
      pool.query(`SELECT p.*,
        (SELECT u.name FROM users u WHERE u.id = p.created_by) AS created_by_name,
        (SELECT u.name FROM users u WHERE u.id = p.updated_by) AS updated_by_name,
        (SELECT u.name FROM users u WHERE u.id = p.verified_by) AS verified_by_name,
        COALESCE((SELECT array_agg(c.section_id) FROM hr_section_checks c WHERE c.person_id = p.id), '{}') AS checked_sections
        FROM hr_people p WHERE p.id = $1`, [id]),
      pool.query(`SELECT q.*, o.name AS occupation_name, o.sector AS occupation_sector,
                         r.name AS rule_name, r.grant_scope, r.sector AS rule_sector
                    FROM hr_qualifications q
                    LEFT JOIN occupations o ON o.id = q.occupation_id
                    LEFT JOIN hr_qualification_rules r ON r.id = q.rule_id
                   WHERE q.person_id = $1 ORDER BY q.sort_order, q.id`, [id]),
      pool.query(`SELECT e.*, o.name AS occupation_name FROM hr_experience e
                    LEFT JOIN occupations o ON o.id = e.occupation_id
                   WHERE e.person_id = $1 ORDER BY e.sort_order, e.id`, [id]),
      pool.query(`SELECT id, person_id, qualification_id, experience_id, doc_type, file_name,
                         file_key, file_size, content_type, uploaded_at
                    FROM hr_documents WHERE person_id = $1 ORDER BY uploaded_at DESC`, [id]),
      pool.query(`WITH ${ELIGIBILITY_CTE}
                  SELECT o.id, o.name, o.sector, o.level,
                         EXISTS (SELECT 1 FROM main_granted m WHERE m.person_id = $1 AND m.occupation_id = o.id) AS main_rule,
                         EXISTS (SELECT 1 FROM level_ruled l WHERE l.person_id = $1 AND l.occupation_id = o.id) AS level_ruled
                    FROM eligible e JOIN occupations o ON o.id = e.occupation_id AND o.is_active
                   WHERE e.person_id = $1 ORDER BY o.name`, [id]),
      pool.query('SELECT * FROM hr_languages WHERE person_id = $1 ORDER BY sort_order, id', [id]),
      pool.query(`SELECT po.occupation_id, po.mode, po.note, o.name AS occupation_name
                    FROM hr_person_occupations po
                    LEFT JOIN occupations o ON o.id = po.occupation_id
                   WHERE po.person_id = $1`, [id]),
    ]);
    if (!person.rows.length) return reply.code(404).send({ error: 'Not found' });
    return {
      ...person.rows[0],
      qualifications: quals.rows,
      experience: exp.rows,
      documents: docs.rows,
      languages: languages.rows,
      eligible_occupations: elig.rows.map(({ main_rule, ...o }) => o),
      main_occupations: elig.rows.filter(o => o.main_rule).map(o => o.id),
      level_ruled_occupations: elig.rows.filter(o => o.level_ruled).map(o => o.id),
      occupation_overrides: overrides.rows,
    };
  });

  /**
   * The rule a degree, training or TOT row belongs to, found by name — or
   * created, so every qualification anyone enters shows up under Qualification
   * rules, where its trades and levels are filled in once for everyone holding
   * it (short courses excluded: see below). A vocational certificate gets its trade-and-level rule. A row that
   * names a rule already keeps it, unless it is an NSTB rule for another level or trade.
   */
  const AUTO_RULE_NOTE = 'Added from the trainer pool. Choose the trades (and levels) it qualifies someone to train.';
  const ruleFor = async (client, q) => {
    // SLC / SEE and +2 qualify nobody to train, so they never take a rule, and typing their course makes none.
    if (isBasicEducation(q)) return null;
    const vocational = (q.kind || 'Academic') === 'Academic' && q.stream === 'Vocational';
    // A certificate whose level or trade was corrected must not keep the old one's rule.
    if (q.rule_id && !(vocational && await isStaleRule(client, q.rule_id, q.occupation_id, q.level))) return q.rule_id;
    const title = String(q.title || '').trim();
    // A vocational certificate links to its trade-and-level rule (lib/vocationalRules.js).
    if (vocational) return vocationalRuleFor(client, q.occupation_id, q.level);
    if (!title) return null;
    // A short course qualifies nobody to train, so it never makes a rule: its title is kept on the row and
    // read from there. (A TOT does take its rule, and an existing link above is left as it is.)
    if (q.kind === 'Training') return null;
    const kind = q.kind === 'TOT' ? 'TOT' : 'Academic';
    const { rows: [found] } = await client.query(
      `SELECT id FROM hr_qualification_rules
        WHERE is_active AND kind = $1 AND lower(btrim(name)) = lower($2) ORDER BY id LIMIT 1`, [kind, title]);
    if (found) return found.id;
    const { rows: [made] } = await client.query(
      `INSERT INTO hr_qualification_rules (name, kind, grant_scope, qual_level, notes, auto_created)
       VALUES ($1, $2, 'occupations', $3, $4, TRUE) RETURNING id`,
      [title, kind, kind === 'Academic' ? (q.education_level || null) : null, AUTO_RULE_NOTE]);
    return made.id;
  };

  /** Replaces a person's qualifications, experience and overrides wholesale. */
  const saveChildren = async (client, personId, body) => {
    await client.query('DELETE FROM hr_qualifications WHERE person_id = $1', [personId]);
    const quals = body.qualifications || [];
    for (let i = 0; i < quals.length; i++) {
      const q = { ...quals[i] };
      if (q.stream === 'Vocational' && q.occupation_id) {
        const occ = await occupationAtLevel(client, q.occupation_id, q.level);
        // A certificate moved to its own level gets that level's rule, not the old one.
        if (String(occ) !== String(q.occupation_id)) { q.occupation_id = occ; q.rule_id = null; }
      }
      q.rule_id = await ruleFor(client, q);
      await client.query(
        `INSERT INTO hr_qualifications (person_id, kind, rule_id, title, institution, board,
           occupation_id, level, passed_year, duration_hours, division, certificate_no, remarks, sort_order,
           specialisation, duration_text, education_level, stream, start_date, end_date, duration_days,
           start_date_ad, end_date_ad)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
        [personId, q.kind || 'Academic', q.rule_id || null, q.title || null, q.institution || null,
         q.board || null, q.occupation_id || null, q.level || null, q.passed_year || null,
         q.duration_hours || null, q.division || null, q.certificate_no || null, q.remarks || null, i,
         q.specialisation || null, q.duration_text || null, q.education_level || null,
         // Only academic rows are on a ladder; a training or TOT has no stream.
         (q.kind || 'Academic') === 'Academic' ? (q.stream === 'Vocational' ? 'Vocational' : 'General') : null,
         q.start_date || null, q.end_date || null,
         Number.isInteger(parseInt(q.duration_days, 10)) ? parseInt(q.duration_days, 10) : null,
         /^\d{4}-\d{2}-\d{2}$/.test(q.start_date_ad || '') ? q.start_date_ad : null,
         /^\d{4}-\d{2}-\d{2}$/.test(q.end_date_ad || '') ? q.end_date_ad : null]);
    }
    await client.query('DELETE FROM hr_experience WHERE person_id = $1', [personId]);
    const exps = body.experience || [];
    for (let i = 0; i < exps.length; i++) {
      const e = exps[i];
      await client.query(
        `INSERT INTO hr_experience (person_id, organisation, position, occupation_id,
           from_date, to_date, is_current, description, sort_order, country, project_name, reference_text, employment_type,
           clients, events_count)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [personId, e.organisation || null, e.position || null, e.occupation_id || null,
         e.from_date || null, e.to_date || null, !!e.is_current, e.description || null, i,
         e.country || null, e.project_name || null, e.reference_text || null, e.employment_type || null,
         String(e.clients || '').trim() || null, eventsFor(e)]);
    }
    await client.query('DELETE FROM hr_languages WHERE person_id = $1', [personId]);
    const langs = (body.languages || []).filter(l => (l.language || '').trim());
    for (let i = 0; i < langs.length; i++) {
      const l = langs[i];
      await client.query(
        `INSERT INTO hr_languages (person_id, language, speaking, reading, writing, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [personId, l.language.trim(), l.speaking || null, l.reading || null, l.writing || null, i]);
    }
    if (body.occupation_overrides) {
      await client.query('DELETE FROM hr_person_occupations WHERE person_id = $1', [personId]);
      for (const o of body.occupation_overrides) {
        if (!o.occupation_id) continue;
        await client.query(
          `INSERT INTO hr_person_occupations (person_id, occupation_id, mode, note)
           VALUES ($1,$2,$3,$4) ON CONFLICT (person_id, occupation_id) DO UPDATE SET mode=$3, note=$4`,
          [personId, o.occupation_id, o.mode === 'remove' ? 'remove' : 'add', o.note || null]);
      }
    }
  };

  fastify.post('/people', async (request, reply) => {
    if (!request.body?.full_name?.trim()) return reply.code(400).send({ error: 'A name is required' });
    const noGiver = (request.body.qualifications || []).find(q => q?.kind === 'TOT'
      && [q.start_date, q.end_date, q.start_date_ad, q.end_date_ad].some(d => String(d || '').trim())
      && !String(q.institution || '').trim());
    if (noGiver) return reply.code(400).send({ error: 'A TOT with dates needs who gave it (TITI, NAVT or another institute).' });
    const qerr = qualificationProblem(request.body.qualifications || [], request.body.person_type);
    if (qerr) return reply.code(400).send({ error: qerr });
    const verified = isReviewer(request);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Serialise pool saves so two at once cannot both pass the duplicate check.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('hr_people_dedupe'))");
      const dup = await findDuplicate(client, request.body, null);
      if (dup) { await client.query('ROLLBACK'); return reply.code(409).send({ error: duplicateMessage(dup), duplicate_id: dup.id }); }
      // A lookalike (similar name, same degree or trade) is a question, not a refusal.
      if (!request.body?.not_duplicate) {
        const like = await findLikelyDuplicate(client, request.body, null);
        if (like) { await client.query('ROLLBACK'); return reply.code(409).send({ error: likelyMessage(like), duplicate_id: like.id, likely: true }); }
      }
      const cols = PERSON_FIELDS.join(',');
      const holders = PERSON_FIELDS.map((_, i) => `$${i + 1}`).join(',');
      const n = PERSON_FIELDS.length;
      const { rows: [p] } = await client.query(
        `INSERT INTO hr_people (${cols}, created_by, is_verified, verified_by, verified_at)
         VALUES (${holders}, $${n + 1}, $${n + 2}, $${n + 3}, $${n + 4}) RETURNING *`,
        [...personValues(request.body), request.user.id, verified,
         verified ? request.user.id : null, verified ? new Date() : null]);
      await saveChildren(client, p.id, request.body);
      if (request.body.not_duplicate) await confirmNotDuplicates(client, p.id, request.body, request.user.id);
      await client.query('COMMIT');
      return reply.code(201).send(p);
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  });

  fastify.put('/people/:id', async (request, reply) => {
    if (!request.body?.full_name?.trim()) return reply.code(400).send({ error: 'A name is required' });
    const noGiver = (request.body.qualifications || []).find(q => q?.kind === 'TOT'
      && [q.start_date, q.end_date, q.start_date_ad, q.end_date_ad].some(d => String(d || '').trim())
      && !String(q.institution || '').trim());
    if (noGiver) return reply.code(400).send({ error: 'A TOT with dates needs who gave it (TITI, NAVT or another institute).' });
    const qerr = qualificationProblem(request.body.qualifications || [], request.body.person_type);
    if (qerr) return reply.code(400).send({ error: qerr });
    // A change is only as trustworthy as whoever last touched it: an editor's
    // edit puts even a previously-verified record back up for review.
    const verified = isReviewer(request);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Serialise pool saves so two at once cannot both pass the duplicate check.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('hr_people_dedupe'))");
      const dup = await findDuplicate(client, request.body, request.params.id);
      if (dup) { await client.query('ROLLBACK'); return reply.code(409).send({ error: duplicateMessage(dup), duplicate_id: dup.id }); }
      // A lookalike (similar name, same degree or trade) is a question, not a refusal.
      if (!request.body?.not_duplicate) {
        const like = await findLikelyDuplicate(client, request.body, request.params.id);
        if (like) { await client.query('ROLLBACK'); return reply.code(409).send({ error: likelyMessage(like), duplicate_id: like.id, likely: true }); }
      }
      const sets = PERSON_FIELDS.map((f, i) => `${f}=$${i + 1}`).join(',');
      const n = PERSON_FIELDS.length;
      const { rows } = await client.query(
        `UPDATE hr_people SET ${sets}, is_verified = $${n + 1}, verified_by = $${n + 2},
                verified_at = $${n + 3}, updated_at = NOW(), updated_by = $${n + 5}
          WHERE id = $${n + 4} RETURNING *`,
        [...personValues(request.body), verified, verified ? request.user.id : null,
         verified ? new Date() : null, request.params.id, request.user.id]);
      if (!rows.length) { await client.query('ROLLBACK'); return reply.code(404).send({ error: 'Not found' }); }
      await saveChildren(client, request.params.id, request.body);
      await client.query('DELETE FROM hr_section_checks WHERE person_id = $1', [request.params.id]);
      if (request.body.not_duplicate) await confirmNotDuplicates(client, request.params.id, request.body, request.user.id);
      await client.query('COMMIT');
      return rows[0];
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  });

  /**
   * Check or uncheck one section of a record. `all` is every section id the
   * reviewer can see; once each of them is checked the person is verified, and
   * unchecking one of a verified person's sections puts them back for review.
   */
  fastify.post('/people/:id/section-checks', { preHandler: requireAdmin }, async (request, reply) => {
    const { section_id, checked, all } = request.body || {};
    const ok = (s) => typeof s === 'string' && /^[\w-]{1,64}$/.test(s);
    if (!ok(section_id) || !Array.isArray(all) || !all.every(ok) || !all.includes(section_id)) {
      return reply.code(400).send({ error: 'A section and the full list of sections are required.' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: [person] } = await client.query('SELECT id, is_verified FROM hr_people WHERE id = $1 FOR UPDATE', [request.params.id]);
      if (!person) { await client.query('ROLLBACK'); return reply.code(404).send({ error: 'Not found' }); }
      if (checked) {
        await client.query(
          `INSERT INTO hr_section_checks (person_id, section_id, checked_by) VALUES ($1, $2, $3)
           ON CONFLICT (person_id, section_id) DO UPDATE SET checked_by = $3, checked_at = NOW()`,
          [person.id, section_id, request.user.id]);
      } else {
        await client.query('DELETE FROM hr_section_checks WHERE person_id = $1 AND section_id = $2', [person.id, section_id]);
      }
      // A person verified before sections existed has no rows: treat every section as checked.
      let done = (await client.query('SELECT section_id FROM hr_section_checks WHERE person_id = $1 AND section_id = ANY($2)',
        [person.id, all])).rows.map(r => r.section_id);
      if (person.is_verified !== false && !checked) {
        // First uncheck on an already-verified record: everything else stays checked.
        const others = all.filter(s => s !== section_id);
        for (const s of others.filter(s => !done.includes(s))) {
          await client.query(`INSERT INTO hr_section_checks (person_id, section_id, checked_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [person.id, s, request.user.id]);
        }
        done = others;
      }
      const complete = all.every(s => done.includes(s) || (checked && s === section_id));
      let verified = person.is_verified !== false;
      if (complete && !verified) {
        await client.query('UPDATE hr_people SET is_verified = TRUE, verified_by = $1, verified_at = NOW() WHERE id = $2', [request.user.id, person.id]);
        verified = true;
      } else if (!complete && verified) {
        await client.query('UPDATE hr_people SET is_verified = FALSE, verified_by = NULL, verified_at = NULL WHERE id = $1', [person.id]);
        verified = false;
      }
      const { rows } = await client.query('SELECT section_id FROM hr_section_checks WHERE person_id = $1', [person.id]);
      await client.query('COMMIT');
      return { checked_sections: rows.map(r => r.section_id), is_verified: verified };
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  });

  /** A one-click sign-off: an admin/superadmin confirms the record as-is. */
  fastify.post('/people/:id/verify', { preHandler: requireAdmin }, async (request, reply) => {
    const { rows } = await pool.query(
      `UPDATE hr_people SET is_verified = TRUE, verified_by = $1, verified_at = NOW()
        WHERE id = $2 RETURNING *`,
      [request.user.id, request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  fastify.delete('/people/:id', { preHandler: requireSuperAdmin }, async (request) => {
    await pool.query('DELETE FROM hr_people WHERE id = $1', [request.params.id]);
    return { deleted: true };
  });

  // ─── Documents ─────────────────────────────────────────────────────────────
  //
  // Stored in the database as base64, the same fallback the institute documents
  // route uses when R2 is not configured. Deliberately not sharing that route's
  // bucket path: these are personal records, and keeping their key space
  // separate keeps a mistake in one from exposing the other.

  fastify.post('/people/:id/documents', async (request, reply) => {
    const { doc_type, file_name, file_size, content_type, file_data,
            qualification_id, experience_id } = request.body || {};
    if (!file_name || !file_data) return reply.code(400).send({ error: 'file_name and file_data required' });
    const { rows: [p] } = await pool.query('SELECT id FROM hr_people WHERE id = $1', [request.params.id]);
    if (!p) return reply.code(404).send({ error: 'Person not found' });
    const ext = (file_name.split('.').pop() || 'bin').toLowerCase();
    const key = `db/hr/${request.params.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { rows } = await pool.query(
      `INSERT INTO hr_documents (person_id, qualification_id, experience_id, doc_type,
         file_name, file_key, file_size, content_type, file_data, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id, person_id, qualification_id, experience_id, doc_type, file_name,
                 file_key, file_size, content_type, uploaded_at`,
      [request.params.id, qualification_id || null, experience_id || null, doc_type || 'Other',
       file_name, key, file_size || null, content_type || null, file_data, request.user.id]);
    return reply.code(201).send(rows[0]);
  });

  fastify.get('/documents/:id/download', async (request, reply) => {
    const { rows } = await pool.query(
      'SELECT file_name, content_type, file_data FROM hr_documents WHERE id = $1', [request.params.id]);
    if (!rows.length || !rows[0].file_data) return reply.code(404).send({ error: 'Not found' });
    return sendStoredFile(reply, rows[0], Buffer.from(rows[0].file_data, 'base64'));
  });

  fastify.delete('/documents/:id', async (request) => {
    await pool.query('DELETE FROM hr_documents WHERE id = $1', [request.params.id]);
    return { deleted: true };
  });
}

module.exports = plugin;
module.exports.ELIGIBILITY_CTE = ELIGIBILITY_CTE;
