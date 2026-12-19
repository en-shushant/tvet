import { useState, useEffect, useMemo } from 'react';
import { api } from '../../utils/api.js';
import { yearsText } from '../institute/ExperienceLetters.jsx';
import { sizeText } from '../ui/FileViewer.jsx';
import { Dialog, Button } from '../ui/kit.jsx';
import { inBidYears } from './checklistStatus.js';

/** Which part of the files a requirement most likely wants, read from its words. */
export const suggestFor = (label = '') => {
  const t = label.toLowerCase();
  if (/experience|assignment|form 3|past work|similar/.test(t)) return 'experience';
  if (/nstb|skill test/.test(t)) return 'Skill test';
  if (/tax|audit|financ|turnover|balance/.test(t)) return 'Tax';
  return 'Registration';
};
const MAX_BYTES = 14 * 1024 * 1024;
const readBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(new Error('Could not read that file.'));
  r.readAsDataURL(file);
});
const GROUPS = ['Registration', 'Tax', 'CTEVT', 'Experience', 'Skill test', 'Other'];

function Section({ id, title, hint, open, onToggle, children }) {
  return (
    <div style={{ borderTop: '1px solid var(--border)' }}>
      <button type="button" aria-expanded={open} onClick={() => onToggle(id)}
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '12px 0', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', color: 'var(--text)' }}>
        <span className="material-icons-round" style={{ transition: 'transform .15s', transform: open ? 'rotate(90deg)' : 'none' }}>chevron_right</span>
        <span style={{ fontWeight: 600, fontSize: 14 }}>{title}</span>
        <span className="tw-hint" style={{ margin: 0 }}>{hint}</span>
      </button>
      {open && <div style={{ paddingBottom: 10 }}>{children}</div>}
    </div>
  );
}

/**
 * Attach files from the bidding firms' Files to one checklist line. Experience letters can be chosen by assignment
 * (one letter can cover several of them); everything else is picked by group.
 */
