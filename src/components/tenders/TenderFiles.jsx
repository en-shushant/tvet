import { useState, useEffect, useRef, useCallback } from 'react';
import { Btn } from '../../md.jsx';
import { api } from '../../utils/api.js';
import { toast, confirmDialog } from '../ui/Feedback.jsx';
import Select from '../ui/Select.jsx';

const CATEGORIES = ['Notice', 'Bidding document', 'Addendum', 'BOQ', 'Receipt', 'Other'];
const MAX_BYTES = 14 * 1024 * 1024;

const sizeText = (n) => !n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
/** The name typed for the file, with the file's own extension kept when the typed one has none. */
export const nameFor = (typed, original) => {
  const t = String(typed || '').trim().replace(/[\\/]+/g, '-');
  if (!t) return original;
  const ext = /\.[A-Za-z0-9]{1,5}$/.exec(original)?.[0] || '';
  return ext && !t.toLowerCase().endsWith(ext.toLowerCase()) ? t + ext : t;
};
const readBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(new Error('Could not read that file.'));
  r.readAsDataURL(file);
});

const extOf = (n) => (/\.([A-Za-z0-9]{1,5})$/.exec(n || '')?.[1] || '').toLowerCase();
const KIND = (n) => {
  const e = extOf(n);
  if (e === 'pdf') return { icon: 'picture_as_pdf', color: '#d93025', label: 'PDF', view: 'pdf' };
  if (['png', 'jpg', 'jpeg'].includes(e)) return { icon: 'image', color: '#1b7f5c', label: e.toUpperCase(), view: 'image' };
  if (['doc', 'docx'].includes(e)) return { icon: 'description', color: '#1a5fb4', label: 'Word', view: null };
  if (['xls', 'xlsx'].includes(e)) return { icon: 'table_chart', color: '#188038', label: 'Excel', view: null };
  if (e === 'zip') return { icon: 'folder_zip', color: '#b06000', label: 'ZIP', view: null };
  return { icon: 'article', color: 'var(--text3)', label: e.toUpperCase() || 'File', view: null };
};
const dateText = (d) => { try { return new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

/** Signed-in fetch of one file's bytes, as a blob. */
const fetchBlob = async (tenderId, f, token, download) => {
  const res = await fetch(`/api/tenders/${tenderId}/files/${f.id}${download ? '?download=1' : ''}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error('Could not get that file.');
  return res.blob();
};

/** A picture file's own thumbnail, fetched when it scrolls into view; other types show their icon. */
function Preview({ tenderId, f, token, height }) {
  const kind = KIND(f.file_name);
  const [src, setSrc] = useState('');
  const box = useRef(null);
  useEffect(() => {
    if (kind.view !== 'image') return undefined;
    let url = '', dead = false;
    const go = () => fetchBlob(tenderId, f, token, false).then(b => { if (!dead) { url = URL.createObjectURL(b); setSrc(url); } }).catch(() => {});
    const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); go(); } });
    if (io && box.current) io.observe(box.current); else go();
    return () => { dead = true; io?.disconnect(); if (url) URL.revokeObjectURL(url); };
  }, [tenderId, f.id, token, kind.view]);
  return (
    <div ref={box} style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 4, background: 'var(--bg)', borderBottom: '1px solid var(--border)', overflow: 'hidden' }}>
      {src ? <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : <><span className="material-icons-round" aria-hidden="true" style={{ fontSize: 44, color: kind.color }}>{kind.icon}</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text3)' }}>{kind.label}</span></>}
    </div>
  );
}

/** Full-size view of one file with previous/next through the files on screen. */
function Viewer({ tenderId, files, start, token, onClose, onDownload }) {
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
    fetchBlob(tenderId, f, token, false).then(b => { if (!dead) { made = URL.createObjectURL(b); setUrl(made); } }).catch(e => !dead && setErr(e.message));
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
  }, [tenderId, f.id, token, kind.view]);
  const nav = { background: 'rgba(255,255,255,.14)', color: '#fff', border: 'none', borderRadius: '50%', width: 44, height: 44, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
  return (
    <div role="dialog" aria-modal="true" aria-label={f.file_name} onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(10,14,20,.88)', zIndex: 1000, display: 'flex', flexDirection: 'column' }}>
      <div onClick={e => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 20px', color: '#fff' }}>
        <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 700, fontSize: 15 }}>{f.file_name}
          <span style={{ fontWeight: 400, opacity: .7, marginLeft: 10, fontSize: 13 }}>{[f.category, sizeText(f.file_size), `${i + 1} of ${files.length}`].filter(Boolean).join(' · ')}</span></div>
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

/**
 * The documents that come with a notice: the notice itself, bidding documents, addenda, BOQ and the signed
 * receipt. They are kept on the file server and given back through this app, so who can open the tender is
 * who can open its files. Nothing here links to the file server.
 *
 * Laid out like a drive: grid or list, filter by kind, search, drag a file in, view full size, download one
 * or all as a zip.
 */
export default function TenderFiles({ tender, token, canWrite }) {
  const [state, setState] = useState({ loading: true, enabled: true, files: [] });
  const [category, setCategory] = useState('Notice');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [layout, setLayout] = useState('grid');
  const [filter, setFilter] = useState('All');
  const [query, setQuery] = useState('');
  const [viewing, setViewing] = useState(null);   // index into the files on screen
  const [over, setOver] = useState(false);
  const [zipping, setZipping] = useState(false);
  const pick = useRef(null);

  const load = useCallback(async () => {
    try { const r = await api('GET', `/tenders/${tender.id}/files`, null, token); setState({ loading: false, enabled: r.enabled, files: r.files || [] }); }
    catch { setState(s => ({ ...s, loading: false })); }
  }, [tender.id, token]);
  useEffect(() => { load(); }, [load]);

  const upload = async (file) => {
    if (!file) return;
    if (file.size > MAX_BYTES) { setErr('That file is larger than 14 MB.'); return; }
    setBusy(true); setErr('');
    try {
      await api('POST', `/tenders/${tender.id}/files`, { category, file_name: nameFor(name, file.name), file_data: await readBase64(file) }, token);
      await load(); setName(''); toast('File added.');
    } catch (e) { setErr(e.message || 'Could not add that file.'); }
    finally { setBusy(false); if (pick.current) pick.current.value = ''; }
  };

  const save = async (f) => {
    try { const { saveAs } = await import('file-saver'); saveAs(await fetchBlob(tender.id, f, token, true), f.file_name); }
    catch (e) { setErr(e.message); }
  };
  const saveAll = async (list) => {
    setZipping(true); setErr('');
    try {
      const [{ default: JSZip }, { saveAs }] = await Promise.all([import('jszip'), import('file-saver')]);
      const zip = new JSZip(); const used = new Set();
      for (const f of list) {
        let n = f.file_name; for (let k = 2; used.has(n); k++) n = n.replace(/(\.[^.]*)?$/, ` (${k})$1`);
        used.add(n); zip.file(`${f.category || 'Other'}/${n}`, await fetchBlob(tender.id, f, token, true));
      }
      saveAs(await zip.generateAsync({ type: 'blob' }), `${tender.package_no || tender.reference_no || `Tender ${tender.id}`} - documents.zip`.replace(/[\\/:*?"<>|]/g, '-'));
    } catch (e) { setErr(e.message || 'Could not prepare the zip.'); }
    finally { setZipping(false); }
  };
  const remove = async (f) => {
    const ok = await confirmDialog({ title: 'Remove this file?', message: `${f.file_name} is removed from this tender and from the file server.`, confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    try { await api('DELETE', `/tenders/${tender.id}/files/${f.id}`, null, token); await load(); toast('Removed.'); }
    catch (e) { setErr(e.message); }
  };

  const all = state.files;
  const kinds = CATEGORIES.filter(c => all.some(f => f.category === c));
  const q = query.trim().toLowerCase();
  const shown = all.filter(f => (filter === 'All' || f.category === filter) && (!q || f.file_name.toLowerCase().includes(q)));
  const total = all.reduce((n, f) => n + (f.file_size || 0), 0);
  const chip = (id, label, n) => (
    <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
      style={{ padding: '5px 12px', borderRadius: 100, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: '1px solid ' + (filter === id ? 'var(--primary)' : 'var(--border)'),
        background: filter === id ? 'var(--primary-light)' : 'transparent', color: filter === id ? 'var(--primary-dark)' : 'var(--text2)' }}>{label} {n}</button>
  );
  const iconBtn = (title, icon, onClick, extra) => (
    <button type="button" title={title} aria-label={title} onClick={onClick}
      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text2)', display: 'inline-flex', padding: 4, borderRadius: 6, ...extra }}>
      <span className="material-icons-round" style={{ fontSize: 18 }}>{icon}</span></button>
  );
  const drop = canWrite && state.enabled ? {
    onDragOver: (e) => { e.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files?.[0]); },
  } : {};

  return (
    <section className="tw-panel jx" aria-label="Tender documents" style={{ marginTop: 16, outline: over ? '2px dashed var(--primary)' : 'none', outlineOffset: -6 }} {...drop}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 className="tw-panel-title" style={{ margin: 0, flex: 1 }}>Bidding documents <span className="tw-hint" style={{ fontWeight: 400 }}>{all.length ? `${all.length} · ${sizeText(total)}` : ''}</span></h2>
        {canWrite && state.enabled && (
          <>
            <Select className="form-input" style={{ width: 'auto', minWidth: 160 }} aria-label="Kind of document" value={category} onChange={e => setCategory(e.target.value)}>
              {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </Select>
            <input className="form-input" style={{ width: 200 }} aria-label="Name for the file (optional)" placeholder="Name for the file (optional)"
              value={name} maxLength={100} onChange={e => setName(e.target.value)} />
            <input ref={pick} type="file" hidden accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.zip,.txt" onChange={e => upload(e.target.files?.[0])} />
            <Btn className="btn btn-secondary btn-sm" disabled={busy} onClick={() => pick.current?.click()}>
              <span className="material-icons-round">upload_file</span>{busy ? 'Uploading…' : 'Add a file'}
            </Btn>
          </>
        )}
      </div>
      <p className="tw-panel-lede" style={{ marginTop: 6 }}>Review these together with every addendum. Kept on your file server; opened here.{canWrite && state.enabled ? ' Drop a file anywhere on this panel to add it.' : ''}</p>
      {err && <div role="alert" style={{ color: 'var(--error)', fontSize: 13, marginBottom: 8 }}>{err}</div>}
      {!state.enabled ? (
        <div className="tw-hint">File storage is not connected on this server yet. Ask whoever runs it to set the file server address and key.</div>
      ) : state.loading ? <div className="tw-hint">Loading…</div> : all.length === 0 ? (
        <div style={{ margin: '4px 0 20px', padding: '28px 16px', textAlign: 'center', border: '1.5px dashed var(--border)', borderRadius: 12, color: 'var(--text3)' }}>
          <span className="material-icons-round" aria-hidden="true" style={{ fontSize: 36, opacity: .6 }}>folder_open</span>
          <div style={{ fontWeight: 600, color: 'var(--text2)', marginTop: 4 }}>No documents yet</div>
          <div style={{ fontSize: 12.5 }}>{canWrite ? 'Add the notice and its bidding documents with “Add a file”, or drop them here.' : 'Nothing has been added to this tender.'}</div>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', margin: '4px 0 14px' }}>
            {chip('All', 'All', all.length)}
            {kinds.map(c => chip(c, c, all.filter(f => f.category === c).length))}
            <span style={{ flex: 1 }} />
            <input className="form-input" style={{ width: 170 }} aria-label="Search documents" placeholder="Search by name" value={query} onChange={e => setQuery(e.target.value)} />
            <div role="group" aria-label="Layout" style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
              {[['grid', 'grid_view', 'Grid'], ['list', 'view_list', 'List']].map(([id, ic, lb]) => (
                <button key={id} type="button" title={lb} aria-label={lb} aria-pressed={layout === id} onClick={() => setLayout(id)}
                  style={{ border: 'none', padding: '4px 8px', cursor: 'pointer', display: 'inline-flex', background: layout === id ? 'var(--primary-light)' : 'transparent', color: layout === id ? 'var(--primary-dark)' : 'var(--text2)' }}>
                  <span className="material-icons-round" style={{ fontSize: 18 }}>{ic}</span></button>))}
            </div>
            <Btn className="btn btn-ghost btn-sm" disabled={zipping || !shown.length} onClick={() => saveAll(shown)}>
              <span className="material-icons-round">folder_zip</span>{zipping ? 'Preparing…' : filter === 'All' && !q ? 'Download all' : `Download ${shown.length}`}</Btn>
          </div>
          {!shown.length ? <div className="tw-hint" style={{ padding: '4px 0 20px' }}>No document matches.</div>
            : layout === 'grid' ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 14, paddingBottom: 24 }}>
                {shown.map((f, i) => (
                  <div key={f.id} style={{ border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden', background: 'var(--surface)', display: 'flex', flexDirection: 'column' }}>
                    <button type="button" aria-label={`View ${f.file_name}`} onClick={() => setViewing(i)} style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer', display: 'block' }}>
                      <Preview tenderId={tender.id} f={f} token={token} height={120} />
                    </button>
                    <div style={{ padding: '10px 12px 6px', minWidth: 0 }}>
                      <div title={f.file_name} style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.file_name}</div>
                      <div className="tw-hint" style={{ margin: '2px 0 0' }}>{[f.category, sizeText(f.file_size)].filter(Boolean).join(' · ')}</div>
                      <div className="tw-hint" style={{ margin: 0 }}>{[dateText(f.created_at), f.created_by_name].filter(Boolean).join(' · ')}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 2, padding: '0 8px 8px' }}>
                      {iconBtn('View', 'visibility', () => setViewing(i))}
                      {iconBtn('Download', 'download', () => save(f))}
                      {canWrite && iconBtn(`Remove ${f.file_name}`, 'delete_outline', () => remove(f), { marginLeft: 'auto' })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {shown.map((f, i) => {
                  const k = KIND(f.file_name);
                  return (
                    <li key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                      <span className="material-icons-round" aria-hidden="true" style={{ color: k.color }}>{k.icon}</span>
                      <button type="button" onClick={() => setViewing(i)} style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                        <div style={{ fontWeight: 500, fontSize: 13.5, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.file_name}</div>
                        <div className="tw-hint" style={{ margin: 0 }}>{[f.category, sizeText(f.file_size), dateText(f.created_at), f.created_by_name].filter(Boolean).join(' · ')}</div>
                      </button>
                      {iconBtn('View', 'visibility', () => setViewing(i))}
                      {iconBtn('Download', 'download', () => save(f))}
                      {canWrite && iconBtn(`Remove ${f.file_name}`, 'delete_outline', () => remove(f))}
                    </li>
                  );
                })}
              </ul>
            )}
        </>
      )}
      {viewing != null && shown[viewing] && <Viewer tenderId={tender.id} files={shown} start={viewing} token={token} onClose={() => setViewing(null)} onDownload={save} />}
    </section>
  );
}
