// routes/files.js — the one store for a firm's documents: certificates, letters, tax and audit papers, NSTB letters
const { pool } = require('../db/pool');
const filex = require('../lib/filex');
const fileTypes = require('../lib/fileTypes');
const { syncFiles, report } = require('../lib/filesSync');
const { authenticate, requireWriter, requireAdmin } = require('../middleware/auth');
const { assignmentScope, instituteScope } = require('../middleware/visibility');
const { canOpenInstitute } = require('./experienceLetters');

const MIME = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', zip: 'application/zip',
};
const MAX_BYTES = 14 * 1024 * 1024;
const cleanYears = (v) => [...new Set((Array.isArray(v) ? v : []).map(String).filter(y => /^\d{4}\/\d{2}$/.test(y)))].sort();
const cleanDate = (v) => (/^\d{4}[-/]\d{2}[-/]\d{2}$/.test(String(v || '').trim()) ? String(v).trim() : null);
const r2Base = () => String(process.env.R2_PUBLIC_URL || '').replace(/\/+$/, '');

/** The bytes of a stored file, wherever it lives. */
async function readBytes(f) {
  if (f.storage === 'filex') return filex.download(f.storage_path);
  if (f.storage === 'data') return Buffer.from(f.storage_path.slice(f.storage_path.indexOf(',') + 1), 'base64');
  if (f.storage === 'r2' && r2Base() && f.storage_path.startsWith(r2Base() + '/')) {
    const res = await fetch(f.storage_path, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`R2 ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  throw new Error('This file cannot be read from here');
}

const linksFor = (user) => `COALESCE((
    SELECT json_agg(x ORDER BY x->>'fy', x->>'name') FROM (
      SELECT json_build_object('target','assignment','id',a.id,'name',a.assignment_name,'fy',a.fiscal_year) AS x
        FROM file_links fl JOIN assignments a ON a.id = fl.target_id
       WHERE fl.file_id = f.id AND fl.target = 'assignment'${assignmentScope(user, 'a')}
      UNION ALL
      SELECT json_build_object('target','nstb','id',n.id,'name',n.occupation,'fy',n.fiscal_year)
        FROM file_links fl JOIN nstb_records n ON n.id = fl.target_id WHERE fl.file_id = f.id AND fl.target = 'nstb') s), '[]')`;


async function plugin(fastify) {
  fastify.addHook('preHandler', authenticate);

  fastify.get('/types', async () => ({ types: fileTypes.TYPES.map(({ id, label, group, links, expires }) => ({ id, label, group, links: links || null, expires: !!expires })) }));

  /** Old against new totals per firm. Admin only. */
  fastify.get('/migration-report', { preHandler: requireAdmin }, async () => { await syncFiles(pool); return report(pool); });

  /** Moves certificate pages from R2 (or inline data) to Filex, a few at a time. The old columns are left as they are. */
  fastify.post('/move-certificates', { preHandler: requireAdmin }, async (request, reply) => {
    if (!filex.enabled()) return reply.code(503).send({ error: 'File storage is not set up on this server yet.' });
    await syncFiles(pool);
    const { rows } = await pool.query(
      `SELECT f.*, i.name AS institute_name FROM files f JOIN institutes i ON i.id = f.institute_id
        WHERE f.legacy_source = 'cert' AND f.storage <> 'filex' ORDER BY f.id LIMIT 15`);
    let moved = 0; const failed = [];
    for (const f of rows) {
      try {
        const bytes = await readBytes(f);
        const path = filex.pathForExperience(f.institute_id, f.institute_name, f.file_name, 'certificates');
        await filex.upload(path, bytes);
        await pool.query('UPDATE files SET storage = $1, storage_path = $2, file_size = $3 WHERE id = $4', ['filex', path, bytes.length, f.id]);
        moved++;
      } catch (e) { request.log.error(e); failed.push({ id: f.id, name: f.file_name, error: String(e.message).slice(0, 120) }); }
    }
    const { rows: [left] } = await pool.query(`SELECT COUNT(*)::int AS n FROM files WHERE legacy_source = 'cert' AND storage <> 'filex'`);
    return { moved, failed, remaining: left.n };
  });

  async function fileFor(request, reply) {
    const { rows: [f] } = await pool.query('SELECT * FROM files WHERE id = $1', [request.params.id]);
    if (!f || !f.institute_id || !(await canOpenInstitute(request.user, f.institute_id))) { reply.code(404).send({ error: 'Not found' }); return null; }
    return f;
  }

  fastify.get('/', async (request, reply) => {
    const instituteId = Number(request.query.institute_id);
    if (!Number.isInteger(instituteId)) return reply.code(400).send({ error: 'institute_id is required' });
    if (!(await canOpenInstitute(request.user, instituteId))) return reply.code(404).send({ error: 'Not found' });
    try { await syncFiles(pool, instituteId); } catch (e) { request.log.error(e); }
    const params = [instituteId]; let where = '';
    if (request.query.type) { params.push(String(request.query.type)); where = ` AND f.type = $${params.length}`; }
    const { rows } = await pool.query(
      `SELECT f.id, f.institute_id, f.type, f.file_name, f.content_type, f.file_size, f.storage, f.fiscal_years, f.issue_date, f.expiry_date, f.note, f.created_at,
              (SELECT u.name FROM users u WHERE u.id = f.created_by) AS created_by_name, ${linksFor(request.user)} AS links
         FROM files f WHERE f.institute_id = $1${where} ORDER BY f.type, f.created_at DESC, f.id DESC`, params);
    return { enabled: filex.enabled(), files: rows };
  });

  /** Files that have an end date, across the firms this user may open (or one firm). The screens work out Expiring and Expired from the date. */
  fastify.get('/attention', async (request) => {
    const params = []; let q = `SELECT f.id, f.institute_id, i.name AS institute_name, i.acronym, f.type, f.file_name, f.expiry_date
        FROM files f JOIN institutes i ON i.id = f.institute_id
       WHERE COALESCE(f.expiry_date, '') <> ''${instituteScope(request.user)}`;
    const user = request.user;
    if (user.role === 'editor') { params.push(user.id); q += ` AND i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length})`; }
    if (user.role === 'shortlist') { params.push(user.id); q += ` AND (i.created_by=$${params.length} OR i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length}))`; }
    if (request.query.institute_id) { params.push(Number(request.query.institute_id) || 0); q += ` AND i.id = $${params.length}`; }
    const { rows } = await pool.query(q + ' ORDER BY f.expiry_date, f.id LIMIT 2000', params);
    return { files: rows };
  });

  fastify.get('/:id/content', async (request, reply) => {
    const f = await fileFor(request, reply); if (!f) return;
    let bytes;
    try { bytes = await readBytes(f); } catch (e) { request.log.error(e); return reply.code(502).send({ error: 'That file could not be read right now.' }); }
    const inlineOk = /^(application\/pdf|image\/)/.test(f.content_type || '');
    return reply.header('Content-Type', f.content_type || 'application/octet-stream')
      .header('Content-Disposition', `${request.query.download || !inlineOk ? 'attachment' : 'inline'}; filename="${f.file_name.replace(/["\r\n]/g, '')}"`)
      .header('X-Content-Type-Options', 'nosniff').send(bytes);
  });

  async function setLinks(db, user, f, links) {
    const type = fileTypes.byId[f.type];
    if (type?.links === 'years') return;
    await db.query(`DELETE FROM file_links WHERE file_id = $1 AND target = $2`, [f.id, type?.links === 'nstb' ? 'nstb' : 'assignment']);
    const ids = [...new Set((Array.isArray(links) ? links : []).map(Number).filter(Number.isInteger))];
    if (!ids.length || !type?.links) return;
    const { rows } = type.links === 'nstb'
      ? await db.query('SELECT id FROM nstb_records WHERE institute_id = $1 AND id = ANY($2::int[])', [f.institute_id, ids])
      : await db.query(`SELECT a.id FROM assignments a WHERE a.institute_id = $1 AND a.id = ANY($2::int[])${assignmentScope(user, 'a')}`, [f.institute_id, ids]);
    for (const r of rows) await db.query('INSERT INTO file_links (file_id, target, target_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [f.id, type.links === 'nstb' ? 'nstb' : 'assignment', r.id]);
  }

  fastify.post('/', { preHandler: requireWriter }, async (request, reply) => {
    if (!filex.enabled()) return reply.code(503).send({ error: 'File storage is not set up on this server yet.' });
    const b = request.body || {};
    const instituteId = Number(b.institute_id);
    if (!Number.isInteger(instituteId) || !(await canOpenInstitute(request.user, instituteId))) return reply.code(404).send({ error: 'Not found' });
    const type = fileTypes.byId[b.type];
    if (!type) return reply.code(400).send({ error: 'Choose what kind of document this is.' });
    const name = String(b.file_name || '').trim().replace(/[\\/]/g, '_').slice(0, 200);
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!name || !MIME[ext]) return reply.code(400).send({ error: 'Use a PDF, Word file, an image or a ZIP.' });
    const b64 = String(b.file_data || '');
    if (!b64 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) return reply.code(400).send({ error: 'file_data must be the file, base64 encoded' });
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length > MAX_BYTES) return reply.code(413).send({ error: 'That file is larger than 14 MB.' });
    const { rows: [inst] } = await pool.query('SELECT id, name FROM institutes WHERE id = $1', [instituteId]);
    const path = filex.pathForExperience(inst.id, inst.name, name, type.id);
    try { await filex.upload(path, bytes); }
    catch (e) { request.log.error(e); return reply.code(502).send({ error: 'The file server did not take that file. Try again in a moment.' }); }
    const { rows: [f] } = await pool.query(
      `INSERT INTO files (institute_id, type, file_name, content_type, file_size, storage, storage_path, fiscal_years, issue_date, expiry_date, note, created_by)
       VALUES ($1,$2,$3,$4,$5,'filex',$6,$7,$8,$9,$10,$11) RETURNING *`,
      [inst.id, type.id, name, MIME[ext], bytes.length, path, cleanYears(b.fiscal_years), cleanDate(b.issue_date), cleanDate(b.expiry_date),
        String(b.note || '').slice(0, 500) || null, request.user.id]);
    await setLinks(pool, request.user, f, b.links);
    return reply.code(201).send({ id: f.id });
  });

  fastify.put('/:id', { preHandler: requireWriter }, async (request, reply) => {
    const f = await fileFor(request, reply); if (!f) return;
    const b = request.body || {};
    const sets = []; const params = [];
    const put = (col, v) => { params.push(v); sets.push(`${col} = $${params.length}`); };
    if (typeof b.file_name === 'string' && b.file_name.trim()) {
      const typed = b.file_name.trim().replace(/[\\/]/g, '_').slice(0, 200);
      const ext = /\.[A-Za-z0-9]{1,5}$/.exec(f.file_name)?.[0] || '';
      put('file_name', ext && !typed.toLowerCase().endsWith(ext.toLowerCase()) ? typed + ext : typed);
    }
    if (b.type !== undefined) { if (!fileTypes.byId[b.type]) return reply.code(400).send({ error: 'Unknown document type.' }); put('type', b.type); }
    if (b.fiscal_years !== undefined) put('fiscal_years', cleanYears(b.fiscal_years));
    if (b.issue_date !== undefined) put('issue_date', cleanDate(b.issue_date));
    if (b.expiry_date !== undefined) put('expiry_date', cleanDate(b.expiry_date));
    if (b.note !== undefined) put('note', String(b.note || '').slice(0, 500) || null);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (sets.length) { params.push(f.id); await client.query(`UPDATE files SET ${sets.join(', ')} WHERE id = $${params.length}`, params); }
      if (Array.isArray(b.links)) await setLinks(client, request.user, { ...f, type: b.type || f.type }, b.links);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    return { updated: true };
  });

  fastify.delete('/:id', { preHandler: requireWriter }, async (request, reply) => {
    const f = await fileFor(request, reply); if (!f) return;
    if (f.legacy_source === 'cert' && f.storage !== 'filex') return reply.code(409).send({ error: 'Certificates are changed under Documents until they have moved to the new store.' });
    if (f.storage === 'filex') {
      try { await filex.remove(f.storage_path); }
      catch (e) { request.log.error(e); if (e.status !== 404) return reply.code(502).send({ error: 'The file server did not remove that file. Try again in a moment.' }); }
    }
    if (f.legacy_source === 'letter') await pool.query('DELETE FROM experience_letters WHERE id = $1', [f.legacy_id]);
    await pool.query('DELETE FROM files WHERE id = $1', [f.id]);
    return { deleted: true };
  });
}

module.exports = plugin;
module.exports.readBytes = readBytes;
module.exports.linksFor = linksFor;
