// routes/experienceLetters.js — experience and NSTB letters kept on Filex, each linkable to many assignments or NSTB rows
const { pool } = require('../db/pool');
const filex = require('../lib/filex');
const { authenticate, requireWriter } = require('../middleware/auth');
const { assignmentScope, instituteScope } = require('../middleware/visibility');

const TYPES = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', zip: 'application/zip',
};
const MAX_BYTES = 14 * 1024 * 1024;   // the request limit is 20 MB, and base64 adds a third

/** Whether this user may open the firm, by the same rules as the institutes list. */
async function canOpenInstitute(user, id) {
  const params = [id];
  let q = `SELECT i.id FROM institutes i WHERE i.id = $1${instituteScope(user)}`;
  if (user.role === 'editor') { params.push(user.id); q += ` AND i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length})`; }
  if (user.role === 'shortlist') { params.push(user.id); q += ` AND (i.created_by=$${params.length} OR i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length}))`; }
  const { rows } = await pool.query(q, params);
  return rows.length > 0;
}

const kindOf = (v) => (['nstb', 'tax', 'audit'].includes(v) ? v : 'experience');
/** NSTB letters, tax clearance and audit documents are linked to fiscal years, kept on the letter itself. */
const byYear = (kind) => kind === 'tax' || kind === 'audit' || kind === 'nstb';
const cleanYears = (ids) => [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(y => /^\d{4}\/\d{2}$/.test(y)))].sort();

