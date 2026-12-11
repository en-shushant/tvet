// routes/agent.js — a door for software agents to feed data in directly, with their own revocable keys.
//
//   Keys    (a signed-in superadmin):  POST/GET/DELETE /api/agent/keys
//   Ingest  (X-API-Key: tvk_…):        GET  /api/agent/institutes?q=
//                                      POST /api/agent/nstb      { institute, records:[…], dry_run? }
//                                      GET  /api/agent/docs      what an agent may send
//
// A key is shown once when made; only its SHA-256 is stored. It carries scopes (e.g. "nstb:write"), can be
// revoked at once, and every use is stamped. An agent never gets a user's session or any wider access.
const crypto = require('crypto');
const { pool } = require('../db/pool');
const { authenticate, requireSuperAdmin } = require('../middleware/auth');

const SCOPES = ['institutes:read', 'nstb:write', 'experience:write'];
const LEVELS = ['Level 1', 'Level 2', 'Level 3', 'Professional'];
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const int = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));

/** Who an agent request is, from its key; refuses a missing, unknown or revoked key. */
const keyAuth = (scope) => async (request, reply) => {
  const raw = request.headers['x-api-key'] || (String(request.headers.authorization || '').startsWith('Bearer tvk_') ? request.headers.authorization.slice(7) : '');
  if (!raw || !String(raw).startsWith('tvk_')) return reply.code(401).send({ error: 'Send your key in the X-API-Key header.' });
  const { rows } = await pool.query('SELECT id, name, scopes FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL', [sha(String(raw))]);
  const k = rows[0];
  if (!k) return reply.code(401).send({ error: 'That key is not valid, or has been revoked.' });
  if (scope && !(k.scopes || []).includes(scope)) return reply.code(403).send({ error: `This key may not do that (needs "${scope}").` });
  request.agent = k;
  pool.query('UPDATE api_keys SET last_used_at = NOW() WHERE id = $1', [k.id]).catch(() => {});
};

/** One row, checked. Returns { row } or { error }. */
function cleanNstb(r) {
  const occupation = String(r?.occupation ?? '').trim().slice(0, 200);
  const fiscal_year = String(r?.fiscal_year ?? '').trim();
  const lv = String(r?.level ?? '').trim();
  const level = /^[123]$/.test(lv) ? `Level ${lv}` : lv;
  const applied = int(r?.applied), appeared = int(r?.appeared), pass = int(r?.pass);
  if (!occupation) return { error: 'occupation is required' };
  if (!/^\d{4}\/\d{2}$/.test(fiscal_year)) return { error: 'fiscal_year must look like 2076/77' };
  if (!LEVELS.includes(level)) return { error: `level must be one of ${LEVELS.join(', ')} (or 1, 2, 3)` };
  if ([applied, appeared, pass].some(v => v == null || v < 0)) return { error: 'applied, appeared and pass must be whole numbers' };
  if (appeared > applied || pass > appeared) return { error: 'the numbers must satisfy pass <= appeared <= applied' };
  const t = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));
  const letter_type = ['Annual', 'Consolidated'].includes(r?.letter_type) ? r.letter_type : null;
  return { row: { occupation, fiscal_year, level, applied, appeared, pass, letter_no: t(r?.letter_no, 80), letter_date: t(r?.letter_date, 40), letter_type, remarks: t(r?.remarks, 500) } };
}

// ── Experience (assignments) ────────────────────────────────────────────────
const NUM = ['contract_value', 'duration_months', 'total_person_months', 'own_service_value', 'jv_partner_person_months'];
const INTS = ['jv_partners', 'num_groups', 'duration_days', 'staff_count'];
const TEXT = { training_type: 120, start_date: 40, end_date: 40, start_fy: 10, end_fy: 10, remarks: 1000, country: 80, jv_role: 40, jv_partner_names: 600,
  description_of_work: 4000, narrative_description: 8000, actual_services_description: 8000, senior_staff_description: 2000 };
