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

/**
 * The documents that come with a notice: the notice itself, bidding documents, addenda, BOQ and the signed
 * receipt. They are kept on the file server and given back through this app, so who can open the tender is
 * who can open its files. Nothing here links to the file server.
 */
export default function TenderFiles({ tender, token, canWrite }) {
  const [state, setState] = useState({ loading: true, enabled: true, files: [] });
  const [category, setCategory] = useState('Notice');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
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

  const fetchBlob = async (f, download) => {
    const res = await fetch(`/api/tenders/${tender.id}/files/${f.id}${download ? '?download=1' : ''}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error('Could not get that file.');
    return res.blob();
  };
  const view = async (f) => {
    // Open the tab inside the click so it is not blocked, then point it at the file.
    const w = window.open('', '_blank');
    try {
      const url = URL.createObjectURL(await fetchBlob(f, false));
      if (w) w.location.href = url; else setErr('Allow pop-ups to view the file, or use Download.');
    } catch (e) { w?.close(); setErr(e.message); }
  };
  const save = async (f) => {
    try { const { saveAs } = await import('file-saver'); saveAs(await fetchBlob(f, true), f.file_name); }
    catch (e) { setErr(e.message); }
  };
  const remove = async (f) => {
    const ok = await confirmDialog({ title: 'Remove this file?', message: `${f.file_name} is removed from this tender and from the file server.`, confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    try { await api('DELETE', `/tenders/${tender.id}/files/${f.id}`, null, token); await load(); toast('Removed.'); }
    catch (e) { setErr(e.message); }
  };

  return (
    <section className="tw-panel jx" aria-label="Tender documents" style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 className="tw-panel-title" style={{ margin: 0, flex: 1 }}>Bidding documents <span className="tw-hint" style={{ fontWeight: 400 }}>{state.files.length || ''}</span></h2>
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
      <p className="tw-panel-lede" style={{ marginTop: 6 }}>Review these together with every addendum. Kept on your file server; opened here.</p>
      {err && <div role="alert" style={{ color: 'var(--error)', fontSize: 13, marginBottom: 8 }}>{err}</div>}
      {!state.enabled ? (
        <div className="tw-hint">File storage is not connected on this server yet. Ask whoever runs it to set the file server address and key.</div>
      ) : state.loading ? <div className="tw-hint">Loading…</div> : state.files.length === 0 ? (
        <div className="tw-hint" style={{ padding: '8px 0 16px' }}>No documents yet.{canWrite ? ' Add the notice and its bidding documents with “Add a file”.' : ''}</div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {state.files.map(f => (
            <li key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: '1px solid var(--border)' }}>
              <span className="material-icons-round" aria-hidden="true" style={{ color: 'var(--primary)' }}>description</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 500, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.file_name}</div>
                <div className="tw-hint" style={{ margin: 0 }}>{[f.category, sizeText(f.file_size), f.created_by_name].filter(Boolean).join(' · ')}</div>
              </div>
              <Btn className="btn btn-ghost btn-sm" onClick={() => view(f)}><span className="material-icons-round">visibility</span>View</Btn>
              <Btn className="btn btn-ghost btn-sm" onClick={() => save(f)}><span className="material-icons-round">download</span>Download</Btn>
              {canWrite && <Btn className="btn btn-ghost btn-sm" aria-label={`Remove ${f.file_name}`} onClick={() => remove(f)}><span className="material-icons-round">delete_outline</span></Btn>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
