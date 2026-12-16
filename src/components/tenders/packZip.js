import JSZip from 'jszip';

/** One zip from named files ({ name, blob|text }). Names are kept as given, de-duplicated if repeated. A file with `folders: true` keeps its / as folder levels. */
export async function buildPackZip(files) {
  const zip = new JSZip();
  const used = new Set();
  for (const f of files) {
    const safe = (t) => String(t).replace(/[\\/:*?"<>|]/g, '_');
    let name = f.folders ? String(f.name).split('/').map(safe).join('/') : safe(f.name);
    while (used.has(name)) name = name.replace(/(\.[^.]*)?$/, (m) => ` (2)${m || ''}`);
    used.add(name);
    zip.file(name, f.blob || f.text || '');
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
