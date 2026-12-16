'use strict';
/**
 * Copies what the older tables hold into the `files` store (phase 1 of docs/system-plan.md).
 * It only copies: the old tables and columns are left as they are, so the previous release still works.
 * Safe to repeat: each copied row remembers where it came from (legacy_source, legacy_id), and rows whose
 * source has been removed are removed here too.
 */
const fileTypes = require('./fileTypes');

const extOf = (s) => (/\.([A-Za-z0-9]{2,5})(?:[?#]|$)/.exec(String(s || '').split('/').pop() || '') || [])[1]?.toLowerCase() || '';
const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const EXT = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

const pagesOf = (v) => {
  if (!v) return [];
  try { const p = JSON.parse(v); return Array.isArray(p) ? p.filter(Boolean) : [v]; } catch { return [v]; }
};

/** What a stored certificate page is: where it lives, its type and a readable name. */
function describePage(url, label, n, total) {
  const data = /^data:([^;,]+)/.exec(url);
  const mime = data ? data[1] : MIME[extOf(url)] || 'application/octet-stream';
  const ext = data ? EXT[mime] || 'bin' : extOf(url) || 'bin';
  const size = data ? Math.floor((url.length - url.indexOf(',') - 1) * 0.75) : null;
  return { storage: data ? 'data' : 'r2', mime, size, name: `${label}${total > 1 ? ` (page ${n})` : ''}.${ext}` };
}

async function syncLetters(db, instituteId) {
  const only = instituteId ? ' AND l.institute_id = $1' : '';
  const params = instituteId ? [instituteId] : [];
  await db.query(
    `INSERT INTO files (institute_id, type, file_name, content_type, file_size, storage, storage_path, fiscal_years, created_by, created_at, legacy_source, legacy_id)
     SELECT l.institute_id, CASE l.kind WHEN 'tax' THEN 'tax_clearance' ELSE l.kind END, l.file_name, l.content_type, l.file_size,
            'filex', l.storage_path, l.fiscal_years, l.created_by, l.created_at, 'letter', l.id::text
       FROM experience_letters l
      WHERE NOT EXISTS (SELECT 1 FROM files f WHERE f.legacy_source = 'letter' AND f.legacy_id = l.id::text)${only}`, params);
  await db.query(
    `UPDATE files f SET file_name = l.file_name, fiscal_years = l.fiscal_years
       FROM experience_letters l
      WHERE f.legacy_source = 'letter' AND f.legacy_id = l.id::text
        AND (f.file_name IS DISTINCT FROM l.file_name OR f.fiscal_years IS DISTINCT FROM l.fiscal_years)${only}`, params);
  await db.query(
    `DELETE FROM files f WHERE f.legacy_source = 'letter' AND NOT EXISTS (SELECT 1 FROM experience_letters l WHERE l.id::text = f.legacy_id)${instituteId ? ' AND f.institute_id = $1' : ''}`, params);
  // Links: rebuild the ones that came from the old link tables.
  const scope = instituteId ? ' AND f.institute_id = $1' : '';
  await db.query(
    `DELETE FROM file_links fl USING files f WHERE fl.file_id = f.id AND f.legacy_source = 'letter'${scope}`, params);
  await db.query(
    `INSERT INTO file_links (file_id, target, target_id)
     SELECT f.id, 'assignment', al.assignment_id FROM assignment_letters al
       JOIN files f ON f.legacy_source = 'letter' AND f.legacy_id = al.letter_id::text${scope} ON CONFLICT DO NOTHING`, params);
  await db.query(
    `INSERT INTO file_links (file_id, target, target_id)
     SELECT f.id, 'nstb', nl.nstb_id FROM nstb_letters nl
       JOIN files f ON f.legacy_source = 'letter' AND f.legacy_id = nl.letter_id::text${scope} ON CONFLICT DO NOTHING`, params);
}

async function syncCertificates(db, instituteId) {
  const cols = fileTypes.COLUMNS;
  const { rows } = await db.query(
    `SELECT id, ${cols.join(', ')} FROM institutes WHERE (${cols.map(c => `COALESCE(${c}, '') <> ''`).join(' OR ')})${instituteId ? ' AND id = $1' : ''}`,
    instituteId ? [instituteId] : []);
  const wanted = new Set();
  for (const inst of rows) {
    for (const col of cols) {
      const type = fileTypes.byColumn[col];
      const pages = pagesOf(inst[col]);
      for (let i = 0; i < pages.length; i++) {
        const url = pages[i];
        const key = `${inst.id}:${col}:${url.length > 300 ? `${url.length}:${url.slice(-80)}` : url}`;
        wanted.add(key);
        const d = describePage(url, type.label, i + 1, pages.length);
        await db.query(
          `INSERT INTO files (institute_id, type, file_name, content_type, file_size, storage, storage_path, legacy_source, legacy_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'cert',$8) ON CONFLICT DO NOTHING`,
          [inst.id, type.id, d.name, d.mime, d.size, d.storage, url, key]);
      }
    }
  }
  // Pages removed from the old columns are removed here, unless they were already moved to Filex.
  const { rows: have } = await db.query(
    `SELECT id, legacy_id, institute_id FROM files WHERE legacy_source = 'cert' AND storage <> 'filex'${instituteId ? ' AND institute_id = $1' : ''}`,
    instituteId ? [instituteId] : []);
  const stale = have.filter(r => !wanted.has(r.legacy_id)).map(r => r.id);
  if (stale.length) await db.query('DELETE FROM files WHERE id = ANY($1::int[])', [stale]);
}

async function syncTenderFiles(db) {
  await db.query(
    `INSERT INTO files (tender_id, type, file_name, content_type, file_size, storage, storage_path, created_by, created_at, legacy_source, legacy_id)
     SELECT t.tender_id, 'tender_' || trim(both '_' from regexp_replace(lower(COALESCE(t.category, 'other')), '[^a-z]+', '_', 'g')),
            t.file_name, t.content_type, t.file_size, 'filex', t.storage_path, t.created_by, t.created_at, 'tender', t.id::text
       FROM tender_files t WHERE NOT EXISTS (SELECT 1 FROM files f WHERE f.legacy_source = 'tender' AND f.legacy_id = t.id::text)`);
  await db.query(`DELETE FROM files f WHERE f.legacy_source = 'tender' AND NOT EXISTS (SELECT 1 FROM tender_files t WHERE t.id::text = f.legacy_id)`);
}

/** Copy everything (or one firm's letters and certificates). Tender files are copied only in a full run. */
async function syncFiles(db, instituteId) {
  await syncLetters(db, instituteId);
  await syncCertificates(db, instituteId);
  if (!instituteId) await syncTenderFiles(db);
}

/** Old against new totals, per firm and for tenders. */
async function report(db) {
  const { rows: firms } = await db.query(
    `SELECT i.id, i.name,
       (SELECT COUNT(*) FROM experience_letters l WHERE l.institute_id = i.id)::int AS letters_old,
       (SELECT COUNT(*) FROM files f WHERE f.institute_id = i.id AND f.legacy_source = 'letter')::int AS letters_new,
       (SELECT COUNT(*) FROM files f WHERE f.institute_id = i.id AND f.legacy_source = 'cert')::int AS certs_new,
       (SELECT COUNT(*) FROM files f WHERE f.institute_id = i.id AND f.legacy_source = 'cert' AND f.storage = 'filex')::int AS certs_on_filex,
       ${fileTypes.COLUMNS.map(c => `i.${c}`).join(', ')}
       FROM institutes i ORDER BY i.name`);
  const out = firms.map(f => {
    const old = fileTypes.COLUMNS.reduce((n, c) => n + pagesOf(f[c]).length, 0);
    return { id: f.id, name: f.name, letters_old: f.letters_old, letters_new: f.letters_new,
      cert_pages_old: old, cert_pages_new: f.certs_new, cert_pages_on_filex: f.certs_on_filex,
      matches: f.letters_old === f.letters_new && old === f.certs_new };
  }).filter(f => f.letters_old || f.letters_new || f.cert_pages_old || f.cert_pages_new);
  const { rows: [t] } = await db.query(
    `SELECT (SELECT COUNT(*) FROM tender_files)::int AS old, (SELECT COUNT(*) FROM files WHERE legacy_source = 'tender')::int AS new`);
  return { firms: out, tender_files: { old: t.old, new: t.new, matches: t.old === t.new }, all_match: out.every(f => f.matches) && t.old === t.new };
}

module.exports = { syncFiles, report, pagesOf, describePage };
