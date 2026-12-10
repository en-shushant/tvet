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

const SCOPES = ['institutes:read', 'nstb:write'];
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
}
module.exports = plugin;
