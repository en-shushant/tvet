import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Btn } from '../../md.jsx';
import { api } from '../../utils/api.js';
import { toast, confirmDialog } from '../ui/Feedback.jsx';
import { FISCAL_YEARS } from '../../constants/data.js';
import { FilePreview, FileViewer, KIND, sizeText, dateText, fetchFileBlob } from '../ui/FileViewer.jsx';

const MAX_BYTES = 14 * 1024 * 1024;
const readBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(new Error('Could not read that file.'));
  r.readAsDataURL(file);
});
export const letterUrl = (l, download) => `/api/experience-letters/${l.id}/file${download ? '?download=1' : ''}`;
export const saveLetter = async (l, token) => {
  const { saveAs } = await import('file-saver');
  saveAs(await fetchFileBlob(letterUrl, l, token, true), l.file_name);
};

const KINDS = {
  experience: { title: 'Experience letters', noun: 'assignment', empty: 'No experience letters yet' },
  nstb: { title: 'NSTB letters', noun: 'year', empty: 'No NSTB letters yet' },
  tax: { title: 'Tax clearance documents', noun: 'year', empty: 'No tax clearance documents yet' },
  audit: { title: 'Audit reports', noun: 'year', empty: 'No audit reports yet' },
};
const startYear = (fy) => parseInt(String(fy).slice(0, 4), 10) || 0;
/** "FY 2078/79–2081/82 (4 years)", or the years listed when there are few. */
export const yearsText = (years) => {
  const u = [...new Set(years.filter(Boolean))].sort();
  if (!u.length) return '';
  if (u.length === 1) return `FY ${u[0]}`;
  const consecutive = u.every((y, i) => i === 0 || startYear(y) === startYear(u[i - 1]) + 1);
  if (u.length <= 3) return `FY ${u.join(', ')}`;
  return consecutive ? `FY ${u[0]}–${u[u.length - 1]} (${u.length} years)` : `FY ${u[0]} … ${u[u.length - 1]} (${u.length} years)`;
};