/** The ids this user may link a letter of `kind` to: this firm's assignments (that they can see) or NSTB rows. */
async function linkable(user, kind, instituteId, ids) {
  if (byYear(kind)) return cleanYears(ids);
  const want = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger))];
  if (!want.length) return [];
  const { rows } = kind === 'nstb'
    ? await pool.query('SELECT id FROM nstb_records WHERE institute_id = $1 AND id = ANY($2::int[])', [instituteId, want])
    : await pool.query(`SELECT a.id FROM assignments a WHERE a.institute_id = $1 AND a.id = ANY($2::int[])${assignmentScope(user, 'a')}`, [instituteId, want]);
  return rows.map(r => r.id);
}
const addLink = (db, kind, letterId, id) => byYear(kind) ? null : kind === 'nstb'
  ? db.query('INSERT INTO nstb_letters (letter_id, nstb_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [letterId, id])
  : db.query('INSERT INTO assignment_letters (letter_id, assignment_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [letterId, id]);

async function plugin(fastify) {
  fastify.addHook('preHandler', authenticate);

  async function letterFor(request, reply) {
    const { rows: [l] } = await pool.query('SELECT * FROM experience_letters WHERE id = $1', [request.params.id]);
    if (!l || !(await canOpenInstitute(request.user, l.institute_id))) { reply.code(404).send({ error: 'Not found' }); return null; }
    return l;
  }

  fastify.get('/', async (request, reply) => {
    const instituteId = Number(request.query.institute_id);
    if (!Number.isInteger(instituteId)) return reply.code(400).send({ error: 'institute_id is required' });
    if (!(await canOpenInstitute(request.user, instituteId))) return reply.code(404).send({ error: 'Not found' });
    const kind = kindOf(request.query.kind);
    const linked = byYear(kind)
      ? `COALESCE((SELECT json_agg(json_build_object('id', y, 'name', 'FY ' || y, 'fy', y) ORDER BY y) FROM unnest(l.fiscal_years) AS y), '[]')`
      : kind === 'nstb'
      ? `COALESCE((SELECT json_agg(json_build_object('id', n.id, 'name', n.occupation, 'fy', n.fiscal_year) ORDER BY n.fiscal_year, n.id)
                     FROM nstb_letters nl JOIN nstb_records n ON n.id = nl.nstb_id WHERE nl.letter_id = l.id), '[]')`
      : `COALESCE((SELECT json_agg(json_build_object('id', a.id, 'name', a.assignment_name, 'fy', a.fiscal_year) ORDER BY a.fiscal_year, a.id)
                     FROM assignment_letters al JOIN assignments a ON a.id = al.assignment_id
                    WHERE al.letter_id = l.id${assignmentScope(request.user, 'a')}), '[]')`;
    const { rows } = await pool.query(
      `SELECT l.id, l.institute_id, l.kind, l.file_name, l.content_type, l.file_size, l.created_at,
              (SELECT u.name FROM users u WHERE u.id = l.created_by) AS created_by_name,
              ${linked} AS assignments
         FROM experience_letters l WHERE l.institute_id = $1 AND l.kind = $2 ORDER BY l.created_at DESC, l.id DESC`, [instituteId, kind]);
    return { enabled: filex.enabled(), letters: rows };
  });

  fastify.post('/', { preHandler: requireWriter }, async (request, reply) => {
    if (!filex.enabled()) return reply.code(503).send({ error: 'File storage is not set up on this server yet.' });
    const { institute_id, file_name, file_data, assignment_ids } = request.body || {};
    const kind = kindOf((request.body || {}).kind);
    const instituteId = Number(institute_id);
    if (!Number.isInteger(instituteId) || !(await canOpenInstitute(request.user, instituteId))) return reply.code(404).send({ error: 'Not found' });
    const name = String(file_name || '').trim().replace(/[\\/]/g, '_').slice(0, 200);
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!name || !TYPES[ext]) return reply.code(400).send({ error: 'Use a PDF, Word file, an image or a ZIP.' });
    const b64 = String(file_data || '');
    if (!b64 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) return reply.code(400).send({ error: 'file_data must be the file, base64 encoded' });
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length > MAX_BYTES) return reply.code(413).send({ error: 'That file is larger than 14 MB.' });
    const { rows: [inst] } = await pool.query('SELECT id, name FROM institutes WHERE id = $1', [instituteId]);
    const storagePath = filex.pathForExperience(inst.id, inst.name, name, kind);
    try { await filex.upload(storagePath, bytes); }
    catch (e) { request.log.error(e); return reply.code(502).send({ error: 'The file server did not take that file. Try again in a moment.' }); }
    const { rows: [l] } = await pool.query(
      `INSERT INTO experience_letters (institute_id, kind, file_name, content_type, file_size, storage_path, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, institute_id, kind, file_name, content_type, file_size, created_at`,
      [inst.id, kind, name, TYPES[ext], bytes.length, storagePath, request.user.id]);
    const ids = await linkable(request.user, kind, inst.id, assignment_ids);
    if (byYear(kind)) await pool.query('UPDATE experience_letters SET fiscal_years = $1 WHERE id = $2', [ids, l.id]);
    else for (const id of ids) await addLink(pool, kind, l.id, id);
    return reply.code(201).send({ ...l, linked: ids.length });
  });

  /** Rename a letter and/or replace the set of assignments it covers. Links to assignments this user cannot see are left as they are. */
  fastify.put('/:id', { preHandler: requireWriter }, async (request, reply) => {
    const l = await letterFor(request, reply); if (!l) return;
    const { file_name, assignment_ids } = request.body || {};
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (typeof file_name === 'string' && file_name.trim()) {
        const typed = file_name.trim().replace(/[\\/]/g, '_').slice(0, 200);
        const ext = /\.[A-Za-z0-9]{1,5}$/.exec(l.file_name)?.[0] || '';
        const next = ext && !typed.toLowerCase().endsWith(ext.toLowerCase()) ? typed + ext : typed;
        await client.query('UPDATE experience_letters SET file_name = $1 WHERE id = $2', [next, l.id]);
      }
      if (Array.isArray(assignment_ids)) {
        const keep = await linkable(request.user, l.kind, l.institute_id, assignment_ids);
        if (byYear(l.kind)) await client.query('UPDATE experience_letters SET fiscal_years = $1 WHERE id = $2', [keep, l.id]);
        else if (l.kind === 'nstb') await client.query('DELETE FROM nstb_letters WHERE letter_id = $1', [l.id]);
        else await client.query(
          `DELETE FROM assignment_letters WHERE letter_id = $1 AND assignment_id IN
             (SELECT a.id FROM assignments a WHERE a.institute_id = $2${assignmentScope(request.user, 'a')})`, [l.id, l.institute_id]);
        if (!byYear(l.kind)) for (const id of keep) await addLink(client, l.kind, l.id, id);
      }
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    return { updated: true };
  });

  fastify.get('/:id/file', async (request, reply) => {
    const l = await letterFor(request, reply); if (!l) return;
    let bytes;
    try { bytes = await filex.download(l.storage_path); }
    catch (e) { request.log.error(e); return reply.code(502).send({ error: 'The file server could not give that file back.' }); }
    const inlineOk = /^(application\/pdf|image\/)/.test(l.content_type || '');
    const how = request.query.download || !inlineOk ? 'attachment' : 'inline';
    return reply.header('Content-Type', l.content_type || 'application/octet-stream')
      .header('Content-Disposition', `${how}; filename="${l.file_name.replace(/["\r\n]/g, '')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(bytes);
  });

  fastify.delete('/:id', { preHandler: requireWriter }, async (request, reply) => {
    const l = await letterFor(request, reply); if (!l) return;
    try { await filex.remove(l.storage_path); }
    catch (e) { request.log.error(e); if (e.status !== 404) return reply.code(502).send({ error: 'The file server did not remove that file. Try again in a moment.' }); }
    await pool.query('DELETE FROM experience_letters WHERE id = $1', [l.id]);
    return { deleted: true };
  });
}

module.exports = plugin;
module.exports.canOpenInstitute = canOpenInstitute;