const BOOLS = ['is_jv', 'is_gesi', 'is_residential', 'is_ongoing'];

/** One experience record, checked. Only the fields the agent sent are kept, so an update never blanks what it left out. */
function cleanExperience(r) {
  const assignment_name = String(r?.assignment_name ?? '').trim().slice(0, 300);
  const fiscal_year = String(r?.fiscal_year ?? '').trim();
  if (!assignment_name) return { error: 'assignment_name is required' };
  if (!/^\d{4}\/\d{2}$/.test(fiscal_year)) return { error: 'fiscal_year must look like 2076/77' };
  const f = { assignment_name, fiscal_year };
  for (const k of NUM) if (r[k] != null && r[k] !== '') { const n = Number(r[k]); if (!Number.isFinite(n) || n < 0) return { error: `${k} must be a number` }; f[k] = n; }
  for (const k of INTS) if (r[k] != null && r[k] !== '') { const n = int(r[k]); if (n == null || n < 0) return { error: `${k} must be a whole number` }; f[k] = n; }
  for (const [k, n] of Object.entries(TEXT)) if (r[k] != null) f[k] = String(r[k]).trim().slice(0, n) || null;
  for (const k of BOOLS) if (r[k] != null) f[k] = r[k] === true || r[k] === 'true';
  const client = String(r?.client ?? '').trim().slice(0, 200);
  let occupations = null;
  if (r.occupations != null) {
    if (!Array.isArray(r.occupations) || r.occupations.length > 40) return { error: 'occupations must be a list of at most 40' };
    occupations = [];
    for (const [i, o] of r.occupations.entries()) {
      const name = String(o?.name_in_letter ?? o?.name ?? '').trim().slice(0, 200);
      if (!name) return { error: `occupations[${i}] needs a name_in_letter` };
      const a = int(o.skill_test_appeared), p = int(o.skill_test_pass);
      if (a != null && p != null && p > a) return { error: `occupations[${i}]: skill_test_pass cannot exceed skill_test_appeared` };
      const emp = o.employment_actual_pct != null && Number.isFinite(Number(o.employment_actual_pct)) ? Math.min(100, Math.max(0, Number(o.employment_actual_pct))) : null;
      let locations = [];
      if (o.locations != null) {
        if (!Array.isArray(o.locations) || o.locations.length > 80) return { error: `occupations[${i}].locations must be a list of at most 80` };
        for (const [k, l] of o.locations.entries()) {
          const district = String(l?.district ?? '').trim().slice(0, 80);
          if (!district) return { error: `occupations[${i}].locations[${k}] needs a district` };
          const levels = Array.isArray(l.local_levels) ? l.local_levels : [];
          locations.push({ province: String(l.province ?? '').trim().slice(0, 80), district,
            localLevels: levels.slice(0, 60).map(x => (typeof x === 'string' ? { name: x, type: '' } : { name: String(x?.name ?? ''), type: String(x?.type ?? '') })).filter(x => x.name.trim()).map(x => ({ name: x.name.trim().slice(0, 120), type: x.type.trim().slice(0, 60) })) });
        }
      }
      occupations.push({ locations, name_in_letter: name, trainees: int(o.trainees), duration_hours: int(o.duration_hours ?? o.duration), level: o.level != null ? String(o.level).slice(0, 20) : null,
        skill_test_provisioned: o.skill_test_provisioned === true || a != null, skill_test_appeared: a, skill_test_pass: p,
        employment_provisioned: o.employment_provisioned === true || emp != null, employment_actual_pct: emp });
    }
  }
  return { f, client, occupations };
}

