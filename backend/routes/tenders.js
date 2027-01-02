// routes/tenders.js — bids, the people proposed on them, and the CV pack
const { pool } = require('../db/pool');
const filex = require('../lib/filex');
const FY_BOUND = ['experience', 'completion', 'nstb', 'tax_clearance', 'audit'];
const fileTypes = require('../lib/fileTypes');
const { syncFiles } = require('../lib/filesSync');
const { readBytes, linksFor } = require('./files');
const { assignmentScope } = require('../middleware/visibility');
const { authenticate, requireTenderAccess, requireWriter, requireSuperAdmin } = require('../middleware/auth');
const { cleanCoverStyle } = require('../lib/coverStyle');
const { SEPARATOR_THEME_KEYS } = require('../lib/separatorThemes');

/**
 * A tender is a bid being put together: which firm is bidding, what the notice
 * asks for, and who is being proposed for it.
 *
 * It does not generate the EOI or the RFP. Those documents are already produced
 * by the report families, from the firm's own experience — a tender carries the
 * choices that drive them (the firm, the fiscal year, the occupations asked
 * for) so the report builder opens on the right answer instead of being set up
 * again by hand. The CV pack is the one document a tender produces itself,
 * because it is the only one written about people rather than about the firm.
 *
 * Behind the same grant as the pool: a tender names the people being proposed,
 * and reaches their citizenship numbers and CVs through them.
 */

const CV_FORMATS = ['ppmo_eoi', 'ppmo_rfp', 'helvetas', 'eoi_form5'];
/** The default when a stage has none chosen: the PPMO form for that stage. */
const defaultCvFormat = (stage) => (stage === 'RFP' ? 'ppmo_rfp' : 'ppmo_eoi');

const TENDER_FIELDS = [
  // No firm here on purpose: a notice exists before anyone decides who answers
  // it, and more than one of our firms may. See tender_firms.
  'title', 'short_name', 'reference_no', 'client_id', 'client_name_manual', 'fy',
  'stage', 'status', 'published_date', 'submission_date', 'authorized_rep', 'notes',
  'parent_tender_id',
  // Straight off the notice.
  'project_name', 'method', 'office_address', 'funding_agency', 'submission_time',
  'document_deadline', 'submission_portal', 'client_website', 'association_allowed',
  'weight_qualification', 'weight_experience', 'weight_capacity', 'minimum_score',
  // The CV format this stage of the notice asks for.
  'cv_format',
  // Reports for this bid leave out superadmin-only assignments.
  'exclude_restricted',
  // Whom the bidders' letters are addressed to: the position, and the office if it is not the client's name.
  'letter_to_title', 'letter_to_office',
  // Extra lines above and below the client's name in that address.
  'letter_top_1', 'letter_top_2', 'letter_bottom_1', 'letter_bottom_2',
  // The client's name as the notice prints it, one to four lines.
  'client_name_lines',
  // The client's address and contacts as this notice prints them, for the EOI's letter of application.
  'client_address', 'client_phone', 'client_fax', 'client_email',
];
/** Blank means "the notice does not say", which is not the same as zero. */
const numOrNull = (v) => (v === '' || v === null || v === undefined) ? null : Number(v);

