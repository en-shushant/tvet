'use strict';
/**
 * A small client for the Filex file server's token API (the /api/ai/* routes).
 *
 * Settings come from the environment, never from the browser:
 *   FILEX_URL      the server's address, e.g. https://files.example.com
 *   FILEX_TOKEN    an API token (fxt_...) allowed to read, write and delete under the folder below
 *   FILEX_FOLDER   where tender files live, as <storage>://<folder>, e.g. docs://tvettrack
 *
 * Files are written by path and read back by path through this server, so people never
 * get a Filex link: access to a tender's files is the same as access to the tender.
 */
const base = () => String(process.env.FILEX_URL || '').replace(/\/+$/, '');
const folder = () => String(process.env.FILEX_FOLDER || '').replace(/\/+$/, '');

const enabled = () => !!(base() && process.env.FILEX_TOKEN && folder());

async function call(method, path, { query, json } = {}) {
  const url = new URL(base() + path);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.FILEX_TOKEN}`,
      ...(json ? { 'Content-Type': 'application/json' } : {}),
    },
    body: json ? JSON.stringify(json) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json()).error || ''; } catch { /* not JSON */ }
    const err = new Error(`Filex ${method} ${path} failed (${res.status})${detail ? `: ${detail}` : ''}`);
    err.status = res.status;
    throw err;
  }
  return res;
}

/** The storage path for a file of one tender. Names are made safe and unique here, not trusted from the client. */
function pathFor(tenderId, fileName) {
  const safe = String(fileName || 'file').replace(/[^\w.\- ()]+/g, '_').slice(0, 120);
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `${folder()}/tenders/${Number(tenderId)}/${stamp}-${safe}`;
}

/** The storage path for an experience letter of one firm: <folder>/experience/<firm>/<unique name>. */
function pathForExperience(instituteId, instituteName, fileName, kind = 'experience') {
  const firm = String(instituteName || '').replace(/[^\w.\- ()]+/g, '_').trim().slice(0, 60) || `firm-${Number(instituteId)}`;
  const safe = String(fileName || 'letter').replace(/[^\w.\- ()]+/g, '_').slice(0, 120);
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `${folder()}/${['nstb', 'tax', 'audit'].includes(kind) ? kind : 'experience'}/${firm} (${Number(instituteId)})/${stamp}-${safe}`;
}

async function upload(path, buffer) {
  const dir = path.slice(0, path.lastIndexOf('/'));
  // mkdir may need each level; create the parents first, ignoring "already exists".
  const root = folder();
  const rel = dir.startsWith(root) ? dir.slice(root.length).split('/').filter(Boolean) : [];
  let cur = root;
  for (const part of rel.slice(0, -1)) { cur += `/${part}`; try { await call('POST', '/api/ai/mkdir', { json: { path: cur } }); } catch { /* exists */ } }
  try { await call('POST', '/api/ai/mkdir', { json: { path: dir } }); } catch (e) { if (e.status !== 409) { /* the folder may already exist; the upload below says if it is a real problem */ } }
  await call('POST', '/api/ai/upload', { json: { path, content_base64: buffer.toString('base64') } });
}

async function download(path) {
  const res = await call('GET', '/api/ai/download', { query: { path } });
  return Buffer.from(await res.arrayBuffer());
}

async function remove(path) {
  await call('POST', '/api/ai/delete', { json: { path } });
}

module.exports = { enabled, pathFor, pathForExperience, upload, download, remove };