async function plugin(fastify) {
  // ── Keys: managed by a signed-in superadmin ───────────────────────────────
  fastify.get('/keys', { preHandler: [authenticate, requireSuperAdmin] }, async () =>
    (await pool.query('SELECT id, name, key_prefix, scopes, created_at, last_used_at, revoked_at FROM api_keys ORDER BY id DESC')).rows);

  fastify.post('/keys', { preHandler: [authenticate, requireSuperAdmin] }, async (request, reply) => {
    const name = String(request.body?.name ?? '').trim().slice(0, 80);
    const scopes = (Array.isArray(request.body?.scopes) ? request.body.scopes : SCOPES).filter(s => SCOPES.includes(s));
    if (!name) return reply.code(400).send({ error: 'Give the key a name, such as the agent that will use it.' });
    if (!scopes.length) return reply.code(400).send({ error: `scopes must include some of: ${SCOPES.join(', ')}` });
    const key = 'tvk_' + crypto.randomBytes(24).toString('hex');
    const { rows } = await pool.query(
      'INSERT INTO api_keys (name, key_hash, key_prefix, scopes, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, key_prefix, scopes, created_at',
      [name, sha(key), key.slice(0, 10), scopes, request.user.id]);
    return reply.code(201).send({ ...rows[0], key, note: 'Copy the key now. It is not shown again.' });
  });

  fastify.delete('/keys/:id', { preHandler: [authenticate, requireSuperAdmin] }, async (request, reply) => {
    const { rows } = await pool.query('UPDATE api_keys SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL RETURNING id', [request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'No such active key.' });
    return { revoked: rows[0].id };
  });

  // ── What an agent may send ────────────────────────────────────────────────
  fastify.get('/docs', { preHandler: keyAuth() }, async () => ({
    auth: 'X-API-Key: tvk_…',
    endpoints: {
      'GET /api/agent/institutes?q=': 'needs institutes:read. Find an institute id by name.',
      'POST /api/agent/experience': 'needs experience:write. Body: { institute, dry_run?, records: [{ assignment_name, fiscal_year: "2078/79", client?: name, training_type?, contract_value?, start_date?, end_date?, start_fy?, end_fy?, is_jv?, jv_role?, jv_partners?, jv_partner_names?, country?, description_of_work?, duration_months?, total_person_months?, own_service_value?, narrative_description?, actual_services_description?, num_groups?, duration_days?, staff_count?, remarks?, is_ongoing?, is_gesi?, is_residential?, occupations?: [{ name_in_letter, trainees?, duration_hours?, level?, skill_test_appeared?, skill_test_pass?, employment_actual_pct?, locations?: [{ district, province?, local_levels?: [name] }] }] }] } — up to 200 a call. Matched by year + assignment name: an update changes only the fields sent (occupations only if sent). Restricted records cannot be changed by an agent. All or nothing.',
      'POST /api/agent/nstb': 'needs nstb:write. Body: { institute: <id or exact name>, dry_run?: boolean, records: [{ fiscal_year: "2076/77", occupation, level: 1|2|3|"Level 1"|"Professional", applied, appeared, pass, letter_no?, letter_date?, letter_type?: "Annual"|"Consolidated", remarks? }] } — up to 500 records. A record with the same year, trade and level is updated; otherwise it is added. dry_run reports what would happen and changes nothing.',
    },
  }));

  fastify.get('/institutes', { preHandler: keyAuth('institutes:read') }, async (request) => {
    const q = String(request.query?.q ?? '').trim();
    const { rows } = await pool.query(
      `SELECT id, name, acronym FROM institutes WHERE ($1 = '' OR name ILIKE '%' || $1 || '%' OR acronym ILIKE '%' || $1 || '%') ORDER BY name LIMIT 50`, [q]);
    return rows;
  });

  // ── NSTB skill-test results ───────────────────────────────────────────────
  fastify.post('/nstb', { preHandler: keyAuth('nstb:write'), bodyLimit: 1024 * 1024 }, async (request, reply) => {
    const { institute, records } = request.body || {};
    const dry = request.body?.dry_run === true;
    if (!Array.isArray(records) || !records.length) return reply.code(400).send({ error: 'records must be a non-empty list.' });
    if (records.length > 500) return reply.code(400).send({ error: 'Send at most 500 records at a time.' });
    const found = /^\d+$/.test(String(institute ?? ''))
      ? (await pool.query('SELECT id, name FROM institutes WHERE id = $1', [institute])).rows
      : (await pool.query('SELECT id, name FROM institutes WHERE LOWER(name) = LOWER($1)', [String(institute ?? '')])).rows;
    if (found.length !== 1) return reply.code(404).send({ error: found.length ? 'More than one institute has that name; send its id.' : 'No such institute. Look it up with GET /api/agent/institutes?q=.' });
    const inst = found[0];

    const client = await pool.connect();
    const results = []; let added = 0, updated = 0, unchanged = 0, rejected = 0;
    try {
      await client.query('BEGIN');
      const have = (await client.query('SELECT * FROM nstb_records WHERE institute_id = $1', [inst.id])).rows;
      const used = new Set();
      for (const [i, raw] of records.entries()) {
        const { row, error } = cleanNstb(raw);
        if (error) { rejected++; results.push({ index: i, status: 'rejected', error }); continue; }
        // The same trade the firm already has: by name, else (names differ in spelling) by identical numbers.
        let ex = have.find(h => !used.has(h.id) && h.fiscal_year === row.fiscal_year && h.level === row.level && norm(h.occupation) === norm(row.occupation))
          || have.find(h => !used.has(h.id) && h.fiscal_year === row.fiscal_year && h.level === row.level && h.applied === row.applied && h.appeared === row.appeared && h.pass === row.pass);
        if (ex) {
          used.add(ex.id);
          const same = ex.applied === row.applied && ex.appeared === row.appeared && ex.pass === row.pass;
          if (same) { unchanged++; results.push({ index: i, status: 'unchanged', id: ex.id }); continue; }
          if (!dry) await client.query('UPDATE nstb_records SET applied=$1, appeared=$2, pass=$3, letter_no=COALESCE($4,letter_no), letter_date=COALESCE($5,letter_date), letter_type=COALESCE($6,letter_type), remarks=COALESCE($7,remarks), updated_at=NOW() WHERE id=$8',
            [row.applied, row.appeared, row.pass, row.letter_no, row.letter_date, row.letter_type, row.remarks, ex.id]);
          updated++; results.push({ index: i, status: 'updated', id: ex.id, was: [ex.applied, ex.appeared, ex.pass] });
        } else {
          let id = null;
          if (!dry) id = (await client.query('INSERT INTO nstb_records (institute_id,fiscal_year,occupation,level,applied,appeared,pass,letter_no,letter_date,letter_type,remarks) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id',
            [inst.id, row.fiscal_year, row.occupation, row.level, row.applied, row.appeared, row.pass, row.letter_no, row.letter_date, row.letter_type, row.remarks])).rows[0].id;
          added++; results.push({ index: i, status: 'added', id });
        }
      }
      await client.query(dry || rejected ? 'ROLLBACK' : 'COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
    // Nothing is half-saved: if any record is rejected, none are written.
    const applied = !dry && !rejected;
    return reply.code(rejected ? 422 : 200).send({ institute: inst, dry_run: dry, written: applied, added, updated, unchanged, rejected, results });
  });

  // ── Experience: past assignments of a firm ────────────────────────────────
  // Matched by firm + fiscal year + assignment name. An update changes only the fields sent; occupations are
  // replaced only when sent. An agent cannot mark a record restricted, touch one that is, attach files, or remove.
  fastify.post('/experience', { preHandler: keyAuth('experience:write'), bodyLimit: 2 * 1024 * 1024 }, async (request, reply) => {
    const { institute, records } = request.body || {};
    const dry = request.body?.dry_run === true;
    if (!Array.isArray(records) || !records.length) return reply.code(400).send({ error: 'records must be a non-empty list.' });
    if (records.length > 200) return reply.code(400).send({ error: 'Send at most 200 records at a time.' });
    const found = /^\d+$/.test(String(institute ?? ''))
      ? (await pool.query('SELECT id, name FROM institutes WHERE id = $1', [institute])).rows
      : (await pool.query('SELECT id, name FROM institutes WHERE LOWER(name) = LOWER($1)', [String(institute ?? '')])).rows;
    if (found.length !== 1) return reply.code(404).send({ error: found.length ? 'More than one institute has that name; send its id.' : 'No such institute. Look it up with GET /api/agent/institutes?q=.' });
    const inst = found[0];
    const clients = (await pool.query('SELECT id, short_name, full_name FROM clients')).rows;
    const clientOf = (name) => { const n = norm(name); return n ? clients.find(c => norm(c.short_name) === n || norm(c.full_name) === n) : null; };

    const db = await pool.connect();
    const results = []; let added = 0, updated = 0, rejected = 0;
    try {
      await db.query('BEGIN');
      const have = (await db.query('SELECT id, fiscal_year, assignment_name, is_superadmin_only FROM assignments WHERE institute_id = $1', [inst.id])).rows;
      const seen = new Set();
      for (const [i, raw] of records.entries()) {
        const c = cleanExperience(raw || {});
        if (c.error) { rejected++; results.push({ index: i, status: 'rejected', error: c.error }); continue; }
        const key = c.f.fiscal_year + '|' + norm(c.f.assignment_name);
        if (seen.has(key)) { rejected++; results.push({ index: i, status: 'rejected', error: 'the same assignment appears twice in this batch' }); continue; }
        seen.add(key);
        const ex = have.find(h => h.fiscal_year === c.f.fiscal_year && norm(h.assignment_name) === norm(c.f.assignment_name));
        if (ex?.is_superadmin_only) { rejected++; results.push({ index: i, status: 'rejected', error: 'that record is restricted and cannot be changed by an agent' }); continue; }
        const set = { ...c.f };
        if (ex) { delete set.assignment_name; delete set.fiscal_year; }   // the match keys: an update does not rename the record
        if (c.client) { const cl = clientOf(c.client); set.client_id = cl ? cl.id : null; set.client_name_manual = cl ? null : c.client; }
        const cols = Object.keys(set);
        let id = ex ? ex.id : null;
        if (ex) {
          // Column names come from the fixed lists above, never from the request, so building the SET list is safe.
          const assign = cols.map((k, j) => k + '=$' + (j + 1)).join(', ');
          if (!dry && cols.length) await db.query('UPDATE assignments SET ' + assign + ', updated_at=NOW() WHERE id=$' + (cols.length + 1), [...cols.map(k => set[k]), ex.id]);
          updated++;
        } else {
          const marks = cols.map((_, j) => '$' + (j + 2)).join(', ');
          if (!dry) id = (await db.query('INSERT INTO assignments (institute_id, ' + cols.join(', ') + ') VALUES ($1, ' + marks + ') RETURNING id', [inst.id, ...cols.map(k => set[k])])).rows[0].id;
          added++;
        }
        if (!dry && c.occupations) {
          await db.query('DELETE FROM assignment_occupations WHERE assignment_id = $1', [id]);
          for (const [j, o] of c.occupations.entries()) {
            await db.query(`INSERT INTO assignment_occupations (assignment_id,name_in_letter,trainees,duration_hours,level,skill_test_provisioned,skill_test_appeared,skill_test_pass,employment_provisioned,employment_actual_pct,locations,sort_order)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [id, o.name_in_letter, o.trainees, o.duration_hours, o.level, o.skill_test_provisioned, o.skill_test_appeared, o.skill_test_pass, o.employment_provisioned, o.employment_actual_pct, JSON.stringify(o.locations || []), j]);
          }
        }
        results.push({ index: i, status: ex ? 'updated' : 'added', id });
      }
      await db.query(dry || rejected ? 'ROLLBACK' : 'COMMIT');
    } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
    return reply.code(rejected ? 422 : 200).send({ institute: inst, dry_run: dry, written: !dry && !rejected, added, updated, rejected, results });
  });
}
module.exports = plugin;