const tenderValues = (b) => TENDER_FIELDS.map(f =>
  f === 'client_id' || f === 'parent_tender_id' ? (b[f] || null)
    : f === 'stage' ? (b.stage || 'EOI')
    : f === 'status' ? (b.status || 'Preparing')
    : f === 'association_allowed' ? (b.association_allowed !== false)
    : f === 'exclude_restricted' ? !!b.exclude_restricted
    : ['weight_qualification', 'weight_experience', 'weight_capacity', 'minimum_score'].includes(f)
      ? numOrNull(b[f])
    : f === 'short_name' ? (String(b.short_name || '').trim().slice(0, 40) || null)
    : f === 'client_name_lines' ? (String(b.client_name_lines || '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 4).join('\n') || null)
    : f === 'cv_format' ? (CV_FORMATS.includes(b.cv_format) ? b.cv_format : null)
    : (b[f] ?? null));

/**
 * Fill {placeholders} in a CV text variant.
 *
 * Deliberately forgiving: an unknown placeholder is left as written rather than
 * blanked, so a typo shows up in the draft as `{postion}` instead of silently
 * swallowing the sentence around it.
 */
const { eventsLine, eventsFor, monthIndex } = require('../lib/cvWording');
/**
 * Time with another firm, as typed on the Team step: a firm in our list
 * (institute_id), or a company typed by hand (org_name, with the address and
 * signatory its letter needs). Kept only if it names one or the other.
 */
const cleanFirmExperience = (rows) => (Array.isArray(rows) ? rows : [])
  .filter(r => r && (parseInt(r.institute_id, 10) || String(r.org_name || '').trim()))
  .map(r => ({
    institute_id: parseInt(r.institute_id, 10) || null,
    ...(parseInt(r.institute_id, 10) ? {} : {
      org_name: String(r.org_name || '').trim(), org_address: String(r.org_address || '').trim(),
      org_signatory: String(r.org_signatory || '').trim(), org_designation: String(r.org_designation || '').trim(),
    }),
    position: String(r.position || '').trim(),
    from_date: String(r.from_date || '').trim(), to_date: String(r.to_date || '').trim(),
    clients: String(r.clients || '').trim(),
    events_count: eventsFor({ ...r, is_current: !String(r.to_date || '').trim() }),
  }));

/**
 * When an assignment ran, in BS months: its contract dates where entered, else
 * its fiscal years (Shrawan of the first to Asar of the last); an ongoing one
 * runs to now.
 */
function assignmentSpan(a, nowMonth) {
  const fyStart = (fy) => { const y = parseInt(String(fy || ''), 10); return y ? y * 12 + 3 : null; };
  const fyEnd = (fy) => { const y = parseInt(String(fy || ''), 10); return y ? (y + 1) * 12 + 2 : null; };
  const from = monthIndex(a.start_date) ?? fyStart(a.start_fy || a.fiscal_year);
  const to = a.is_ongoing ? nowMonth : (monthIndex(a.end_date) ?? fyEnd(a.end_fy || a.fiscal_year));
  return [from, to ?? from];
}
const overlaps = ([a1, a2], [b1, b2]) => a1 != null && a1 <= b2 && (a2 ?? a1) >= b1;


/**
 * The wording for a CV section when none was picked by hand: the firm's own
 * entry for this exact post, else for this kind of person, else its general
 * one. A firm with none of its own gets one of the shared variations, chosen
 * by its id (and `turn`, e.g. which job) so firms and jobs read differently.
 */
/**
 * A co-trainer does the trainer's work: the same activities, tasks and prior
 * work, so a post with no wording of its own reads from the Main Trainer's.
 */
const TRAINER_TITLE = /^(co[-\s]?trainers?|co[-\s]?instructors?|assistant\s+(trainer|instructor)s?|junior\s+trainer|trainers?)$/i;
const wordingPosts = (position) => {
  const p = String(position || '').trim().toLowerCase();
  return TRAINER_TITLE.test(p) ? [p, 'main trainer'] : [p];
};

function pickFirmVariant(variants, field, instituteId, position, personType, turn = 0, activitySet = '') {
  if (!instituteId) return null;
  const norm = (x) => String(x || '').trim().toLowerCase();
  const names = wordingPosts(position);
  const tiers = (list) => [
    // A post goes by several names in notices: "Monitoring Officer | M&E Officer".
    list.filter(v => v.position && String(v.position).split('|').some(n => names.includes(norm(n)))),
    list.filter(v => !v.position && v.person_type && v.person_type === personType),
    list.filter(v => !v.position && !v.person_type),
  ];
  const mine = tiers(variants.filter(v => v.field === field && v.institute_id === instituteId)).find(t => t.length);
  if (mine) return mine[0];
  const shared = tiers(variants.filter(v => v.field === field && !v.institute_id)).find(t => t.length);
  if (!shared) return null;
  const sorted = [...shared].sort((a, b) => a.id - b.id);
  // A firm that chose a variation of the activities starts from it; later jobs
  // take the next one along, so one CV's jobs do not all read the same.
  // Tasks and prior work follow the same choice where that letter exists.
  if (/^[A-E]$/.test(activitySet || '')) {
    const byLetter = [...shared].sort((a, b) => String(a.label).localeCompare(String(b.label)));
    const at = byLetter.findIndex(v => new RegExp(`(activities|tasks|prior work) ${activitySet}$`).test(v.label || ''));
    if (at >= 0) return byLetter[(at + turn) % byLetter.length];
  }
  return sorted[(Number(instituteId) + turn) % sorted.length];
}

/** A firm's mobile if it has one, else its office phone. */
const employerPhone = (firm) => String(firm?.mobile || '').trim() || String(firm?.phone || '').trim() || '';

/** Lines whose placeholder had nothing to fill are dropped, not printed as {events}. */
const dropUnfilled = (text) => String(text || '').split('\n')
  .filter(l => !/\{(events|clients|years)\}/.test(l)).join('\n');

/** "Adequacy" with nothing written: the person's own record, as prior work. */
function priorWorkOf(experience, showEvents = true) {
  return experience.filter(e => e.organisation || e.position).map(e => {
    const when = [e.from_date, e.is_current ? 'present' : e.to_date].filter(Boolean).join(' – ');
    const n = parseInt(e.events_count, 10);
    const ran = showEvents && n > 0
      ? ': ' + n + ' training event' + (n === 1 ? '' : 's') + (e.clients ? ' for ' + e.clients : '') + '.' : '';
    return '• ' + [e.position, e.organisation].filter(Boolean).join(', ') + (when ? ' (' + when + ')' : '') + ran;
  }).join('\n');
}

function applyVars(body, vars) {
  return String(body || '').replace(/\{(\w+)\}/g, (whole, key) =>
    (vars[key] === undefined || vars[key] === null || vars[key] === '') ? whole : String(vars[key]));
}

/**
 * A bidder's firms, and the name it goes by.
 *
 * The label is derived rather than stored unless somebody sets one: "WLTTI" for
 * a solo bid, "CHRA + IC (JV)" for a joint venture. Deriving it means the name
 * follows the firms if they change, and nobody has to keep the two in step.
 */
const BIDDER_FIRMS_SQL = `
  COALESCE((SELECT json_agg(json_build_object('institute_id', i.id, 'name', i.name,
               'acronym', i.acronym, 'role', bf.role,
               'signatory', i.contact_person, 'designation', i.contact_designation) ORDER BY bf.sort_order, i.name)
              FROM tender_bidder_firms bf JOIN institutes i ON i.id = bf.institute_id
             WHERE bf.bidder_id = b.id), '[]')`;

/**
 * A post's accepted qualifications, as the notice states them.
 *
 * A list of alternatives, any one of which qualifies; each alternative accepts
 * any of its options — a degree on the general ladder or an NSTB level — with
 * its own minimum years, since notices pair "Diploma + 1 year" against
 * "Pre-Diploma + 3 years". Kept only if well formed: an option with no level
 * would read as "anything goes".
 */
const cleanGroup = (g) => (Array.isArray(g) ? g : [])
  .filter(o => (o?.ladder === 'general' || o?.ladder === 'vocational') && String(o.level || '').trim())
  .map(o => ({ ladder: o.ladder, level: String(o.level).trim(), related: o.related !== false }));
const cleanOptions = (alts) => (Array.isArray(alts) ? alts : [])
  .map(a => ({
    any: cleanGroup(a?.any),
    // Further groups that must also be met ("any Bachelor AND NSTB Level 1").
    and: (Array.isArray(a?.and) ? a.and : []).map(cleanGroup).filter(g => g.length),
    min_years: Number.isInteger(parseInt(a?.min_years, 10)) ? parseInt(a.min_years, 10) : null,
  }))
  .filter(a => a.any.length);

const derivedLabel = (firms = []) => {
  const names = firms.map(f => f.acronym || f.name).filter(Boolean);
  if (!names.length) return 'No firm yet';
  return names.length === 1 ? names[0] : `${names.join(' + ')} (JV)`;
};

/** Official names, lead first, joined as a JV when there is more than one. */
const fullFirmName = (firms = []) => {
  const names = firms.map(f => String(f.name || '').trim()).filter(Boolean);
  if (!names.length) return '';
  return names.length === 1 ? names[0] : `${names.join(' + ')} (JV)`;
};

const shapeBidder = (row) => ({
  ...row,
  firms: row.firms || [],
  display_name: (row.label || '').trim() || derivedLabel(row.firms || []),
});

async function plugin(fastify, opts) {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireTenderAccess);

  // ─── Per-firm CV wording ───────────────────────────────────────────────────

  fastify.get('/cv-variants', async (request) => {
    const { institute_id, field } = request.query;
    const params = [];
    // A firm sees its own wording plus the shared library; never another
    // firm's, which is the whole point of keeping them per firm.
    let where = 'WHERE is_active';
    if (institute_id) { params.push(institute_id); where += ` AND (institute_id IS NULL OR institute_id = $${params.length})`; }
    if (field) { params.push(field); where += ` AND field = $${params.length}`; }
    const { rows } = await pool.query(
      `SELECT * FROM cv_text_variants ${where} ORDER BY institute_id NULLS FIRST, field, label`, params);
    return rows;
  });

  fastify.post('/cv-variants', { preHandler: requireWriter }, async (request, reply) => {
    const { institute_id, field, label, person_type, position, body } = request.body || {};
    if (!label?.trim()) return reply.code(400).send({ error: 'A label is required' });
    const { rows } = await pool.query(
      `INSERT INTO cv_text_variants (institute_id, field, label, person_type, position, body)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [institute_id || null, field || 'detailed_tasks', label.trim(),
       person_type || null, position || null, body || '']);
    return reply.code(201).send(rows[0]);
  });

  fastify.put('/cv-variants/:id', { preHandler: requireWriter }, async (request, reply) => {
    const { institute_id, field, label, person_type, position, body } = request.body || {};
    const { rows } = await pool.query(
      `UPDATE cv_text_variants SET institute_id=$1, field=$2, label=$3, person_type=$4, position=$5, body=$6
        WHERE id=$7 RETURNING *`,
      [institute_id || null, field || 'detailed_tasks', label, person_type || null,
       position || null, body || '', request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  fastify.delete('/cv-variants/:id', { preHandler: requireWriter }, async (request) => {
    await pool.query('UPDATE cv_text_variants SET is_active = FALSE WHERE id = $1', [request.params.id]);
    return { deactivated: true };
  });

  // ─── Tenders ───────────────────────────────────────────────────────────────

  /** Bids still being worked on that have mandatory checklist lines open, for the Home to-do list. */
  fastify.get('/open-items', async () => {
    const { rows } = await pool.query(
      `SELECT t.id AS tender_id, t.title, COUNT(*)::int AS open
         FROM tender_requirements r JOIN tenders t ON t.id = r.tender_id
        WHERE r.mandatory AND NOT r.met AND COALESCE(t.status, '') NOT IN ('Awarded', 'Lost', 'Dropped')
        GROUP BY t.id, t.title ORDER BY open DESC, t.id DESC LIMIT 50`);
    return { items: rows };
  });

  fastify.get('/', async (request) => {
    // A firm runs several bids in a fiscal year, so the list is narrowed to one
    // firm and one year far more often than it is read whole.
    const { status, q, institute_id, fy, stage } = request.query;
    const params = [];
    let where = 'WHERE 1=1';
    if (status) { params.push(status); where += ` AND t.status = $${params.length}`; }
    if (institute_id) {
      params.push(institute_id);
      where += ` AND EXISTS (SELECT 1 FROM tender_bidders b
                              JOIN tender_bidder_firms bf ON bf.bidder_id = b.id
                             WHERE b.tender_id = t.id AND bf.institute_id = $${params.length})`;
    }
    if (fy) { params.push(fy); where += ` AND t.fy = $${params.length}`; }
    if (stage) { params.push(stage); where += ` AND t.stage = $${params.length}`; }
    if (q) {
      params.push(`%${q}%`);
      where += ` AND (t.title ILIKE $${params.length} OR t.reference_no ILIKE $${params.length})`;
    }
    const { rows } = await pool.query(`
      SELECT t.*,
             c.full_name AS client_full_name, c.short_name AS client_short_name,
             COALESCE((SELECT json_agg(json_build_object('id', b.id, 'label', b.label,
                          'status', b.status, 'firms', ${BIDDER_FIRMS_SQL})
                          ORDER BY b.sort_order, b.id)
                         FROM tender_bidders b WHERE b.tender_id = t.id), '[]') AS bidders,
             (SELECT COUNT(*)::int FROM tender_people tp WHERE tp.tender_id = t.id) AS proposed_count,
             (SELECT COUNT(*)::int FROM tender_occupations o WHERE o.tender_id = t.id) AS occupation_count,
             p.stage AS parent_stage, p.reference_no AS parent_reference, p.title AS parent_title,
             (SELECT COUNT(*)::int FROM tenders c2 WHERE c2.parent_tender_id = t.id) AS follow_on_count
        FROM tenders t
        LEFT JOIN tenders p ON p.id = t.parent_tender_id
        LEFT JOIN clients c ON c.id = t.client_id
        ${where}
       ORDER BY COALESCE(t.submission_date, '') DESC, t.id DESC`, params);
    return rows.map(r => ({ ...r, bidders: (r.bidders || []).map(shapeBidder) }));
  });

  /**
   * Who is already committed elsewhere.
   *
   * The same trainer cannot be put forward by two firms competing for one
   * notice — an evaluator seeing the same citizenship number on two bids reads
   * it as a fabricated team. Being on a *different* live bid is not forbidden,
   * but it is worth knowing before promising someone twice, so both are
   * returned and the screen decides which to block and which to merely flag.
   *
   * Bids that are over cannot conflict with anything, so they are left out.
   */
  /** What each post asked for the last time it was used, so a familiar post arrives with its requirements. */
  fastify.get('/post-library', async () => (await pool.query(`
    SELECT DISTINCT ON (lower(btrim(title)), occupation_id)
           title, category, occupation_id, min_experience_years, required_training, education_options, task_role
      FROM tender_positions
     WHERE COALESCE(education_options, '[]'::jsonb) <> '[]'::jsonb OR min_experience_years IS NOT NULL OR btrim(COALESCE(required_training, '')) <> ''
     ORDER BY lower(btrim(title)), occupation_id, id DESC`)).rows);

  fastify.get('/proposed-elsewhere', async (request) => {
    const { exclude_tender_id } = request.query;
    const params = [];
    let where = "WHERE t.status NOT IN ('Awarded', 'Lost', 'Dropped')";
    if (exclude_tender_id) {
      params.push(exclude_tender_id);
      where += ` AND t.id <> $${params.length}`;
    }
    const { rows } = await pool.query(`
      SELECT tp.person_id, t.id AS tender_id, t.title, t.stage, t.status,
             b.id AS bidder_id, b.label, ${BIDDER_FIRMS_SQL} AS firms
        FROM tender_people tp
        JOIN tenders t ON t.id = tp.tender_id
        LEFT JOIN tender_bidders b ON b.id = tp.bidder_id
        ${where}
       ORDER BY t.id`, params);
    return rows.map(r => ({ ...r, bidder_name: (r.label || '').trim() || derivedLabel(r.firms || []) }));
  });

  fastify.get('/:id', async (request, reply) => {
    const { id } = request.params;
    const [tender, occs, positions, people, bidders, chain] = await Promise.all([
      pool.query(`SELECT t.*, c.full_name AS client_full_name, c.short_name AS client_short_name
                    FROM tenders t
                    LEFT JOIN clients c ON c.id = t.client_id
                   WHERE t.id = $1`, [id]),
      pool.query(`SELECT o.id, o.name, o.sector, o.level, x.client_name FROM tender_occupations x
                    JOIN occupations o ON o.id = x.occupation_id WHERE x.tender_id = $1
                   ORDER BY x.sort_order, o.name`, [id]),
      pool.query(`SELECT pos.*, o.name AS occupation_name,
                         COALESCE(NULLIF(btrim(xo.client_name), ''), o.name) AS occupation_display
                    FROM tender_positions pos
                    LEFT JOIN occupations o ON o.id = pos.occupation_id
                    LEFT JOIN tender_occupations xo ON xo.tender_id = pos.tender_id AND xo.occupation_id = pos.occupation_id
                   WHERE pos.tender_id = $1
                   -- Key experts first, then the trainers trade by trade in the order the notice lists the trades.
                   ORDER BY (pos.category = 'Trainer'), COALESCE(xo.sort_order, 2147483647), pos.sort_order, pos.id`, [id]),
      pool.query(`SELECT tp.*, p.full_name, p.person_type, p.designation, p.profession,
                         o.name AS occupation_name,
                         COALESCE(NULLIF(btrim(xo.client_name), ''), o.name) AS occupation_display
                    FROM tender_people tp
                    JOIN hr_people p ON p.id = tp.person_id
                    LEFT JOIN occupations o ON o.id = tp.occupation_id
                    LEFT JOIN tender_occupations xo ON xo.tender_id = tp.tender_id AND xo.occupation_id = tp.occupation_id
                    LEFT JOIN tender_positions tpos ON tpos.id = tp.position_id
                   WHERE tp.tender_id = $1
                   ORDER BY tp.bidder_id, (tpos.category = 'Trainer'), COALESCE(xo.sort_order, 2147483647), tp.sort_order, tp.id`, [id]),
      pool.query(`SELECT b.*, ${BIDDER_FIRMS_SQL} AS firms
                    FROM tender_bidders b
                   WHERE b.tender_id = $1 ORDER BY b.sort_order, b.id`, [id]),
      // Both directions of the chain: what this stage came from, and what came
      // out of it. Shown so a bid reads as one thing across its stages.
      pool.query(`
        SELECT id, title, reference_no, stage, status, submission_date, parent_tender_id
          FROM tenders
         WHERE id = (SELECT parent_tender_id FROM tenders WHERE id = $1)
            OR parent_tender_id = $1
         ORDER BY id`, [id]),
    ]);
    if (!tender.rows.length) return reply.code(404).send({ error: 'Not found' });
    const row = tender.rows[0];
    return {
      ...row,
      occupations: occs.rows,
      positions: positions.rows,
      people: people.rows,
      bidders: bidders.rows.map(shapeBidder),
      came_from: chain.rows.find(c => c.id === row.parent_tender_id) || null,
      led_to: chain.rows.filter(c => c.parent_tender_id === row.id),
    };
  });

  const saveChildren = async (client, tenderId, body) => {
    // Only touched when the caller actually sends them. A step that edits the
    // notice must not wipe the firms a later step assigned.
    if (body.bidders) {
      // Existing bidders are updated in place rather than replaced, so the
      // staff already proposed under one survive an edit to another.
      const sent = body.bidders.filter(b => (b.firms || []).some(f => f.institute_id));
      const keep = sent.map(b => b.id).filter(Boolean);
      const spare = keep.length ? 'AND id <> ALL($2::int[])' : '';
      await client.query(
        `DELETE FROM tender_bidders WHERE tender_id = $1
          ${spare}`,
        keep.length ? [tenderId, keep] : [tenderId]);

      for (let i = 0; i < sent.length; i++) {
        const b = sent[i];
        let bidderId = b.id;
        if (bidderId) {
          await client.query(
            `UPDATE tender_bidders SET label=$1, status=$2, remarks=$3, sort_order=$4
              WHERE id=$5 AND tender_id=$6`,
            [b.label || null, b.status || 'Preparing', b.remarks || null, i, bidderId, tenderId]);
        } else {
          const { rows: [created] } = await client.query(
            `INSERT INTO tender_bidders (tender_id, label, status, remarks, sort_order)
             VALUES ($1,$2,$3,$4,$5) RETURNING id`,
            [tenderId, b.label || null, b.status || 'Preparing', b.remarks || null, i]);
          bidderId = created.id;
        }
        await client.query('DELETE FROM tender_bidder_firms WHERE bidder_id = $1', [bidderId]);
        const firms = (b.firms || []).filter(f => f.institute_id);
        for (let j = 0; j < firms.length; j++) {
          await client.query(
            `INSERT INTO tender_bidder_firms (bidder_id, institute_id, role, sort_order)
             VALUES ($1,$2,$3,$4) ON CONFLICT (bidder_id, institute_id)
             DO UPDATE SET role = $3, sort_order = $4`,
            // A solo bidder's only firm is the lead by definition.
            [bidderId, firms[j].institute_id,
             firms.length === 1 ? 'Lead' : (firms[j].role || 'JV Member'), j]);
        }
      }
    }
    /*
     * The posts the notice demands.
     *
     * Updated in place for the same reason the bidders are: tender_people
     * points at these rows, so replacing the list wholesale would drop every
     * slot assignment on the bid each time the notice was edited.
     */
    if (body.positions) {
      const sent = body.positions.filter(p => String(p.title || '').trim());
      const keep = sent.map(p => p.id).filter(Boolean);
      const spare = keep.length ? 'AND id <> ALL($2::int[])' : '';
      await client.query(
        `DELETE FROM tender_positions WHERE tender_id = $1
          ${spare}`,
        keep.length ? [tenderId, keep] : [tenderId]);

      for (let i = 0; i < sent.length; i++) {
        const p = sent[i];
        const vals = [String(p.title).trim(), p.category || 'Key expert',
          Math.max(1, parseInt(p.count, 10) || 1), p.min_education || null,
          Number.isInteger(parseInt(p.min_experience_years, 10))
            ? parseInt(p.min_experience_years, 10) : null,
          p.required_training || null, p.occupation_id || null, p.notes || null, i,
          JSON.stringify(cleanOptions(p.education_options)), String(p.task_role || '').trim() || null];
        if (p.id) {
          await client.query(
            `UPDATE tender_positions SET title=$1, category=$2, count=$3, min_education=$4,
               min_experience_years=$5, required_training=$6, occupation_id=$7, notes=$8, sort_order=$9,
               education_options=$10, task_role=$11
             WHERE id=$12 AND tender_id=$13`, [...vals, p.id, tenderId]);
        } else {
          await client.query(
            `INSERT INTO tender_positions (title, category, count, min_education,
               min_experience_years, required_training, occupation_id, notes, sort_order,
               education_options, task_role, tender_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [...vals, tenderId]);
        }
      }
    }
    if (!body.occupation_ids) return saveTenderPeople(client, tenderId, body);
    await client.query('DELETE FROM tender_occupations WHERE tender_id = $1', [tenderId]);
    const occIds = [...new Set((body.occupation_ids || [])
      .map(n => parseInt(n, 10)).filter(Number.isInteger))];
    if (occIds.length) {
      // What the client calls each trade, by occupation id; blank means the standard name.
      const names = body.occupation_names && typeof body.occupation_names === 'object' ? body.occupation_names : {};
      const called = occIds.map(n => String(names[n] ?? '').trim().slice(0, 200) || null);
      await client.query(
        `INSERT INTO tender_occupations (tender_id, occupation_id, client_name, sort_order)
         SELECT $1, u.id, u.name, u.ord FROM unnest($2::int[], $3::text[]) WITH ORDINALITY AS u(id, name, ord)
         ON CONFLICT DO NOTHING`, [tenderId, occIds, called]);
    }
    return saveTenderPeople(client, tenderId, body);
  };

  /**
   * Replace the proposed staff, for one firm if the caller names one.
   *
   * Scoped that way because the screen edits a single firm's team at a time:
   * replacing the whole tender's staff from one firm's list would silently
   * delete everybody the other firms had put forward.
   */
  const saveTenderPeople = async (client, tenderId, body) => {
    if (body.people) {
      const scope = body.people_bidder_id || null;
      if (scope) {
        await client.query(
          'DELETE FROM tender_people WHERE tender_id = $1 AND bidder_id = $2', [tenderId, scope]);
      } else {
        await client.query('DELETE FROM tender_people WHERE tender_id = $1', [tenderId]);
      }
      // One row per person per role. A person sent twice for the same role — or
      // twice with no role named at all — is one proposal, and the second would
      // otherwise print their CV again in the pack.
      const seen = new Set();
      const people = body.people.filter(p => {
        if (!p.person_id) return false;
        const key = `${p.bidder_id || scope || 0}:${p.person_id}:${p.occupation_id || 0}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      for (let i = 0; i < people.length; i++) {
        const p = people[i];
        await client.query(
          `INSERT INTO tender_people (tender_id, bidder_id, person_id, occupation_id,
             proposed_position, detailed_tasks, key_qualifications,
             tasks_variant_id, quals_variant_id, sort_order, position_id, adequacy, adequacy_variant_id,
             joining_date, joined_institute_id, firm_experience, joining_clients, joining_events)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
           ON CONFLICT DO NOTHING`,
          [tenderId, p.bidder_id || scope || null, p.person_id, p.occupation_id || null,
           p.proposed_position || null, p.detailed_tasks || null, p.key_qualifications || null,
           p.tasks_variant_id || null, p.quals_variant_id || null, i, p.position_id || null,
           p.adequacy || null, p.adequacy_variant_id || null,
           String(p.joining_date || '').trim() || null, p.joined_institute_id || null,
           JSON.stringify(cleanFirmExperience(p.firm_experience)),
           String(p.joining_clients || '').trim() || null,
           eventsFor({ from_date: p.joining_date, is_current: true, events_count: p.joining_events })]);
      }
    }
  };

  fastify.post('/', { preHandler: requireWriter }, async (request, reply) => {
    if (!request.body?.title?.trim()) return reply.code(400).send({ error: 'A title is required' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const cols = TENDER_FIELDS.join(',');
      const holders = TENDER_FIELDS.map((_, i) => `$${i + 1}`).join(',');
      const { rows: [t] } = await client.query(
        `INSERT INTO tenders (${cols}, created_by) VALUES (${holders}, $${TENDER_FIELDS.length + 1}) RETURNING *`,
        [...tenderValues(request.body), request.user.id]);
      await saveChildren(client, t.id, request.body);
      await client.query('COMMIT');
      return reply.code(201).send(t);
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  });

  /** The annex separator choices saved with one bidder's documents: design, wording, annexes and what is printed. */
  fastify.put('/:id/bidders/:bidderId/separators', { preHandler: requireWriter }, async (request, reply) => {
    const b = request.body || {};
    const pick = (v, list, d) => (list.includes(v) ? v : d);
    const clean = {
      theme: pick(b.theme, SEPARATOR_THEME_KEYS, 'minimal'),
      style: pick(b.style, ['annex', 'annexure', 'annexTo', 'annexureTo'], 'annex'),
      numbering: pick(b.numbering, ['num', 'alpha', 'roman'], 'num'),
      titles: (Array.isArray(b.titles) ? b.titles : []).map(t => String(t || '').trim().slice(0, 160)).filter(Boolean).slice(0, 60),
      assignment: String(b.assignment || '').slice(0, 300),
      showFirm: b.showFirm !== false,
      showAssignment: b.showAssignment !== false,
    };
    const { rows } = await pool.query('UPDATE tender_bidders SET separators=$1::jsonb WHERE id=$2 AND tender_id=$3 RETURNING id, separators', [JSON.stringify(clean), request.params.bidderId, request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  /** One firm's own settings for one bid: who signs, the bid and letter dates, its reference and a note. */
  fastify.put('/:id/bidders/:bidderId/settings', { preHandler: requireWriter }, async (request, reply) => {
    const b = request.body || {};
    const text = (v, n) => String(v ?? '').trim().slice(0, n);
    const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
    const clean = {
      signatory: text(b.signatory, 160),
      designation: text(b.designation, 160),
      bidDate: day(b.bidDate),
      letterDate: day(b.letterDate),
      refNo: text(b.refNo, 120),
      remarks: text(b.remarks, 1000),
    };
    // The cover page choices for this bidder's EOI/RFP, sent only by the cover picker (so Bid settings never wipes them).
    if (b.cover && typeof b.cover === 'object') {
      const c = b.cover;
      clean.cover = {
        ...(typeof c.include === 'boolean' ? { include: c.include } : {}),
        ...(typeof c.trades === 'boolean' ? { trades: c.trades } : {}),
        ...(typeof c.doNotOpen === 'boolean' ? { doNotOpen: c.doNotOpen } : {}),
        kind: text(c.kind, 60), copy: text(c.copy, 20), date: text(c.date, 60),
        lines: String(c.lines ?? '').slice(0, 1500), clientLines: String(c.clientLines ?? '').slice(0, 1500),
      };
      // The cover design for this bid (layout, colours, typeface), when it differs from the firm's own.
      const design = cleanCoverStyle(c.design);
      if (design) clean.cover.design = JSON.parse(design);
    }
    // The settings form omits `cover` and the cover picker omits everything else.
    if (b.coverOnly) for (const k of ['signatory', 'designation', 'bidDate', 'letterDate', 'refNo', 'remarks']) delete clean[k];
    const { rows } = await pool.query('UPDATE tender_bidders SET settings=COALESCE(settings,$4::jsonb) || $1::jsonb WHERE id=$2 AND tender_id=$3 RETURNING id, settings', [JSON.stringify(clean), request.params.bidderId, request.params.id, '{}']);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  // An approved letter: its subject and wording are kept on the bidder and used from then on.
  const LETTER_KEYS = ['poa', 'sdBlacklist', 'sdConflict', 'sdTor', 'conduct'];
  fastify.put('/:id/bidders/:bidderId/letters/:kind', { preHandler: requireWriter }, async (request, reply) => {
    const kind = request.params.kind;
    if (!LETTER_KEYS.includes(kind)) return reply.code(400).send({ error: 'Unknown letter' });
    const subject = String(request.body?.subject ?? '').trim().slice(0, 300);
    const body = String(request.body?.body ?? '').slice(0, 20000);
    if (!body.trim()) return reply.code(400).send({ error: 'The letter has no wording to approve' });
    const str = (v, n) => String(v ?? '').trim().slice(0, n);
    const to = Array.isArray(request.body?.to) ? request.body.to.slice(0, 8).map(x => str(x, 200)).filter(Boolean) : [];
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(request.body?.date || '')) ? String(request.body.date) : '';
    const signers = Array.isArray(request.body?.signers)
      ? request.body.signers.slice(0, 10).map(s => ({ name: str(s?.name, 120), designation: str(s?.designation, 120), ...(str(s?.firm, 160) ? { firm: str(s?.firm, 160) } : {}), ...(['left', 'center', 'right'].includes(s?.align) ? { align: s.align } : {}) })) : [];
    const subjectAlign = ['left', 'center', 'right'].includes(request.body?.subjectAlign) ? request.body.subjectAlign : '';
    const subjectColor = /^[0-9a-fA-F]{6}$/.test(String(request.body?.subjectColor || '')) ? String(request.body.subjectColor).toLowerCase() : '';
    const entry = { subject, body, ...(to.length ? { to } : {}), ...(date ? { date } : {}), ...(signers.length ? { signers } : {}), ...(subjectAlign ? { subjectAlign } : {}), ...(subjectColor ? { subjectColor } : {}), approvedAt: new Date().toISOString(), approvedBy: request.user?.id ?? null };
    const { rows } = await pool.query(
      `UPDATE tender_bidders SET settings = jsonb_set(COALESCE(settings,'{}'::jsonb), '{letters}',
         COALESCE(settings->'letters','{}'::jsonb) || jsonb_build_object($1::text, $2::jsonb), true)
       WHERE id=$3 AND tender_id=$4 RETURNING id, settings`, [kind, JSON.stringify(entry), request.params.bidderId, request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });
  fastify.delete('/:id/bidders/:bidderId/letters/:kind', { preHandler: requireWriter }, async (request, reply) => {
    if (!LETTER_KEYS.includes(request.params.kind)) return reply.code(400).send({ error: 'Unknown letter' });
    const { rows } = await pool.query(
      `UPDATE tender_bidders SET settings = COALESCE(settings,'{}'::jsonb) #- ARRAY['letters',$1::text]
       WHERE id=$2 AND tender_id=$3 RETURNING id, settings`, [request.params.kind, request.params.bidderId, request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  fastify.put('/:id', { preHandler: requireWriter }, async (request, reply) => {
    if (!request.body?.title?.trim()) return reply.code(400).send({ error: 'A title is required' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      /*
       * Which stage this one came from is written by /advance, not by a save.
       *
       * A body that does not mention it keeps it. Writing the column on every
       * save meant any client that sent only the notice's own fields — a status
       * change, a team assignment — silently cut an RFP off from its EOI.
       */
      const keepLineage = !Object.prototype.hasOwnProperty.call(request.body, 'parent_tender_id');
      const fields = keepLineage ? TENDER_FIELDS.filter(f => f !== 'parent_tender_id') : TENDER_FIELDS;
      const values = tenderValues(request.body).filter((_, i) => fields.includes(TENDER_FIELDS[i]));
      const sets = fields.map((f, i) => `${f}=$${i + 1}`).join(',');
      const { rows } = await client.query(
        `UPDATE tenders SET ${sets}, updated_at = NOW() WHERE id = $${fields.length + 1} RETURNING *`,
        [...values, request.params.id]);
      if (!rows.length) { await client.query('ROLLBACK'); return reply.code(404).send({ error: 'Not found' }); }
      await saveChildren(client, request.params.id, request.body);
      await client.query('COMMIT');
      return rows[0];
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  });

  // Only a superadmin deletes a tender: it takes its bidders and proposed team with it.
  // ─── Saved documents: the EOI or RFP built for a bidder ───────────────────

  const DOC_KINDS = ['EOI', 'RFP', 'CV', 'Experience letters'];
  const DOC_TYPES = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pdf: 'application/pdf',
  };
  const MAX_DOC_BYTES = 12 * 1024 * 1024;

  /** What is saved on this tender, newest first — never the file data itself. */
  fastify.get('/:id/documents', async (request) => {
    const { rows } = await pool.query(
      `SELECT d.id, d.tender_id, d.bidder_id, d.kind, d.file_name, d.content_type, d.file_size, d.created_at,
              (SELECT u.name FROM users u WHERE u.id = d.created_by) AS created_by_name
         FROM tender_documents d WHERE d.tender_id = $1 ORDER BY d.created_at DESC, d.id DESC`, [request.params.id]);
    return rows;
  });

  fastify.post('/:id/documents', { preHandler: requireWriter }, async (request, reply) => {
    const { bidder_id, kind, file_name, file_data } = request.body || {};
    if (!DOC_KINDS.includes(kind)) return reply.code(400).send({ error: 'kind must be EOI, RFP, CV or Experience letters' });
    const name = String(file_name || '').trim().replace(/[\\/]/g, '_').slice(0, 200);
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!name || !DOC_TYPES[ext]) return reply.code(400).send({ error: 'Only Word (.docx) or PDF files can be saved here.' });
    const b64 = String(file_data || '');
    if (!b64 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) return reply.code(400).send({ error: 'file_data must be the file, base64 encoded' });
    const bytes = Buffer.from(b64, 'base64').length;
    if (bytes > MAX_DOC_BYTES) return reply.code(413).send({ error: 'That file is larger than 12 MB.' });
    const { rows: [bidder] } = bidder_id
      ? await pool.query('SELECT id FROM tender_bidders WHERE id = $1 AND tender_id = $2', [bidder_id, request.params.id])
      : { rows: [] };
    if (!bidder) return reply.code(400).send({ error: 'That bidder is not on this tender' });
    const { rows } = await pool.query(
      `INSERT INTO tender_documents (tender_id, bidder_id, kind, file_name, content_type, file_size, file_data, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, tender_id, bidder_id, kind, file_name, content_type, file_size, created_at`,
      [request.params.id, bidder.id, kind, name, DOC_TYPES[ext], bytes, b64, request.user.id]);
    await logEvent(request.params.id, request.user.id, `${kind} saved for ${name}`);
    return reply.code(201).send(rows[0]);
  });

  fastify.get('/:id/documents/:docId/download', async (request, reply) => {
    const { rows: [d] } = await pool.query(
      'SELECT file_name, content_type, file_data FROM tender_documents WHERE id = $1 AND tender_id = $2',
      [request.params.docId, request.params.id]);
    if (!d) return reply.code(404).send({ error: 'Not found' });
    return reply.header('Content-Type', d.content_type || 'application/octet-stream')
      .header('Content-Disposition', `attachment; filename="${d.file_name.replace(/"/g, '')}"`)
      .send(Buffer.from(d.file_data, 'base64'));
  });

  fastify.delete('/:id/documents/:docId', { preHandler: requireWriter }, async (request, reply) => {
    const { rowCount } = await pool.query('DELETE FROM tender_documents WHERE id = $1 AND tender_id = $2',
      [request.params.docId, request.params.id]);
    if (!rowCount) return reply.code(404).send({ error: 'Not found' });
    return { deleted: true };
  });

  // ── Tender files, kept on the Filex file server ─────────────────────────
  // The notice PDF, bidding documents, BOQ, addenda, the signed receipt. The bytes live on Filex; this
  // server holds only where, and serves them back to people who can open the tender.
  const FILE_CATEGORIES = ['Notice', 'Bidding document', 'Addendum', 'BOQ', 'Receipt', 'Other'];
  const FILE_TYPES = {
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    zip: 'application/zip',
  };
  const MAX_FILE_BYTES = 14 * 1024 * 1024;   // the request limit is 20 MB, and base64 adds a third

  fastify.get('/:id/files', async (request) => {
    const { rows } = await pool.query(
      `SELECT f.id, f.tender_id, f.category, f.file_name, f.content_type, f.file_size, f.created_at,
              (SELECT u.name FROM users u WHERE u.id = f.created_by) AS created_by_name
         FROM tender_files f WHERE f.tender_id = $1 ORDER BY f.created_at DESC, f.id DESC`, [request.params.id]);
    return { enabled: filex.enabled(), files: rows };
  });

  fastify.post('/:id/files', { preHandler: requireWriter }, async (request, reply) => {
    if (!filex.enabled()) return reply.code(503).send({ error: 'File storage is not set up on this server yet.' });
    const { category, file_name, file_data } = request.body || {};
    const name = String(file_name || '').trim().replace(/[\\/]/g, '_').slice(0, 200);
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!name || !FILE_TYPES[ext]) return reply.code(400).send({ error: 'That file type cannot be kept here. Use PDF, Word, Excel, an image or a ZIP.' });
    const b64 = String(file_data || '');
    if (!b64 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) return reply.code(400).send({ error: 'file_data must be the file, base64 encoded' });
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length > MAX_FILE_BYTES) return reply.code(413).send({ error: 'That file is larger than 14 MB.' });
    const { rows: [t] } = await pool.query('SELECT id FROM tenders WHERE id = $1', [request.params.id]);
    if (!t) return reply.code(404).send({ error: 'Not found' });
    const storagePath = filex.pathFor(t.id, name);
    try { await filex.upload(storagePath, bytes); }
    catch (e) { request.log.error(e); return reply.code(502).send({ error: 'The file server did not take that file. Try again in a moment.' }); }
    const { rows } = await pool.query(
      `INSERT INTO tender_files (tender_id, category, file_name, content_type, file_size, storage_path, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, tender_id, category, file_name, content_type, file_size, created_at`,
      [t.id, FILE_CATEGORIES.includes(category) ? category : 'Other', name, FILE_TYPES[ext], bytes.length, storagePath, request.user.id]);
    await logEvent(t.id, request.user.id, `File added: ${name}`);
    return reply.code(201).send(rows[0]);
  });

  /** View (inline) or, with ?download=1, save a file. The bytes come from Filex through this server. */
  fastify.get('/:id/files/:fileId', async (request, reply) => {
    const { rows: [f] } = await pool.query(
      'SELECT file_name, content_type, storage_path FROM tender_files WHERE id = $1 AND tender_id = $2',
      [request.params.fileId, request.params.id]);
    if (!f) return reply.code(404).send({ error: 'Not found' });
    let bytes;
    try { bytes = await filex.download(f.storage_path); }
    catch (e) { request.log.error(e); return reply.code(502).send({ error: 'The file server could not give that file back.' }); }
    const inlineOk = /^(application\/pdf|image\/|text\/plain)/.test(f.content_type || '');
    const how = request.query.download || !inlineOk ? 'attachment' : 'inline';
    return reply.header('Content-Type', f.content_type || 'application/octet-stream')
      .header('Content-Disposition', `${how}; filename="${f.file_name.replace(/["\r\n]/g, '')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(bytes);
  });

  fastify.delete('/:id/files/:fileId', { preHandler: requireWriter }, async (request, reply) => {
    const { rows: [f] } = await pool.query('SELECT id, file_name, storage_path FROM tender_files WHERE id = $1 AND tender_id = $2',
      [request.params.fileId, request.params.id]);
    if (!f) return reply.code(404).send({ error: 'Not found' });
    try { await filex.remove(f.storage_path); }
    catch (e) { request.log.error(e); if (e.status !== 404) return reply.code(502).send({ error: 'The file server did not remove that file. Try again in a moment.' }); }
    await pool.query('DELETE FROM tender_files WHERE id = $1', [f.id]);
    await logEvent(request.params.id, request.user.id, `File removed: ${f.file_name}`);
    return { deleted: true };
  });

  // ── Forms pack and requirements checklist ───────────────────────────────
  // The Bolpatra standard EOI set. A notice may drop or add forms, so each is
  // switchable per tender; the RFP stage carries the team's CVs and evidence only.
  const FORM_SET = {
    EOI: ['letter', 'applicant', 'experience', 'capacity', 'experts', 'attorney', 'declaration', 'conduct'],
    RFP: ['experts', 'evidence'],
  };
  const FORM_STATUSES = ['Not started', 'Draft', 'Approved'];

  /** One line of history on a tender. Never lets a logging failure break the action it describes. */
  const logEvent = async (tenderId, userId, text) => {
    try { await pool.query('INSERT INTO tender_events (tender_id, text, user_id) VALUES ($1,$2,$3)', [tenderId, String(text).slice(0, 300), userId || null]); }
    catch { /* history is a convenience */ }
  };
  const FORM_NAMES = { letter: 'Form 1', applicant: 'Form 2', experience: 'Form 3', capacity: 'Form 4', experts: 'Form 5', evidence: 'Supporting evidence',
    attorney: 'Power of attorney', declaration: 'Self-declaration', conduct: 'Code of conduct and ethics commitment' };

  fastify.get('/:id/events', async (request) => {
    const { rows } = await pool.query(
      `SELECT e.id, e.text, e.created_at, (SELECT u.name FROM users u WHERE u.id = e.user_id) AS user_name
         FROM tender_events e WHERE e.tender_id = $1 ORDER BY e.id DESC LIMIT 60`, [request.params.id]);
    return rows;
  });

  fastify.post('/:id/events', { preHandler: requireWriter }, async (request, reply) => {
    const text = String(request.body?.text || '').trim();
    if (!text) return reply.code(400).send({ error: 'text is required' });
    const { rows: [t] } = await pool.query('SELECT id FROM tenders WHERE id = $1', [request.params.id]);
    if (!t) return reply.code(404).send({ error: 'Not found' });
    await logEvent(t.id, request.user.id, text);
    return reply.code(201).send({ ok: true });
  });

  // Templates: the checklist and the forms switched on, kept to start the next notice from.
  fastify.get('/templates', async () => {
    const { rows } = await pool.query(
      'SELECT id, name, forms, requirements, created_at FROM tender_templates ORDER BY name');
    return rows;
  });

  fastify.post('/:id/save-as-template', { preHandler: requireWriter }, async (request, reply) => {
    const name = String(request.body?.name || '').trim().slice(0, 80);
    if (!name) return reply.code(400).send({ error: 'Give the template a name' });
    const { rows: [t] } = await pool.query('SELECT id, stage FROM tenders WHERE id = $1', [request.params.id]);
    if (!t) return reply.code(404).send({ error: 'Not found' });
    const [{ rows: forms }, { rows: reqs }] = await Promise.all([
      pool.query('SELECT form_key, enabled FROM tender_forms WHERE tender_id = $1', [t.id]),
      pool.query('SELECT label, mandatory, answered_by FROM tender_requirements WHERE tender_id = $1 ORDER BY sort_order, id', [t.id]),
    ]);
    if (!reqs.length && !forms.length) return reply.code(400).send({ error: 'There is no checklist or form choice on this tender to save yet.' });
    const { rows: [row] } = await pool.query(
      `INSERT INTO tender_templates (name, forms, requirements, created_by) VALUES ($1,$2,$3,$4)
       RETURNING id, name, forms, requirements, created_at`,
      [name, JSON.stringify(Object.fromEntries(forms.map(f => [f.form_key, f.enabled]))), JSON.stringify(reqs), request.user.id]);
    await logEvent(t.id, request.user.id, `Saved the checklist as template “${name}”`);
    return reply.code(201).send(row);
  });

  fastify.post('/:id/apply-template', { preHandler: requireWriter }, async (request, reply) => {
    const { rows: [tpl] } = await pool.query('SELECT id, name, forms, requirements FROM tender_templates WHERE id = $1', [request.body?.template_id]);
    if (!tpl) return reply.code(404).send({ error: 'Template not found' });
    const { rows: [t] } = await pool.query('SELECT id FROM tenders WHERE id = $1', [request.params.id]);
    if (!t) return reply.code(404).send({ error: 'Not found' });
    for (const [key, enabled] of Object.entries(tpl.forms || {})) {
      await pool.query(
        `INSERT INTO tender_forms (tender_id, form_key, enabled) VALUES ($1,$2,$3)
         ON CONFLICT (tender_id, form_key) DO UPDATE SET enabled = EXCLUDED.enabled`, [t.id, key, !!enabled]);
    }
    const { rows: have } = await pool.query('SELECT lower(label) AS l FROM tender_requirements WHERE tender_id = $1', [t.id]);
    const seen = new Set(have.map(r => r.l));
    const { rows: [m] } = await pool.query('SELECT COALESCE(MAX(sort_order),0) AS m FROM tender_requirements WHERE tender_id = $1', [t.id]);
    let order = m.m, added = 0;
    for (const r of (tpl.requirements || [])) {
      if (!r.label || seen.has(String(r.label).toLowerCase())) continue;
      await pool.query(
        'INSERT INTO tender_requirements (tender_id, label, mandatory, answered_by, sort_order) VALUES ($1,$2,$3,$4,$5)',
        [t.id, String(r.label).slice(0, 300), r.mandatory !== false, r.answered_by || null, ++order]);
      added++;
    }
    await logEvent(t.id, request.user.id, `Started from template “${tpl.name}” (${added} checklist item${added === 1 ? '' : 's'} added)`);
    return { added };
  });

  fastify.delete('/templates/:tid', { preHandler: requireWriter }, async (request, reply) => {
    const { rowCount } = await pool.query('DELETE FROM tender_templates WHERE id = $1', [request.params.tid]);
    if (!rowCount) return reply.code(404).send({ error: 'Not found' });
    return { deleted: true };
  });

  fastify.get('/:id/forms', async (request, reply) => {
    const { rows: [t] } = await pool.query('SELECT stage FROM tenders WHERE id = $1', [request.params.id]);
    if (!t) return reply.code(404).send({ error: 'Not found' });
    const { rows } = await pool.query(
      `SELECT f.form_key, f.enabled, f.status, f.approved_at, f.note,
              (SELECT u.name FROM users u WHERE u.id = f.approved_by) AS approved_by_name
         FROM tender_forms f WHERE f.tender_id = $1`, [request.params.id]);
    const by = Object.fromEntries(rows.map(r => [r.form_key, r]));
    const keys = [...new Set([...(FORM_SET[t.stage] || FORM_SET.EOI), ...rows.map(r => r.form_key)])];
    return keys.map(k => by[k] || { form_key: k, enabled: true, status: 'Not started', approved_at: null, note: null, approved_by_name: null });
  });

  fastify.put('/:id/forms/:key', { preHandler: requireWriter }, async (request, reply) => {
    const { enabled, status, note } = request.body || {};
    const key = String(request.params.key || '').replace(/[^a-z0-9_]/g, '').slice(0, 40);
    if (!key) return reply.code(400).send({ error: 'Unknown form' });
    if (status !== undefined && !FORM_STATUSES.includes(status)) return reply.code(400).send({ error: 'status must be one of: ' + FORM_STATUSES.join(', ') });
    const { rows: [t] } = await pool.query('SELECT id FROM tenders WHERE id = $1', [request.params.id]);
    if (!t) return reply.code(404).send({ error: 'Not found' });
    const approving = status === 'Approved';
    const { rows: [row] } = await pool.query(
      `INSERT INTO tender_forms (tender_id, form_key, enabled, status, approved_by, approved_at, note)
       VALUES ($1,$2,COALESCE($3,TRUE),COALESCE($4,'Not started'),$5,$6,$7)
       ON CONFLICT (tender_id, form_key) DO UPDATE SET
         enabled = COALESCE($3, tender_forms.enabled),
         status = COALESCE($4, tender_forms.status),
         approved_by = CASE WHEN $4 IS NULL THEN tender_forms.approved_by WHEN $4 = 'Approved' THEN $5 ELSE NULL END,
         approved_at = CASE WHEN $4 IS NULL THEN tender_forms.approved_at WHEN $4 = 'Approved' THEN $6 ELSE NULL END,
         note = COALESCE($7, tender_forms.note)
       RETURNING form_key, enabled, status, approved_at, note`,
      [request.params.id, key, enabled ?? null, status ?? null, approving ? request.user.id : null,
       approving ? new Date() : null, note === undefined ? null : String(note).slice(0, 500)]);
    const nm = FORM_NAMES[key] || key;
    if (status !== undefined) await logEvent(t.id, request.user.id, `${nm}: ${status}`);
    if (enabled === false) await logEvent(t.id, request.user.id, `${nm} switched off for this notice`);
    if (enabled === true) await logEvent(t.id, request.user.id, `${nm} switched on`);
    return row;
  });

  fastify.get('/:id/requirements', async (request) => {
    const { rows } = await pool.query(
      'SELECT id, label, mandatory, answered_by, met, sort_order FROM tender_requirements WHERE tender_id = $1 ORDER BY sort_order, id',
      [request.params.id]);
    return rows;
  });

  fastify.post('/:id/requirements', { preHandler: requireWriter }, async (request, reply) => {
    const body = request.body || {};
    const items = (Array.isArray(body.items) ? body.items : [body]).map(x => ({
      label: String(x.label || '').trim().slice(0, 300), mandatory: x.mandatory !== false,
      answered_by: x.answered_by ? String(x.answered_by).slice(0, 60) : null })).filter(x => x.label);
    if (!items.length) return reply.code(400).send({ error: 'A requirement needs a label' });
    const { rows: [t] } = await pool.query('SELECT id FROM tenders WHERE id = $1', [request.params.id]);
    if (!t) return reply.code(404).send({ error: 'Not found' });
    const { rows: [m] } = await pool.query('SELECT COALESCE(MAX(sort_order),0) AS m FROM tender_requirements WHERE tender_id = $1', [t.id]);
    let order = m.m;
    const made = [];
    for (const x of items) {
      const { rows: [r] } = await pool.query(
        `INSERT INTO tender_requirements (tender_id, label, mandatory, answered_by, sort_order)
         VALUES ($1,$2,$3,$4,$5) RETURNING id, label, mandatory, answered_by, met, sort_order`,
        [t.id, x.label, x.mandatory, x.answered_by, ++order]);
      made.push(r);
    }
    return reply.code(201).send(made);
  });

  fastify.put('/:id/requirements/:rid', { preHandler: requireWriter }, async (request, reply) => {
    const { label, mandatory, answered_by, met } = request.body || {};
    const { rows: [r] } = await pool.query(
      `UPDATE tender_requirements SET
         label = COALESCE($3, label), mandatory = COALESCE($4, mandatory),
         answered_by = CASE WHEN $5::boolean THEN $6 ELSE answered_by END, met = COALESCE($7, met)
       WHERE id = $1 AND tender_id = $2
       RETURNING id, label, mandatory, answered_by, met, sort_order`,
      [request.params.rid, request.params.id, label === undefined ? null : String(label).trim().slice(0, 300) || null,
       mandatory ?? null, answered_by !== undefined, answered_by ? String(answered_by).slice(0, 60) : null, met ?? null]);
    if (!r) return reply.code(404).send({ error: 'Not found' });
    return r;
  });

  fastify.delete('/:id/requirements/:rid', { preHandler: requireWriter }, async (request, reply) => {
    const { rowCount } = await pool.query('DELETE FROM tender_requirements WHERE id = $1 AND tender_id = $2',
      [request.params.rid, request.params.id]);
    if (!rowCount) return reply.code(404).send({ error: 'Not found' });
    return { deleted: true };
  });


  // ── Documents attached to the checklist ─────────────────────────────────
  // A requirement is answered by documents from the bidding firms' libraries: letters kept on Filex,
  // and the pages of the firm's certificates. Attaching links a file; nothing is copied.
  const CERTS = {
    ocr_registration: 'Company registration (OCR)', ocr_renewal: 'Company renewal (OCR)',
    local_level_registration: 'Local level registration', local_level_renewal: 'Local level renewal',
    vat_registration: 'VAT / PAN registration', tax_clearance_doc: 'Tax clearance certificate', vat_extension: 'VAT date extension',
    ctevt_affiliation: 'CTEVT affiliation', ctevt_renewal: 'CTEVT renewal',
  };
  const pagesOf = (v) => {
    if (!v) return [];
    try { const p = JSON.parse(v); return Array.isArray(p) ? p.filter(Boolean) : [v]; } catch { return [v]; }
  };
  const tenderFirmIds = async (tenderId) =>
    (await pool.query('SELECT institute_id FROM tender_firms WHERE tender_id = $1', [tenderId])).rows.map(r => r.institute_id);

  /** What the bidding firms have on file, from the files store: their files, and their assignments with the files linked to each. */
  fastify.get('/:id/library', async (request) => {
    const ids = await tenderFirmIds(request.params.id);
    const types = fileTypes.TYPES.map(({ id, label, group }) => ({ id, label, group }));
    if (!ids.length) return { firms: [], files: [], assignments: [], types };
    for (const id of ids) { try { await syncFiles(pool, id); } catch (e) { request.log.error(e); } }
    const { rows: firms } = await pool.query('SELECT id, name, acronym FROM institutes WHERE id = ANY($1::int[]) ORDER BY name', [ids]);
    const { rows: files } = await pool.query(
      `SELECT f.id, f.institute_id, f.type, f.file_name, f.file_size, f.fiscal_years, f.issue_date, f.expiry_date, f.created_at, ${linksFor(request.user)} AS links
         FROM files f WHERE f.institute_id = ANY($1::int[]) ORDER BY f.type, f.created_at DESC, f.id DESC`, [ids]);
    const { rows: assignments } = await pool.query(
      `SELECT a.id, a.institute_id, a.assignment_name AS name, a.fiscal_year AS fy,
              COALESCE(c.short_name, c.full_name, a.client_name_manual, '') AS client,
              COALESCE((SELECT json_agg(fl.file_id) FROM file_links fl WHERE fl.target = 'assignment' AND fl.target_id = a.id), '[]') AS file_ids
         FROM assignments a LEFT JOIN clients c ON c.id = a.client_id
        WHERE a.institute_id = ANY($1::int[])${assignmentScope(request.user, 'a')} ORDER BY a.fiscal_year DESC, a.id DESC`, [ids]);
    return { firms, files, assignments, types };
  });

  const DOC_SELECT = `SELECT d.id, d.requirement_id, d.source, d.letter_id, d.institute_id, d.field, d.page, d.label, d.print_mode,
      COALESCE(x.id, lf.id) AS file_id, COALESCE(x.file_name, l.file_name) AS file_name, COALESCE(x.file_size, l.file_size) AS file_size, COALESCE(x.type, l.kind) AS kind, COALESCE(x.expiry_date, lf.expiry_date) AS expiry_date, fi.acronym AS firm, COALESCE(x.fiscal_years, lf.fiscal_years) AS fiscal_years
    FROM tender_requirement_docs d
    LEFT JOIN files x ON x.id = d.file_id
    LEFT JOIN experience_letters l ON l.id = d.letter_id
    LEFT JOIN files lf ON lf.legacy_source = 'letter' AND lf.legacy_id = d.letter_id::text
    LEFT JOIN institutes fi ON fi.id = COALESCE(x.institute_id, lf.institute_id, d.institute_id)`;

  /** The attached documents of a tender; certificate pages are given a file name with the right ending. */
  const attachedDocs = async (tenderId) => {
    const { rows } = await pool.query(`${DOC_SELECT} WHERE d.tender_id = $1 ORDER BY d.requirement_id NULLS FIRST, d.sort_order, d.id`, [tenderId]);
    const certIds = [...new Set(rows.filter(r => r.source === 'cert').map(r => r.institute_id))];
    const have = {};
    if (certIds.length) {
      const { rows: firms } = await pool.query(`SELECT id, ${Object.keys(CERTS).join(', ')} FROM institutes WHERE id = ANY($1::int[])`, [certIds]);
      firms.forEach(f => { have[f.id] = f; });
    }
    return rows.map(r => {
      if (r.source !== 'cert') return r;
      const url = pagesOf(have[r.institute_id]?.[r.field])[r.page] || '';
      const ext = /\.(pdf|png|jpe?g)(\?|$)/i.exec(url)?.[1]?.toLowerCase().replace('jpeg', 'jpg') || (url.startsWith('data:application/pdf') ? 'pdf' : 'jpg');
      return { ...r, file_name: `${r.label}.${ext}` };
    });
  };
  fastify.get('/:id/requirement-docs', async (request) => attachedDocs(request.params.id));

  fastify.post('/:id/requirements/:rid/docs', { preHandler: requireWriter }, async (request, reply) => {
    const { rows: [req] } = await pool.query('SELECT id FROM tender_requirements WHERE id = $1 AND tender_id = $2', [request.params.rid, request.params.id]);
    if (!req) return reply.code(404).send({ error: 'Not found' });
    const firmIds = await tenderFirmIds(request.params.id);
    const items = Array.isArray((request.body || {}).items) ? request.body.items.slice(0, 100) : [];
    const { rows: [m] } = await pool.query('SELECT COALESCE(MAX(sort_order),0) AS m FROM tender_requirement_docs WHERE requirement_id = $1', [req.id]);
    let order = m.m, added = 0;
    for (const it of items) {
      if (it.file_id != null) {
        const { rows: [f] } = await pool.query('SELECT id, file_name FROM files WHERE id = $1 AND institute_id = ANY($2::int[])', [Number(it.file_id), firmIds]);
        if (!f) continue;
        const { rowCount } = await pool.query(`SELECT 1 FROM tender_requirement_docs d LEFT JOIN files lf ON lf.legacy_source = 'letter' AND lf.legacy_id = d.letter_id::text
           WHERE d.requirement_id = $1 AND (d.file_id = $2 OR lf.id = $2)`, [req.id, f.id]);
        if (rowCount) continue;
        await pool.query(`INSERT INTO tender_requirement_docs (tender_id, requirement_id, source, file_id, label, sort_order) VALUES ($1,$2,'file',$3,$4,$5)`,
          [request.params.id, req.id, f.id, f.file_name, ++order]);
        added++;
      } else if (it.source === 'letter') {
        const { rows: [l] } = await pool.query('SELECT id, file_name FROM experience_letters WHERE id = $1 AND institute_id = ANY($2::int[])', [Number(it.letter_id), firmIds]);
        if (!l) continue;
        const { rowCount } = await pool.query('SELECT 1 FROM tender_requirement_docs WHERE requirement_id = $1 AND letter_id = $2', [req.id, l.id]);
        if (rowCount) continue;
        await pool.query(`INSERT INTO tender_requirement_docs (tender_id, requirement_id, source, letter_id, label, sort_order) VALUES ($1,$2,'letter',$3,$4,$5)`,
          [request.params.id, req.id, l.id, l.file_name, ++order]);
        added++;
      } else if (it.source === 'cert' && CERTS[it.field] && firmIds.includes(Number(it.institute_id))) {
        const { rows: [f] } = await pool.query(`SELECT ${it.field} AS v FROM institutes WHERE id = $1`, [Number(it.institute_id)]);
        const pages = pagesOf(f?.v), page = Number(it.page);
        if (!Number.isInteger(page) || page < 0 || page >= pages.length) continue;
        const { rowCount } = await pool.query('SELECT 1 FROM tender_requirement_docs WHERE requirement_id = $1 AND institute_id = $2 AND field = $3 AND page = $4', [req.id, Number(it.institute_id), it.field, page]);
        if (rowCount) continue;
        await pool.query(`INSERT INTO tender_requirement_docs (tender_id, requirement_id, source, institute_id, field, page, label, sort_order) VALUES ($1,$2,'cert',$3,$4,$5,$6,$7)`,
          [request.params.id, req.id, Number(it.institute_id), it.field, page, CERTS[it.field] + (pages.length > 1 ? ' (page ' + (page + 1) + ')' : ''), ++order]);
        added++;
      }
    }
    if (added) {
      await pool.query('UPDATE tender_requirements SET met = TRUE WHERE id = $1', [req.id]);
      await logEvent(request.params.id, request.user.id, `${added} document${added === 1 ? '' : 's'} attached to a checklist item`);
    }
    return reply.code(201).send(await attachedDocs(request.params.id));
  });

  /** The fiscal years the bid covers; experience, NSTB, tax and audit documents are limited to them. */
  fastify.put('/:id/bid-years', { preHandler: requireWriter }, async (request, reply) => {
    const years = [...new Set((Array.isArray((request.body || {}).years) ? request.body.years : []).map(String).filter(y => /^\d{4}\/\d{2}$/.test(y)))].sort().reverse().slice(0, 20);
    const { rowCount } = await pool.query('UPDATE tenders SET bid_fiscal_years = $1 WHERE id = $2', [years, request.params.id]);
    if (!rowCount) return reply.code(404).send({ error: 'Not found' });
    return { years };
  });

  /** Firm documents for the bid as a whole, picked from the bidding firms' Files and not tied to a checklist line. */
  fastify.post('/:id/bid-docs', { preHandler: requireWriter }, async (request, reply) => {
    const firmIds = await tenderFirmIds(request.params.id);
    const { rows: [tr] } = await pool.query('SELECT bid_fiscal_years FROM tenders WHERE id = $1', [request.params.id]);
    const years = tr?.bid_fiscal_years || [];
    const items = Array.isArray((request.body || {}).items) ? request.body.items.slice(0, 200) : [];
    const { rows: [m] } = await pool.query('SELECT COALESCE(MAX(sort_order),0) AS m FROM tender_requirement_docs WHERE tender_id = $1 AND requirement_id IS NULL', [request.params.id]);
    let order = m.m, added = 0;
    for (const it of items) {
      if (it.file_id == null) continue;
      const { rows: [f] } = await pool.query('SELECT id, file_name, type, fiscal_years FROM files WHERE id = $1 AND institute_id = ANY($2::int[])', [Number(it.file_id), firmIds]);
      if (!f) continue;
      if (years.length && FY_BOUND.includes(f.type) && (f.fiscal_years || []).length && !f.fiscal_years.some(y => years.includes(y))) continue;
      const { rowCount } = await pool.query('SELECT 1 FROM tender_requirement_docs WHERE tender_id = $1 AND requirement_id IS NULL AND file_id = $2', [request.params.id, f.id]);
      if (rowCount) continue;
      await pool.query(`INSERT INTO tender_requirement_docs (tender_id, requirement_id, source, file_id, label, sort_order) VALUES ($1,NULL,'file',$2,$3,$4)`,
        [request.params.id, f.id, f.file_name, ++order]);
      added++;
    }
    if (added) await logEvent(request.params.id, request.user.id, `${added} firm document${added === 1 ? '' : 's'} added to the bid`);
    return reply.code(201).send(await attachedDocs(request.params.id));
  });

  /** Whether a document goes into the printed bid, is only checked for validity, or is not printed. NULL restores the default. */
  fastify.put('/:id/requirement-docs/:docId/print', { preHandler: requireWriter }, async (request, reply) => {
    const mode = (request.body || {}).print_mode ?? null;
    if (mode !== null && !['print', 'check', 'skip'].includes(mode)) return reply.code(400).send({ error: 'Unknown print mode' });
    const { rowCount } = await pool.query('UPDATE tender_requirement_docs SET print_mode = $1 WHERE id = $2 AND tender_id = $3', [mode, request.params.docId, request.params.id]);
    if (!rowCount) return reply.code(404).send({ error: 'Not found' });
    return { print_mode: mode };
  });

  fastify.delete('/:id/requirement-docs/:docId', { preHandler: requireWriter }, async (request, reply) => {
    const { rowCount } = await pool.query('DELETE FROM tender_requirement_docs WHERE id = $1 AND tender_id = $2', [request.params.docId, request.params.id]);
    if (!rowCount) return reply.code(404).send({ error: 'Not found' });
    return { deleted: true };
  });

  /** One attached file: a Filex letter, or a certificate page read from the firm's own storage. */
  fastify.get('/:id/requirement-docs/:docId/file', async (request, reply) => {
    const { rows: [d] } = await pool.query(
      `SELECT d.*, l.file_name, l.content_type, l.storage_path FROM tender_requirement_docs d
         LEFT JOIN experience_letters l ON l.id = d.letter_id WHERE d.id = $1 AND d.tender_id = $2`, [request.params.docId, request.params.id]);
    if (!d) return reply.code(404).send({ error: 'Not found' });
    let bytes, type, name;
    try {
      if (d.source === 'file') {
        const { rows: [f] } = await pool.query('SELECT * FROM files WHERE id = $1', [d.file_id]);
        if (!f) return reply.code(404).send({ error: 'Not found' });
        bytes = await readBytes(f); type = f.content_type; name = f.file_name;
      } else if (d.source === 'letter') { bytes = await filex.download(d.storage_path); type = d.content_type; name = d.file_name; }
      else {
        const { rows: [f] } = await pool.query(`SELECT ${CERTS[d.field] ? d.field : 'id'} AS v FROM institutes WHERE id = $1`, [d.institute_id]);
        const url = pagesOf(f?.v)[d.page];
        if (!url) return reply.code(404).send({ error: 'Not found' });
        if (url.startsWith('data:')) { const m = /^data:([^;,]+)[^,]*;base64,(.*)$/s.exec(url); if (!m) throw new Error('bad data'); type = m[1]; bytes = Buffer.from(m[2], 'base64'); }
        else {
          const base = String(process.env.R2_PUBLIC_URL || '').replace(/\/+$/, '');
          if (!base || !url.startsWith(base + '/')) return reply.code(502).send({ error: 'That file is not kept where this server can read it.' });
          const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
          if (!res.ok) throw new Error(`storage ${res.status}`);
          type = res.headers.get('content-type') || 'application/octet-stream'; bytes = Buffer.from(await res.arrayBuffer());
        }
        const ext = /\/(pdf|png|jpe?g|webp)/i.exec(type)?.[1]?.replace('jpeg', 'jpg') || 'jpg';
        name = `${(d.label || 'document').replace(/[^\w.\- ()]+/g, '_')}.${ext}`;
      }
    } catch (e) { request.log.error(e); return reply.code(502).send({ error: 'Could not get that file.' }); }
    const inlineOk = /^(application\/pdf|image\/)/.test(type || '');
    return reply.header('Content-Type', type || 'application/octet-stream')
      .header('Content-Disposition', `${request.query.download || !inlineOk ? 'attachment' : 'inline'}; filename="${String(name).replace(/["\r\n]/g, '')}"`)
      .header('X-Content-Type-Options', 'nosniff').send(bytes);
  });

  fastify.delete('/:id', { preHandler: requireSuperAdmin }, async (request, reply) => {
    const { rowCount } = await pool.query('DELETE FROM tenders WHERE id = $1', [request.params.id]);
    if (!rowCount) return reply.code(404).send({ error: 'Not found' });
    return { deleted: true };
  });

  /**
   * Carry a shortlisted EOI forward to its RFP.
   *
   * A new row rather than a changed one: the EOI was a submission in its own
   * right, with its own reference and deadline, and overwriting it would lose
   * the record of what was actually sent. What does carry over is the work —
   * the firm, the client, the occupations and the proposed team, wording and
   * all — because at RFP stage that is the starting point, not a blank page.
   *
   * Reference number and dates are deliberately not copied: they belong to the
   * new notice, and a stale deadline carried forward is worse than an empty one.
   */
  /**
   * Start a new bid from an old one.
   *
   * Not a stage: the copy is a separate notice with no parent, for the client
   * who advertises the same training again next year or in the next ward. What
   * describes the work carries over — client, trades, posts, scoring — and what
   * identifies the old notice does not: its reference number and dates would be
   * wrong on the new one and look right. Bidders and their teams are optional,
   * because a similar notice is often answered by a different line-up.
   */
  fastify.post('/:id/copy', { preHandler: requireWriter }, async (request, reply) => {
    const { id } = request.params;
    const { title, include_bidders = true, include_teams = false } = request.body || {};
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: [from] } = await client.query('SELECT * FROM tenders WHERE id = $1', [id]);
      if (!from) { await client.query('ROLLBACK'); return reply.code(404).send({ error: 'Not found' }); }

      const NOT_COPIED = ['reference_no', 'published_date', 'submission_date', 'submission_time',
        'document_deadline', 'parent_tender_id', 'status'];
      const cols = TENDER_FIELDS.filter(f => !NOT_COPIED.includes(f));
      const vals = cols.map(f => f === 'title' ? (String(title || '').trim() || `${from.title} (copy)`) : from[f]);
      const marks = cols.map((_, i) => '$' + (i + 1)).join(',');
      const { rows: [next] } = await client.query(
        `INSERT INTO tenders (${cols.join(',')}, status, created_by)
         VALUES (${marks}, 'Preparing', $${cols.length + 1})
         RETURNING *`, [...vals, request.user.id]);

      await client.query(
        `INSERT INTO tender_occupations (tender_id, occupation_id, client_name, sort_order)
         SELECT $1, occupation_id, client_name, sort_order FROM tender_occupations WHERE tender_id = $2
         ON CONFLICT DO NOTHING`, [next.id, id]);

      const { rows: oldPositions } = await client.query(
        'SELECT * FROM tender_positions WHERE tender_id = $1 ORDER BY sort_order, id', [id]);
      const positionMap = new Map();
      for (const pos of oldPositions) {
        const { rows: [np] } = await client.query(
          `INSERT INTO tender_positions (tender_id, title, category, count, min_education,
             min_experience_years, required_training, occupation_id, notes, sort_order, education_options, task_role)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [next.id, pos.title, pos.category, pos.count, pos.min_education,
           pos.min_experience_years, pos.required_training, pos.occupation_id, pos.notes, pos.sort_order,
           JSON.stringify(pos.education_options || []), pos.task_role || null]);
        positionMap.set(pos.id, np.id);
      }

      if (include_bidders) {
        const { rows: bidders } = await client.query(
          'SELECT * FROM tender_bidders WHERE tender_id = $1 ORDER BY sort_order, id', [id]);
        for (const b of bidders) {
          // A new notice has no result yet, whatever the old one's was.
          const { rows: [nb] } = await client.query(
            `INSERT INTO tender_bidders (tender_id, label, status, remarks, sort_order)
             VALUES ($1,$2,'Preparing',$3,$4) RETURNING id`, [next.id, b.label, b.remarks, b.sort_order]);
          await client.query(
            `INSERT INTO tender_bidder_firms (bidder_id, institute_id, role, sort_order)
             SELECT $1, institute_id, role, sort_order FROM tender_bidder_firms WHERE bidder_id = $2
             ON CONFLICT DO NOTHING`, [nb.id, b.id]);
          if (include_teams) {
            await client.query(
              `INSERT INTO tender_people (tender_id, bidder_id, person_id, occupation_id,
                 proposed_position, detailed_tasks, key_qualifications,
                 tasks_variant_id, quals_variant_id, sort_order, position_id, adequacy, adequacy_variant_id,
                 joining_date, joined_institute_id, firm_experience, joining_clients, joining_events)
               SELECT $1, $2, person_id, occupation_id, proposed_position, detailed_tasks,
                      key_qualifications, tasks_variant_id, quals_variant_id, sort_order,
                      (SELECT new_id FROM (SELECT unnest($5::int[]) AS old_id,
                                                  unnest($6::int[]) AS new_id) m
                        WHERE m.old_id = tender_people.position_id), adequacy, adequacy_variant_id,
                 joining_date, joined_institute_id, firm_experience, joining_clients, joining_events
                 FROM tender_people WHERE tender_id = $3 AND bidder_id = $4
               ON CONFLICT DO NOTHING`,
              [next.id, nb.id, id, b.id, [...positionMap.keys()], [...positionMap.values()]]);
          }
        }
      }

      await client.query('COMMIT');
      return reply.code(201).send(next);
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  });

  fastify.post('/:id/advance', { preHandler: requireWriter }, async (request, reply) => {
    const { id } = request.params;
    const stage = request.body?.stage || 'RFP';
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: [from] } = await client.query('SELECT * FROM tenders WHERE id = $1', [id]);
      if (!from) { await client.query('ROLLBACK'); return reply.code(404).send({ error: 'Not found' }); }

      const { rows: [next] } = await client.query(
        `INSERT INTO tenders (title, client_id, client_name_manual, fy,
           stage, status, authorized_rep, notes, parent_tender_id, created_by,
           project_name, method, office_address, funding_agency, submission_portal,
           client_website, association_allowed, short_name, client_name_lines,
           letter_top_1, letter_top_2, letter_bottom_1, letter_bottom_2)
         VALUES ($1,$2,$3,$4,$5,'Preparing',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         RETURNING *`,
        [request.body?.title?.trim() || from.title, from.client_id, from.client_name_manual,
         request.body?.fy || from.fy, stage,
         from.authorized_rep, from.notes, from.id, request.user.id,
         // What describes the opportunity carries over. What describes the RFP
         // notice — its reference, dates, weights and pass mark — does not:
         // the RFP is scored separately and a copied weight would look correct.
         from.project_name, from.method, from.office_address, from.funding_agency,
         from.submission_portal, from.client_website, from.association_allowed, from.short_name, from.client_name_lines,
         from.letter_top_1, from.letter_top_2, from.letter_bottom_1, from.letter_bottom_2]);

      await client.query(
        `INSERT INTO tender_occupations (tender_id, occupation_id, client_name, sort_order)
         SELECT $1, occupation_id, client_name, sort_order FROM tender_occupations WHERE tender_id = $2
         ON CONFLICT DO NOTHING`, [next.id, id]);
      /*
       * The posts carry over, and so does who was put in them.
       *
       * The RFP asks for the same team the EOI described, so the slots are
       * copied and each new row remembers which old one it came from — without
       * that map every person would arrive at the next stage unassigned.
       */
      const { rows: oldPositions } = await client.query(
        `SELECT * FROM tender_positions WHERE tender_id = $1 ORDER BY sort_order, id`, [id]);
      const positionMap = new Map();
      for (const pos of oldPositions) {
        const { rows: [np] } = await client.query(
          `INSERT INTO tender_positions (tender_id, title, category, count, min_education,
             min_experience_years, required_training, occupation_id, notes, sort_order, education_options, task_role)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [next.id, pos.title, pos.category, pos.count, pos.min_education,
           pos.min_experience_years, pos.required_training, pos.occupation_id,
           pos.notes, pos.sort_order, JSON.stringify(pos.education_options || []), pos.task_role || null]);
        positionMap.set(pos.id, np.id);
      }
      /*
       * Only the bidders that got through.
       *
       * An EOI is a shortlisting round, so carrying every bidder forward would
       * put entities into the proposal stage that were told no. Where nothing
       * has been marked shortlisted yet, everyone carries over rather than
       * nobody — an empty RFP stage is a dead end, and the outcome may simply
       * not have been recorded.
       */
      const { rows: short } = await client.query(
        `SELECT id, label, status, remarks, sort_order FROM tender_bidders
          WHERE tender_id = $1 AND status = 'Shortlisted' ORDER BY sort_order, id`, [id]);
      const { rows: carried } = short.length
        ? { rows: short }
        : await client.query(
            `SELECT id, label, status, remarks, sort_order FROM tender_bidders
              WHERE tender_id = $1 ORDER BY sort_order, id`, [id]);

      for (const b of carried) {
        const { rows: [nb] } = await client.query(
          `INSERT INTO tender_bidders (tender_id, label, status, remarks, sort_order)
           VALUES ($1,$2,'Preparing',$3,$4) RETURNING id`,
          [next.id, b.label, b.remarks, b.sort_order]);
        await client.query(
          `INSERT INTO tender_bidder_firms (bidder_id, institute_id, role, sort_order)
           SELECT $1, institute_id, role, sort_order FROM tender_bidder_firms WHERE bidder_id = $2
           ON CONFLICT DO NOTHING`, [nb.id, b.id]);
        await client.query(
          `INSERT INTO tender_people (tender_id, bidder_id, person_id, occupation_id,
             proposed_position, detailed_tasks, key_qualifications,
             tasks_variant_id, quals_variant_id, sort_order, position_id, adequacy, adequacy_variant_id,
             joining_date, joined_institute_id, firm_experience, joining_clients, joining_events)
           SELECT $1, $2, person_id, occupation_id, proposed_position, detailed_tasks,
                  key_qualifications, tasks_variant_id, quals_variant_id, sort_order,
                  (SELECT new_id FROM (SELECT unnest($5::int[]) AS old_id,
                                              unnest($6::int[]) AS new_id) m
                    WHERE m.old_id = tender_people.position_id), adequacy, adequacy_variant_id,
                 joining_date, joined_institute_id, firm_experience, joining_clients, joining_events
             FROM tender_people WHERE tender_id = $3 AND bidder_id = $4
           ON CONFLICT DO NOTHING`,
          [next.id, nb.id, id, b.id, [...positionMap.keys()], [...positionMap.values()]]);
      }

      await client.query('COMMIT');
      return reply.code(201).send(next);
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  });

  /**
   * Everything the CV pack needs, already resolved.
   *
   * The two prose sections fall back in a fixed order: text typed for this bid,
   * then the firm's chosen wording for that position, then whatever the person's
   * own record says. Resolved here rather than in the browser so the print
   * sheet, the Word export and the on-screen preview cannot disagree about
   * which of the three won.
   */
  fastify.get('/:id/cv', async (request, reply) => {
    const { id } = request.params;
    // A CV pack is one firm's submission: "Name of Consultant" is the firm, and
    // the prose is its own house wording. Which firm has to be asked for.
    const bidderId = request.query.bidder_id;
    if (!bidderId) return reply.code(400).send({ error: 'bidder_id required' });

    const { rows: [bidder] } = await pool.query(
      `SELECT b.*, ${BIDDER_FIRMS_SQL} AS firms FROM tender_bidders b
        WHERE b.id = $1 AND b.tender_id = $2`, [bidderId, id]);
    if (!bidder) return reply.code(404).send({ error: 'That bidder is not on this tender' });
    const shaped = shapeBidder(bidder);

    const { rows: [row] } = await pool.query('SELECT * FROM tenders WHERE id = $1', [id]);
    /*
     * "Name of Consultant" on the CV is the bidding entity.
     *
     * For a solo bid that is the firm. For a joint venture it is the JV as a
     * whole — naming only the lead would misdescribe who is being proposed to.
     * The authorised representative stays the lead firm's contact, since a JV
     * signs through its lead.
     */
    const lead = shaped.firms.find(f => f.role === 'Lead') || shaped.firms[0] || {};
    const { rows: [leadInst] } = lead.institute_id
      ? await pool.query('SELECT id, contact_person, cv_activities_set, cv_show_events FROM institutes WHERE id = $1', [lead.institute_id])
      : { rows: [{}] };
    // The format this stage of the notice asks for; every bidder and every JV
    // partner uses it. Firms differ only in their wording.
    const format = CV_FORMATS.includes(row.cv_format) ? row.cv_format : defaultCvFormat(row.stage);
    // What the client calls each trade on this notice, by the standard name. Documents
    // show the client's word; matching a person to a trade still uses the standard one.
    const { rows: calledRows } = await pool.query(
      `SELECT lower(btrim(o.name)) AS std, btrim(x.client_name) AS called
         FROM tender_occupations x JOIN occupations o ON o.id = x.occupation_id
        WHERE x.tender_id = $1 AND btrim(COALESCE(x.client_name, '')) <> ''`, [id]);
    const aliases = Object.fromEntries(calledRows.map(r => [r.std, r.called]));
    const { rows: tradeRows } = await pool.query(
      `SELECT COALESCE(NULLIF(btrim(x.client_name), ''), o.name) AS name
         FROM tender_occupations x JOIN occupations o ON o.id = x.occupation_id
        WHERE x.tender_id = $1 ORDER BY x.sort_order, o.name`, [id]);
    const aliasOf = (n) => aliases[String(n || '').trim().toLowerCase()] || n;
    // A trade is held under its standard name on assignments, but a person's record may carry the name this notice
    // calls it ("Tailoring" for "Tailor"). Match on the standard name either way, or a trainer's events count as none.
    const stdOfCalled = Object.fromEntries(calledRows.map(r => [String(r.called).trim().toLowerCase(), r.std]));
    const stdTrade = (n) => { const k = String(n || '').trim().toLowerCase(); return stdOfCalled[k] || k; };
    const tender = {
      ...row,
      occupation_aliases: aliases,
      trades: tradeRows.map(r => r.name),
      // A CV names the firm in full — "World Link Technical Training Institute Pvt. Ltd. + …
      // (JV)" — not by the acronym the app uses on screen. That label stays available.
      institute_name: fullFirmName(shaped.firms) || shaped.display_name,
      bidder_label: shaped.display_name,
      institute_contact: leadInst?.contact_person || null,
      bidder: shaped,
      cv_format: format,
      lead_institute_id: leadInst?.id || null,
    };

    const { rows: proposed } = await pool.query(`
      SELECT tp.*, o.name AS occupation_name, pos.task_role, pos.category AS post_category FROM tender_people tp
        LEFT JOIN occupations o ON o.id = tp.occupation_id
        LEFT JOIN tender_positions pos ON pos.id = tp.position_id
        LEFT JOIN tender_occupations xo ON xo.tender_id = tp.tender_id AND xo.occupation_id = tp.occupation_id
       WHERE tp.tender_id = $1 AND tp.bidder_id = $2
       -- Key experts first, then the trainers trade by trade in the notice's order.
       ORDER BY (pos.category = 'Trainer'), COALESCE(xo.sort_order, 2147483647), tp.sort_order, tp.id`, [id, bidderId]);
    if (!proposed.length) return { tender, format, cvs: [] };

    const ids = proposed.map(p => p.person_id);
    const [people, quals, exp, langs, variants] = await Promise.all([
      pool.query('SELECT * FROM hr_people WHERE id = ANY($1::int[])', [ids]),
      pool.query(`SELECT q.*, o.name AS occupation_name FROM hr_qualifications q
                    LEFT JOIN occupations o ON o.id = q.occupation_id
                   WHERE q.person_id = ANY($1::int[]) ORDER BY q.sort_order, q.id`, [ids]),
      pool.query(`SELECT e.*, o.name AS occupation_name FROM hr_experience e
                    LEFT JOIN occupations o ON o.id = e.occupation_id
                   WHERE e.person_id = ANY($1::int[]) ORDER BY e.sort_order, e.id`, [ids]),
      pool.query(`SELECT * FROM hr_languages WHERE person_id = ANY($1::int[])
                   ORDER BY sort_order, id`, [ids]),
      pool.query('SELECT * FROM cv_text_variants WHERE is_active'),
    ]);
    const byId = new Map(people.rows.map(p => [p.id, p]));
    // Firms named in joining dates and other-firm experience, by id.
    const firmIds = [...new Set(proposed.flatMap(tp => [tp.joined_institute_id || leadInst?.id,
      ...(tp.firm_experience || []).map(f => f.institute_id)]).filter(Boolean))];
    const { rows: firmRowsDb } = firmIds.length
      ? await pool.query(`SELECT id, name, acronym, reg_no, pan, address, phone, mobile, email, contact_person,
                                 contact_designation, exp_letter_template, letter_font, letterhead, sign, stamp, letter_top_margin,
                                 letter_lr_padding, letter_bottom_padding, letter_stamp_scale, letter_sign_scale
                            FROM institutes WHERE id = ANY($1::int[])`, [firmIds]) : { rows: [] };
    const firmById = new Map(firmRowsDb.map(f => [f.id, f]));
    /*
     * Each of those firms' assignments: when it ran, its client, its trades.
     * A trainer or staff member works one event per assignment, so the events
     * a CV and letter claim with a firm are its assignments during their time.
     */
    const { rows: firmAssignments } = firmIds.length ? await pool.query(`
      SELECT a.id, a.institute_id, a.assignment_name, a.start_date, a.end_date, a.fiscal_year, a.start_fy, a.end_fy, a.is_ongoing,
             COALESCE(NULLIF(btrim(c.short_name), ''), c.full_name, a.client_name_manual) AS client,
             COALESCE((SELECT array_agg(DISTINCT lower(btrim(o.name))) FROM assignment_occupations ao
                         JOIN occupations o ON o.id = ao.ctevt_occupation_id WHERE ao.assignment_id = a.id), '{}') AS trades
        FROM assignments a LEFT JOIN clients c ON c.id = a.client_id
       WHERE a.institute_id = ANY($1::int[])`, [firmIds]) : { rows: [] };
    const firmName = new Map(firmRowsDb.map(f => [f.id, f.name]));
    const nowMonth = (new Date().getFullYear() + 56) * 12 + new Date().getMonth() + 8;
    const variantById = new Map(variants.rows.map(v => [v.id, v]));
    const forPerson = (rows, pid) => rows.filter(r => r.person_id === pid);

    const cvs = proposed.map(tp => {
      const person = byId.get(tp.person_id);
      if (!person) return null;
      const vars = {
        firm: tender.institute_name || '', client: String(tender.client_name_lines || '').split('\n').join(', ') || tender.client_name_manual || '',
        position: tp.proposed_position || person.designation || '',
        staffName: person.full_name,
        // The post's trade, else what their NSTB certificate or profession says.
        occupation: aliasOf(tp.occupation_name
          || forPerson(quals.rows, tp.person_id).find(q => q.stream === 'Vocational' && q.occupation_name)?.occupation_name)
          || person.profession || '',
        profession: person.profession || '', tender: tender.title,
      };
      /*
       * Text typed for this bid, then the wording picked for the person, then
       * the lead firm's own wording for this post (in a JV every partner's CV
       * speaks in the lead's words), then the person's default.
       */
      // The post's chosen wording role wins over its title, which notices word every way.
      const firmDefault = (field) => pickFirmVariant(variants.rows, field, leadInst?.id, tp.task_role || vars.position, person.person_type, 0, leadInst?.cv_activities_set);
      /*
       * Employment, newest first: their time with the bidding firm (from the
       * joining date set for this bid), time with other firms of ours the bid
       * claims, and the jobs on their pool record.
       */
      const role = tp.task_role || vars.position;
      const withFirm = tp.joining_date ? [{
        organisation: firmName.get(tp.joined_institute_id || leadInst?.id) || tender.institute_name,
        institute_id: tp.joined_institute_id || leadInst?.id, biddingFirm: true,
        position: vars.position, role, from_date: tp.joining_date, is_current: true, employment_type: 'Full time',
        clients: tp.joining_clients, events_count: tp.joining_events,
      }] : [];
      const otherFirms = (tp.firm_experience || []).map(f => ({
        organisation: f.institute_id ? (firmName.get(f.institute_id) || '') : f.org_name,
        institute_id: f.institute_id || null,
        // A company typed by hand: its letter is generated from what was typed.
        manualFirm: f.institute_id ? null : { name: f.org_name, address: f.org_address,
          contact_person: f.org_signatory, contact_designation: f.org_designation },
        position: f.position || vars.position,
        role: f.position || role, from_date: f.from_date, to_date: f.to_date, is_current: !f.to_date,
        clients: f.clients, events_count: f.events_count,
      }));
      // Their trades, for counting a trainer's assignments: certificates and jobs.
      const trades = new Set([
        ...forPerson(quals.rows, tp.person_id).filter(q => q.stream === 'Vocational' && q.occupation_name)
          .map(q => stdTrade(q.occupation_name)),
        ...(tp.occupation_name ? [stdTrade(tp.occupation_name)] : []),
      ]);
      const trainerLike = person.person_type !== 'Support Staff';
      const tradeNames = new Set([
        ...forPerson(quals.rows, tp.person_id).filter(q => q.stream === 'Vocational' && q.occupation_name).map(q => aliasOf(q.occupation_name.trim())),
        ...(tp.occupation_name ? [aliasOf(tp.occupation_name.trim())] : []),
      ]);
      const countFromAssignments = (e) => {
        if (!e.institute_id) return e;
        const from = monthIndex(e.from_date);
        const to = e.is_current ? nowMonth : monthIndex(e.to_date);
        if (from == null || to == null) return e;
        const ran = firmAssignments.filter(a => a.institute_id === e.institute_id
          && overlaps(assignmentSpan(a, nowMonth), [from, to])
          && (!trainerLike || !trades.size || !a.trades.length || a.trades.some(t => [...trades].some(m => m === t || m.includes(t) || t.includes(m)))));
        const typed = parseInt(e.events_count, 10);
        const events = Math.min(Number.isInteger(typed) ? typed : ran.length, ran.length, Math.floor((to - from) / 3));
        const clients = String(e.clients || '').trim()
          || [...new Set(ran.map(a => a.client).filter(Boolean))].join(', ');
        // The programmes the firm ran during their time, newest first, for the experience letter.
        const programmes = [...ran].sort((x, y) => (assignmentSpan(y, nowMonth)[0] ?? 0) - (assignmentSpan(x, nowMonth)[0] ?? 0))
          .map(a => ({ name: String(a.assignment_name || '').trim(), client: a.client || '', fy: a.fiscal_year || a.start_fy || '' }))
          .filter(a => a.name);
        return { ...e, events_count: events > 0 ? events : null, clients, programmes };
      };
      const startOf = (e) => monthIndex(e.from_date) ?? -1;
      const allJobs = [...withFirm, ...otherFirms].map(countFromAssignments).concat(forPerson(exp.rows, tp.person_id))
        .sort((a, b) => (b.is_current ? 1 : 0) - (a.is_current ? 1 : 0) || startOf(b) - startOf(a));
      const experience = allJobs.map((e, i) => {
        // What they did there: always the bidding firm's chosen wording for that
        // job's position (never typed per person), opened by the count the
        // experience letter states.
        const v = pickFirmVariant(variants.rows, 'activities', leadInst?.id, e.role || e.position, person.person_type, i, leadInst?.cv_activities_set);
        const did = (v ? applyVars(v.body, { ...vars, position: e.position || vars.position,
          occupation: aliasOf(e.occupation_name) || vars.occupation }).replace(/\{occupation\}/g, 'the trade') : '');
        // The firm decides whether its CVs state the number of events.
        const events = leadInst?.cv_show_events === false ? '' : eventsLine(e, person.person_type === 'Support Staff' ? 'Supported' : 'Conducted');
        return { ...e, summary: [events, did].filter(Boolean).join('\n') };
      });
      const events = experience.reduce((n, e) => n + (parseInt(e.events_count, 10) || 0), 0);
      const clients = [...new Set(experience.flatMap(e => String(e.clients || '').split(','))
        .map(c => c.trim()).filter(Boolean))].join(', ');
      // Years actually spent in the jobs listed, not since the first one began.
      const months = experience.reduce((n, e) => {
        const from = monthIndex(e.from_date);
        const to = e.is_current ? nowMonth : monthIndex(e.to_date);
        return from != null && to != null && to > from ? n + (to - from) : n;
      }, 0);
      const years = Math.floor(months / 12);
      // A firm that leaves the number of events off its CVs leaves it off here too.
      Object.assign(vars, { events: leadInst?.cv_show_events === false ? '' : (events || ''), clients, years: years > 0 ? years : '' });
      const resolve = (own, variantId, fallback, field) => {
        if ((own || '').trim()) return own;
        const v = (variantId ? variantById.get(variantId) : null) || firmDefault(field);
        if (v) return dropUnfilled(applyVars(v.body, vars)).replace(/\{occupation\}/g, 'the trade');
        return fallback || '';
      };
      // "Years with TP": from the joining date this bid states, else the pool record.
      const joined = monthIndex(tp.joining_date);
      const yearsWithFirm = joined != null && nowMonth >= joined
        ? `${Math.floor((nowMonth - joined) / 12)} years (since ${tp.joining_date})` : person.years_with_entity;
      return {
        tender_person_id: tp.id,
        // No number of their own: the employing firm's, so a CV never goes out with the contact blank.
        person: { ...person, years_with_entity: yearsWithFirm,
          phone: String(person.phone || '').trim() || employerPhone(firmById.get(tp.joined_institute_id || leadInst?.id)) },
        proposed_position: vars.position,
        post_category: tp.post_category || null, task_role: tp.task_role || null,
        occupation_name: aliasOf(tp.occupation_name) || '',
        detailed_tasks: resolve(tp.detailed_tasks, tp.tasks_variant_id, '', 'detailed_tasks'),
        key_qualifications: resolve(tp.key_qualifications, tp.quals_variant_id, person.key_qualifications, 'key_qualifications'),
        // The assignments themselves (post, employer, dates), then the firm's
        // wording of what they show, unless text was typed for this bid.
        // Whether this firm's CVs state event counts; the Adequacy paragraph follows it.
        show_events: leadInst?.cv_show_events !== false,
        adequacy_typed: !!(tp.adequacy || '').trim(),
        // The firm's own prior-work wording, apart from the jobs: it leads the reference column.
        adequacy_wording: (tp.adequacy || '').trim() ? '' : resolve('', tp.adequacy_variant_id, '', 'adequacy'),
        adequacy: (tp.adequacy || '').trim() ? tp.adequacy
          : [priorWorkOf(experience, leadInst?.cv_show_events !== false), resolve('', tp.adequacy_variant_id, '', 'adequacy')].filter(Boolean).join('\n'),
        education: forPerson(quals.rows, tp.person_id).filter(q => q.kind === 'Academic'),
        trainings: forPerson(quals.rows, tp.person_id).filter(q => q.kind !== 'Academic'),
        experience,
        /*
         * Experience letters, stating exactly what the CV's employment row does
         * — same post, dates, events and clients: the bidding firm's, and one
         * for each company typed by hand. A firm already in our list has issued
         * its own letter on paper, so none is generated for it.
         */
        letters: experience.filter(e => (e.biddingFirm && firmById.has(e.institute_id)) || e.manualFirm).map(e => ({
          firm: e.manualFirm || firmById.get(e.institute_id), position: e.position, occupation: vars.occupation,
          from_date: e.from_date, to_date: e.to_date, is_current: !!e.is_current,
          events_count: e.events_count ?? null, clients: e.clients || '',
          duties: String(e.summary || '').split('\n').filter(l => l.trim() && !/training events?/.test(l)).slice(0, 6),
          // What they trained in and the firm's programmes during their time.
          trades: [...tradeNames].filter(Boolean),
          programmes: e.programmes || [],
        })),
        languages: forPerson(langs.rows, tp.person_id),
      };
    }).filter(Boolean);

    return { tender: { ...tender, font: firmById.get(leadInst?.id)?.letter_font || null }, format, cvs };
  });
}

module.exports = plugin;
module.exports.applyVars = applyVars;
module.exports.pickFirmVariant = pickFirmVariant;
module.exports.dropUnfilled = dropUnfilled;
module.exports.assignmentSpan = assignmentSpan;
module.exports.priorWorkOf = priorWorkOf;
module.exports.employerPhone = employerPhone;
module.exports.fullFirmName = fullFirmName;