export default function AttachPicker({ tenderId, token, req, attached, onClose, onAttach, years = [] }) {
  const [lib, setLib] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(suggestFor(req.label));
  const [fileIds, setFileIds] = useState(new Set());
  const [asgIds, setAsgIds] = useState(new Set());
  const [q, setQ] = useState('');
  const [up, setUp] = useState({ firm: '', type: '', file: null });
  const [uploading, setUploading] = useState(false);

  const loadLib = () => api('GET', `/tenders/${tenderId}/library`, null, token).then(setLib).catch(e => setErr(e.message || 'Could not load the files.'));
  useEffect(() => { loadLib(); }, [tenderId, token]);   // eslint-disable-line react-hooks/exhaustive-deps

  const haveFile = useMemo(() => new Set(attached.map(d => d.file_id).filter(Boolean)), [attached]);
  const flip = (set, setter, key) => { const n = new Set(set); n.has(key) ? n.delete(key) : n.add(key); setter(n); };
  const multi = (lib?.firms || []).length > 1;
  const typeOf = useMemo(() => Object.fromEntries((lib?.types || []).map(t => [t.id, t])), [lib]);
  const fileById = useMemo(() => Object.fromEntries((lib?.files || []).map(f => [f.id, f])), [lib]);
  const fromAssignments = useMemo(() => {
    const ids = new Set();
    (lib?.assignments || []).filter(a => asgIds.has(a.id)).forEach(a => (a.file_ids || []).forEach(id => ids.add(id)));
    return [...ids];
  }, [lib, asgIds]);
  const noLetter = (lib?.assignments || []).filter(a => asgIds.has(a.id) && !(a.file_ids || []).length);

  const items = () => [...new Set([...fileIds, ...fromAssignments])].filter(id => !haveFile.has(id)).map(id => ({ file_id: id }));
  const count = items().length;
  const attach = async () => {
    setBusy(true); setErr('');
    try { await onAttach(items()); onClose(); } catch (e) { setErr(e.message || 'Could not attach.'); setBusy(false); }
  };

  /** A new file goes into the firm's Files first, then is ticked here so one press attaches it. */
  const upload = async () => {
    const firm = up.firm || lib?.firms?.[0]?.id;
    if (!firm || !up.type || !up.file) return;
    if (up.file.size > MAX_BYTES) { setErr('That file is larger than 14 MB.'); return; }
    setUploading(true); setErr('');
    try {
      const made = await api('POST', '/files', { institute_id: Number(firm), type: up.type, file_name: up.file.name, file_data: await readBase64(up.file), fiscal_years: [], links: [] }, token);
      await loadLib();
      setFileIds(ids => new Set([...ids, made.id]));
      setUp({ firm: up.firm, type: up.type, file: null });
      setOpen(typeOf[up.type]?.group || 'Other');
    } catch (e) { setErr(e.message || 'Could not upload that file.'); }
    finally { setUploading(false); }
  };

  const text = q.trim().toLowerCase();
  const matches = (f) => inBidYears(f.type, f.fiscal_years, years) && (!text || `${f.file_name} ${typeOf[f.type]?.label || ''}`.toLowerCase().includes(text));
  const asgs = (lib?.assignments || []).filter(a => (!years.length || !a.fy || years.includes(a.fy)) && (!text || `${a.name} ${a.fy} ${a.client}`.toLowerCase().includes(text)));
  const toggleOpen = (id) => setOpen(o => (o === id ? '' : id));
  const row = (checked, onChange, disabled, main, sub, key) => (
    <label key={key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '7px 0 7px 26px', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? .55 : 1 }}>
      <input type="checkbox" checked={checked || disabled} disabled={disabled} onChange={onChange} style={{ marginTop: 3 }} />
      <span style={{ minWidth: 0 }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>{main}</span>
        {sub && <span className="tw-hint" style={{ display: 'block', margin: 0 }}>{sub}</span>}
      </span>
    </label>
  );
  const groupFiles = (g) => (lib?.files || []).filter(f => (typeOf[f.type]?.group || 'Other') === g && matches(f));
  const fileRow = (f) => {
    const firm = multi ? lib.firms.find(x => x.id === f.institute_id) : null;
    const cover = f.fiscal_years?.length ? yearsText(f.fiscal_years) : (f.links || []).length ? `${f.links.length} linked` : '';
    return row(fileIds.has(f.id), () => flip(fileIds, setFileIds, f.id), haveFile.has(f.id), f.file_name,
      [firm && (firm.acronym || firm.name), typeOf[f.type]?.label, cover, sizeText(f.file_size), haveFile.has(f.id) ? 'already attached' : ''].filter(Boolean).join(' · '), `f${f.id}`);
  };

  return (
    <Dialog title="Attach documents" size="lg" guard={false} onClose={onClose} onSubmit={attach} submitLabel="Attach" submitDisabled={!count} busy={busy}
      extra={<span className="tw-hint" style={{ margin: 0 }}>{count ? `${count} file${count === 1 ? '' : 's'} to attach` : 'Nothing chosen'}</span>}>
      <div style={{ marginTop: -4 }}>
        <div className="tw-hint" style={{ margin: 0 }}>Attach to</div>
        <div style={{ fontWeight: 700, fontSize: 15 }}>{req.label}</div>
        {years.length > 0 && <div className="tw-hint" style={{ margin: '6px 0 0' }}>Experience, NSTB, tax and audit documents are limited to FY {years.join(', ')}.</div>}
        <input className="form-input" style={{ marginTop: 12 }} aria-label="Search documents" placeholder="Search documents" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      <div style={{ minHeight: 160, marginTop: 8 }}>
        {err && <div role="alert" style={{ color: 'var(--error)', fontSize: 13, padding: '6px 0' }}>{err}</div>}
        {!lib && !err ? <div className="tw-hint" style={{ padding: 12 }}>Loading…</div> : lib && !lib.firms.length ? (
          <div className="tw-hint" style={{ padding: 12 }}>This tender has no bidding firm yet. Add the firm first, then its files can be attached.</div>
        ) : lib && (
          <>
            <Section id="experience" title="Experience by assignment" hint="Tick assignments; their letters are attached" open={open === 'experience'} onToggle={toggleOpen}>
              {!asgs.length ? <div className="tw-hint" style={{ padding: '4px 0 4px 26px' }}>No assignments.</div> : asgs.map(a => {
                const ls = (a.file_ids || []).map(id => fileById[id]).filter(Boolean);
                const done = ls.length > 0 && ls.every(l => haveFile.has(l.id));
                return row(asgIds.has(a.id), () => flip(asgIds, setAsgIds, a.id), done, a.name || 'Untitled assignment',
                  [a.fy, a.client, ls.length ? `${ls.length} letter${ls.length > 1 ? 's' : ''}` : 'no letter linked', done ? 'already attached' : ''].filter(Boolean).join(' · '), `a${a.id}`);
              })}
              {asgIds.size > 0 && (
                <div className="tw-hint" style={{ padding: '6px 0 2px 26px' }}>
                  {fromAssignments.length} letter{fromAssignments.length === 1 ? '' : 's'} will be attached
                  {noLetter.length ? `; ${noLetter.length} chosen assignment${noLetter.length === 1 ? ' has' : 's have'} no letter linked yet.` : '.'}
                </div>
              )}
            </Section>
            <Section id="upload" title="Upload a new file" hint="Saved to the firm’s Files, then attached" open={open === 'upload'} onToggle={toggleOpen}>
              <div style={{ display: 'grid', gap: 8, padding: '2px 0 2px 26px', maxWidth: 440 }}>
                {multi && (
                  <select className="form-input" aria-label="Firm" value={up.firm || lib.firms[0].id} onChange={e => setUp({ ...up, firm: e.target.value })}>
                    {lib.firms.map(f => <option key={f.id} value={f.id}>{f.acronym || f.name}</option>)}
                  </select>
                )}
                <select className="form-input" aria-label="Kind of document" value={up.type} onChange={e => setUp({ ...up, type: e.target.value })}>
                  <option value="">What kind of document is it?</option>
                  {(lib.types || []).map(t => <option key={t.id} value={t.id}>{t.group} · {t.label}</option>)}
                </select>
                <input type="file" aria-label="File to upload" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.zip" onChange={e => setUp({ ...up, file: e.target.files?.[0] || null })} />
                <div><Button kind="secondary" size="sm" disabled={uploading || !up.type || !up.file} onClick={upload}>{uploading ? 'Uploading…' : 'Upload and tick'}</Button></div>
                <div className="tw-hint" style={{ margin: 0 }}>Set fiscal years and expiry later from the firm’s Files tab.</div>
              </div>
            </Section>
            {GROUPS.map(g => {
              const list = groupFiles(g);
              return <Section key={g} id={g} title={g} hint={`${list.length} file${list.length === 1 ? '' : 's'}`} open={open === g} onToggle={toggleOpen}>
                {list.length ? list.map(fileRow) : <div className="tw-hint" style={{ padding: '4px 0 4px 26px' }}>Nothing here. Add files from the firm’s Files tab.</div>}
              </Section>;
            })}
          </>
        )}
      </div>
    </Dialog>
  );
}
