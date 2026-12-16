import { useState, useEffect, useRef } from 'react';

/** Shared bits for showing files kept on the file server: kind, size, date, a thumbnail and a full-size viewer. */
export const sizeText = (n) => !n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
export const dateText = (d) => { try { return new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };
const extOf = (n) => (/\.([A-Za-z0-9]{1,5})$/.exec(n || '')?.[1] || '').toLowerCase();
export const KIND = (n) => {
  const e = extOf(n);
  if (e === 'pdf') return { icon: 'picture_as_pdf', color: '#d93025', label: 'PDF', view: 'pdf' };
  if (['png', 'jpg', 'jpeg'].includes(e)) return { icon: 'image', color: '#1b7f5c', label: e.toUpperCase(), view: 'image' };
  if (['doc', 'docx'].includes(e)) return { icon: 'description', color: '#1a5fb4', label: 'Word', view: null };
  if (['xls', 'xlsx'].includes(e)) return { icon: 'table_chart', color: '#188038', label: 'Excel', view: null };
  if (e === 'zip') return { icon: 'folder_zip', color: '#b06000', label: 'ZIP', view: null };
  return { icon: 'article', color: 'var(--text3)', label: e.toUpperCase() || 'File', view: null };
};

/** A signed-in fetch of one file's bytes; `urlFor(file, download)` says where it is. */
export const fetchFileBlob = async (urlFor, file, token, download) => {
  const res = await fetch(urlFor(file, download), { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error('Could not get that file.');
  return res.blob();
};

/** A picture file's thumbnail, fetched as it scrolls into view; other types show their icon. */
export function FilePreview({ urlFor, file, token, height }) {
  const kind = KIND(file.file_name);
  const [src, setSrc] = useState('');
  const box = useRef(null);
  useEffect(() => {
    if (kind.view !== 'image') return undefined;
    let url = '', dead = false;
    const go = () => fetchFileBlob(urlFor, file, token, false).then(b => { if (!dead) { url = URL.createObjectURL(b); setSrc(url); } }).catch(() => {});
    const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); go(); } });
    if (io && box.current) io.observe(box.current); else go();
    return () => { dead = true; io?.disconnect(); if (url) URL.revokeObjectURL(url); };
  }, [file.id, token, kind.view]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={box} style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 4, background: 'var(--bg)', borderBottom: '1px solid var(--border)', overflow: 'hidden' }}>
      {src ? <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : <><span className="material-icons-round" aria-hidden="true" style={{ fontSize: 44, color: kind.color }}>{kind.icon}</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text3)' }}>{kind.label}</span></>}
    </div>
  );
}

/** Full-size view of one file with previous/next through `files`. `subtitle(file)` adds a line after the name. */
export function FileViewer({ urlFor, files, start, token, onClose, onDownload, subtitle }) {
  const [i, setI] = useState(start);
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  const f = files[i];
  const kind = KIND(f.file_name);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); else if (e.key === 'ArrowRight') setI(x => Math.min(files.length - 1, x + 1)); else if (e.key === 'ArrowLeft') setI(x => Math.max(0, x - 1)); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [files.length, onClose]);
  useEffect(() => {
    setUrl(''); setErr('');
    if (!kind.view) return undefined;
    let made = '', dead = false;
    fetchFileBlob(urlFor, f, token, false).then(b => { if (!dead) { made = URL.createObjectURL(b); setUrl(made); } }).catch(e => !dead && setErr(e.message));
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
  }, [f.id, token, kind.view]);   // eslint-disable-line react-hooks/exhaustive-deps
  const nav = { background: 'rgba(255,255,255,.14)', color: '#fff', border: 'none', borderRadius: '50%', width: 44, height: 44, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
  return (
    <div role="dialog" aria-modal="true" aria-label={f.file_name} onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(10,14,20,.88)', zIndex: 1000, display: 'flex', flexDirection: 'column' }}>
      <div onClick={e => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 20px', color: '#fff' }}>
        <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 700, fontSize: 15 }}>{f.file_name}
          <span style={{ fontWeight: 400, opacity: .7, marginLeft: 10, fontSize: 13 }}>{[subtitle?.(f), sizeText(f.file_size), `${i + 1} of ${files.length}`].filter(Boolean).join(' · ')}</span></div>
        <button type="button" onClick={() => onDownload(f)} style={{ background: 'rgba(255,255,255,.16)', color: '#fff', border: 'none', borderRadius: 8, padding: '7px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span className="material-icons-round" style={{ fontSize: 18 }}>download</span>Download</button>
        <button type="button" aria-label="Close" onClick={onClose} style={{ ...nav, width: 36, height: 36 }}><span className="material-icons-round" style={{ fontSize: 20 }}>close</span></button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', gap: 16, padding: '0 16px 16px' }}>
        <button type="button" aria-label="Previous file" disabled={i === 0} onClick={e => { e.stopPropagation(); setI(i - 1); }} style={{ ...nav, opacity: i === 0 ? .3 : 1 }}><span className="material-icons-round">chevron_left</span></button>
        <div onClick={e => e.stopPropagation()} style={{ flex: 1, height: '100%', minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {!kind.view ? (
            <div style={{ color: '#fff', textAlign: 'center' }}>
              <span className="material-icons-round" style={{ fontSize: 64, color: kind.color }}>{kind.icon}</span>
              <div style={{ marginTop: 8 }}>{kind.label} files can’t be previewed here. Download it to open it.</div>
            </div>
          ) : err ? <div style={{ color: '#fff' }}>{err}</div>
            : !url ? <div style={{ color: '#fff', opacity: .7 }}>Loading…</div>
            : kind.view === 'pdf' ? <iframe title={f.file_name} src={url} style={{ width: '100%', height: '100%', border: 0, background: '#fff', borderRadius: 8 }} />
            : <img src={url} alt={f.file_name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', background: '#fff', borderRadius: 6 }} />}
        </div>
        <button type="button" aria-label="Next file" disabled={i === files.length - 1} onClick={e => { e.stopPropagation(); setI(i + 1); }} style={{ ...nav, opacity: i === files.length - 1 ? .3 : 1 }}><span className="material-icons-round">chevron_right</span></button>
      </div>
    </div>
  );
}