/** Tick the assignments a letter covers. Used when adding letters and when changing what one covers. */
function LinkDialog({ title, note, items, noun, selected, onCancel, onSave, saveLabel, busy, covered }) {
  const [sel, setSel] = useState(() => new Set(selected));
  const [all, setAll] = useState(false);
  const hidden = covered ? items.filter(e => covered.has(e.id)).length : 0;
  const [q, setQ] = useState('');
  const rows = useMemo(() => [...items].sort((a, b) => (b.fy || '').localeCompare(a.fy || '') || (a.label || '').localeCompare(b.label || '')), [items]);
  const shown = rows.filter(e => (all || !covered || !covered.has(e.id) || sel.has(e.id)) && (!q.trim() || `${e.label} ${e.fy} ${e.sub || ''}`.toLowerCase().includes(q.trim().toLowerCase())));
  const toggle = (id) => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onClick={onCancel} style={{ position: 'fixed', inset: 0, background: 'rgba(10,14,20,.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: 'var(--surface)', borderRadius: 14, width: 'min(620px, 100%)', maxHeight: '86vh', display: 'flex', flexDirection: 'column', boxShadow: 'var(--shadow)' }}>
        <div style={{ padding: '18px 22px 10px' }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{title}</div>
          {note && <div className="tw-hint" style={{ marginTop: 4 }}>{note}</div>}
          <input className="form-input" style={{ marginTop: 12 }} aria-label={`Search ${noun}s`} placeholder={`Search ${noun}s`} value={q} onChange={e => setQ(e.target.value)} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center', fontSize: 12 }}>
            <span style={{ color: 'var(--text3)', flex: 1 }}>{sel.size} selected{hidden > 0 && !all ? ` · ${hidden} already have a letter` : ''}</span>
            {hidden > 0 && <button type="button" onClick={() => setAll(a => !a)} style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', fontWeight: 600 }}>{all ? 'Show remaining only' : 'Show all'}</button>}
            <button type="button" onClick={() => setSel(new Set([...sel, ...shown.map(e => e.id)]))} style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', fontWeight: 600 }}>Select shown</button>
            <button type="button" onClick={() => setSel(new Set())} style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', fontWeight: 600 }}>Clear</button>
          </div>
        </div>
        <div style={{ overflowY: 'auto', padding: '0 22px', minHeight: 120, flex: 1 }}>
          {!shown.length ? <div className="tw-hint" style={{ padding: '12px 0' }}>Nothing matches.</div> : shown.map(e => (
            <label key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 0', borderTop: '1px solid var(--border)', cursor: 'pointer' }}>
              <input type="checkbox" checked={sel.has(e.id)} onChange={() => toggle(e.id)} style={{ marginTop: 3 }} />
              <span style={{ minWidth: 0 }}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>{e.label || `Untitled ${noun}`}</span>
                <span className="tw-hint" style={{ display: 'block', margin: 0 }}>{[String(e.label).includes(e.fy) ? '' : e.fy, e.sub].filter(Boolean).join(' · ')}</span>
              </span>
            </label>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '14px 22px', borderTop: '1px solid var(--border)' }}>
          <Btn className="btn btn-ghost" onClick={onCancel}>Cancel</Btn>
          <Btn className="btn btn-primary" disabled={busy} onClick={() => onSave([...sel])}>{busy ? 'Saving…' : saveLabel}</Btn>
        </div>
      </div>
    </div>
  );
}

/**
 * The firm's experience letters, kept on the file server and given back through this app. One letter can cover
 * several assignments: add it once, then tick the assignments it covers.
 */
export default function ExperienceLetters({ institute, items: given, token, canEdit, onLoaded, kind = 'experience', knownYears = [] }) {
  const { title, noun, empty } = KINDS[kind] || KINDS.experience;
  const byYear = kind === 'tax' || kind === 'audit' || kind === 'nstb';
  // Tax and audit documents are ticked against fiscal years: the ones the firm has data for, then the app's own list.
  const items = useMemo(() => {
    if (!byYear) return given || [];
    const ys = [...new Set([...knownYears, ...(FISCAL_YEARS || [])].filter(Boolean))];
    return ys.map(y => ({ id: y, label: `FY ${y}`, fy: y, sub: knownYears.includes(y) ? 'Has records' : '' }));
  }, [byYear, given, knownYears.join('|')]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [state, setState] = useState({ loading: true, enabled: true, letters: [] });
  const coveredIds = useMemo(() => new Set(state.letters.flatMap(l => (l.assignments || []).map(a => a.id))), [state.letters]);
  const [open, setOpen] = useState(false);
  const [layout, setLayout] = useState('grid');
  const [query, setQuery] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);      // files waiting to be linked and uploaded
  const [editing, setEditing] = useState(null);      // a letter whose links are being changed
  const [viewing, setViewing] = useState(null);
  const pick = useRef(null);

  const load = useCallback(async () => {
    try {
      const r = await api('GET', `/experience-letters?institute_id=${institute.id}&kind=${kind}`, null, token);
      setState({ loading: false, enabled: r.enabled, letters: r.letters || [] });
      onLoaded?.(r.letters || []);
    } catch { setState(s => ({ ...s, loading: false })); }
  }, [institute.id, token, kind]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const choose = (files) => {
    const list = Array.from(files || []);
    if (!list.length) return;
    const big = list.find(f => f.size > MAX_BYTES);
    if (big) { setErr(`${big.name} is larger than 14 MB.`); return; }
    setErr(''); setPending(list);
  };
  const uploadAll = async (ids) => {
    setBusy(true); setErr('');
    let done = 0;
    try {
      for (const f of pending) {
        await api('POST', '/experience-letters', { institute_id: institute.id, kind, file_name: f.name, file_data: await readBase64(f), assignment_ids: ids }, token);
        done++;
      }
      toast(done === 1 ? 'Letter added.' : `${done} letters added.`);
    } catch (e) { setErr(e.message || 'Could not add that letter.'); }
    finally { setBusy(false); setPending(null); if (pick.current) pick.current.value = ''; await load(); }
  };
  const saveLinks = async (ids) => {
    setBusy(true); setErr('');
    try { await api('PUT', `/experience-letters/${editing.id}`, { assignment_ids: ids }, token); setEditing(null); await load(); toast('Saved.'); }
    catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };
  const remove = async (l) => {
    const n = l.assignments.length;
    const ok = await confirmDialog({ title: 'Remove this letter?', message: `${l.file_name} is removed from the file server${n ? ` and from ${n} ${noun}${n > 1 ? 's' : ''}` : ''}. This cannot be undone.`, confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    try { await api('DELETE', `/experience-letters/${l.id}`, null, token); await load(); toast('Removed.'); }
    catch (e) { setErr(e.message); }
  };
  const download = (l) => saveLetter(l, token).catch(e => setErr(e.message));

  const q = query.trim().toLowerCase();
  const shown = state.letters.filter(l => !q || l.file_name.toLowerCase().includes(q) || l.assignments.some(a => (a.name || '').toLowerCase().includes(q) || (a.fy || '').includes(q)));
  const unlinked = state.letters.filter(l => !l.assignments.length).length;
  const iconBtn = (title, icon, onClick, extra) => (
    <button type="button" title={title} aria-label={title} onClick={onClick}
      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text2)', display: 'inline-flex', padding: 4, borderRadius: 6, ...extra }}>
      <span className="material-icons-round" style={{ fontSize: 18 }}>{icon}</span></button>
  );
  const article = /^[aeiou]/i.test(noun) ? 'an' : 'a';
  const linkText = (l) => {
    if (!l.assignments.length) return `Not linked to ${article} ${noun}`;
    if (byYear) return yearsText(l.assignments.map(a => a.fy));
    const n = l.assignments.length;
    const fys = yearsText(l.assignments.map(a => a.fy));
    return `${n === 1 ? l.assignments[0].name || `One ${noun}` : `${n} ${noun}s`}${fys ? ` · ${fys}` : ''}`;
  };

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}
          style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', color: 'var(--text)' }}>
          <span className="material-icons-round" style={{ transition: 'transform .15s', transform: open ? 'rotate(90deg)' : 'none' }}>chevron_right</span>
          <span className="section-title" style={{ margin: 0 }}>{title}</span>
          <span className="tw-hint" style={{ margin: 0 }}>{state.letters.length ? `${state.letters.length}${unlinked ? ` · ${unlinked} not linked` : ''}` : ''}</span>
        </button>
        {canEdit && state.enabled && (
          <>
            <input ref={pick} type="file" multiple hidden accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.zip" onChange={e => choose(e.target.files)} />
            <Btn className="btn btn-secondary btn-sm" onClick={() => { setOpen(true); pick.current?.click(); }}>
              <span className="material-icons-round">upload_file</span>Add letters</Btn>
          </>
        )}
      </div>
      {err && <div role="alert" style={{ color: 'var(--error)', fontSize: 13, marginTop: 8 }}>{err}</div>}
      {open && (
        <div style={{ marginTop: 14 }}>
          {!state.enabled ? <div className="tw-hint">File storage is not connected on this server yet.</div>
            : state.loading ? <div className="tw-hint">Loading…</div>
            : !state.letters.length ? (
              <div style={{ padding: '24px 16px', textAlign: 'center', border: '1.5px dashed var(--border)', borderRadius: 12, color: 'var(--text3)' }}>
                <span className="material-icons-round" aria-hidden="true" style={{ fontSize: 34, opacity: .6 }}>mail</span>
                <div style={{ fontWeight: 600, color: 'var(--text2)', marginTop: 4 }}>{empty}</div>
                <div style={{ fontSize: 12.5 }}>{canEdit ? `Add a letter, then tick the ${noun}s it covers. One letter can cover several.` : 'Nothing has been added for this firm.'}</div>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                  <input className="form-input" style={{ width: 220 }} aria-label="Search letters" placeholder={`Search by file or ${noun}`} value={query} onChange={e => setQuery(e.target.value)} />
                  <span style={{ flex: 1 }} />
                  <div role="group" aria-label="Layout" style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
                    {[['grid', 'grid_view', 'Grid'], ['list', 'view_list', 'List']].map(([id, ic, lb]) => (
                      <button key={id} type="button" title={lb} aria-label={lb} aria-pressed={layout === id} onClick={() => setLayout(id)}
                        style={{ border: 'none', padding: '4px 8px', cursor: 'pointer', display: 'inline-flex', background: layout === id ? 'var(--primary-light)' : 'transparent', color: layout === id ? 'var(--primary-dark)' : 'var(--text2)' }}>
                        <span className="material-icons-round" style={{ fontSize: 18 }}>{ic}</span></button>))}
                  </div>
                </div>
                {!shown.length ? <div className="tw-hint">No letter matches.</div>
                  : layout === 'grid' ? (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14 }}>
                      {shown.map((l, i) => (
                        <div key={l.id} style={{ border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden', background: 'var(--surface)', display: 'flex', flexDirection: 'column' }}>
                          <button type="button" aria-label={`View ${l.file_name}`} onClick={() => setViewing(i)} style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer', display: 'block' }}>
                            <FilePreview urlFor={letterUrl} file={l} token={token} height={120} />
                          </button>
                          <div style={{ padding: '10px 12px 6px', minWidth: 0 }}>
                            <div title={l.file_name} style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.file_name}</div>
                            <div title={l.assignments.map(a => a.name).join('\n')} style={{ fontSize: 12, margin: '3px 0 0', color: l.assignments.length ? 'var(--text2)' : 'var(--amber, #b06000)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{linkText(l)}</div>
                            <div className="tw-hint" style={{ margin: 0 }}>{[sizeText(l.file_size), dateText(l.created_at)].filter(Boolean).join(' · ')}</div>
                          </div>
                          <div style={{ display: 'flex', gap: 2, padding: '0 8px 8px' }}>
                            {iconBtn('View', 'visibility', () => setViewing(i))}
                            {iconBtn('Download', 'download', () => download(l))}
                            {canEdit && iconBtn(`Change the ${noun}s it covers`, 'link', () => setEditing(l))}
                            {canEdit && iconBtn(`Remove ${l.file_name}`, 'delete_outline', () => remove(l), { marginLeft: 'auto' })}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                      {shown.map((l, i) => {
                        const k = KIND(l.file_name);
                        return (
                          <li key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                            <span className="material-icons-round" aria-hidden="true" style={{ color: k.color }}>{k.icon}</span>
                            <button type="button" onClick={() => setViewing(i)} style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                              <div style={{ fontWeight: 500, fontSize: 13.5, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.file_name}</div>
                              <div className="tw-hint" style={{ margin: 0 }}>{[linkText(l), sizeText(l.file_size), dateText(l.created_at)].filter(Boolean).join(' · ')}</div>
                            </button>
                            {iconBtn('View', 'visibility', () => setViewing(i))}
                            {iconBtn('Download', 'download', () => download(l))}
                            {canEdit && iconBtn(`Change the ${noun}s it covers`, 'link', () => setEditing(l))}
                            {canEdit && iconBtn(`Remove ${l.file_name}`, 'delete_outline', () => remove(l))}
                          </li>
                        );
                      })}
                    </ul>
                  )}
              </>
            )}
        </div>
      )}
      {pending && (
        <LinkDialog title={pending.length === 1 ? `Add ${pending[0].name}` : `Add ${pending.length} letters`}
          note={`Tick the ${noun}s these letters cover. You can change this later.`} items={items} noun={noun} selected={[]} covered={byYear ? null : coveredIds}
          saveLabel="Upload" busy={busy} onCancel={() => { setPending(null); if (pick.current) pick.current.value = ''; }} onSave={uploadAll} />
      )}
      {editing && (
        <LinkDialog title={editing.file_name} note={`Tick every ${noun} this letter covers.`} items={items} noun={noun}
          selected={editing.assignments.map(a => a.id)} saveLabel="Save" busy={busy} onCancel={() => setEditing(null)} onSave={saveLinks} />
      )}
      {viewing != null && shown[viewing] && (
        <FileViewer urlFor={letterUrl} files={shown} start={viewing} token={token} onClose={() => setViewing(null)} onDownload={download}
          subtitle={linkText} />
      )}
    </div>
  );
}
