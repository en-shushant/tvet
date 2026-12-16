import { useState, useEffect, useMemo } from 'react';
import { Btn } from '../../md.jsx';
import { api } from '../../utils/api.js';
import { yearsText } from '../institute/ExperienceLetters.jsx';
import { sizeText } from '../ui/FileViewer.jsx';

/** Which part of the library a requirement most likely wants, read from its words. */
export const suggestFor = (label = '') => {
  const t = label.toLowerCase();
  if (/experience|assignment|form 3|past work|similar/.test(t)) return 'experience';
  if (/nstb|skill test/.test(t)) return 'letters';
  if (/tax|audit|financ|turnover|balance/.test(t)) return 'letters';
  return 'certs';
};
const KIND_LABEL = { tax: 'Tax clearance', audit: 'Audit report', nstb: 'NSTB letter', experience: 'Experience letter' };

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
 * Attach documents from the bidding firms' libraries to one checklist line: certificates, letters kept on
 * Filex, and experience letters chosen by assignment (one letter can cover several of them).
 */
export default function AttachPicker({ tenderId, token, req, attached, onClose, onAttach }) {
  const [lib, setLib] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(suggestFor(req.label));
  const [certs, setCerts] = useState(new Set());      // "instituteId:field"
  const [letterIds, setLetterIds] = useState(new Set());
  const [asgIds, setAsgIds] = useState(new Set());
  const [q, setQ] = useState('');

  useEffect(() => { api('GET', `/tenders/${tenderId}/library`, null, token).then(setLib).catch(e => setErr(e.message || 'Could not load the library.')); }, [tenderId, token]);

  const haveLetter = useMemo(() => new Set(attached.filter(d => d.source === 'letter').map(d => d.letter_id)), [attached]);
  const haveCert = useMemo(() => new Set(attached.filter(d => d.source === 'cert').map(d => `${d.institute_id}:${d.field}`)), [attached]);
  const flip = (set, setter, key) => { const n = new Set(set); n.has(key) ? n.delete(key) : n.add(key); setter(n); };
  const multi = (lib?.firms || []).length > 1;

  const letterById = useMemo(() => Object.fromEntries((lib?.letters || []).map(l => [l.id, l])), [lib]);
  const fromAssignments = useMemo(() => {
    const ids = new Set();
    (lib?.assignments || []).filter(a => asgIds.has(a.id)).forEach(a => (a.letter_ids || []).forEach(id => ids.add(id)));
    return [...ids];
  }, [lib, asgIds]);
  const noLetter = (lib?.assignments || []).filter(a => asgIds.has(a.id) && !(a.letter_ids || []).length);

  const items = () => {
    const out = [];
    certs.forEach(k => {
      const [iid, field] = k.split(':');
      const firm = lib.firms.find(f => f.id === Number(iid));
      const n = firm?.certs.find(c => c.field === field)?.pages || 0;
      for (let p = 0; p < n; p++) out.push({ source: 'cert', institute_id: Number(iid), field, page: p });
    });
    new Set([...letterIds, ...fromAssignments]).forEach(id => { if (!haveLetter.has(id)) out.push({ source: 'letter', letter_id: id }); });
    return out;
  };
  const count = items().length;
  const attach = async () => {
    setBusy(true); setErr('');
    try { await onAttach(items()); onClose(); } catch (e) { setErr(e.message || 'Could not attach.'); setBusy(false); }
  };

  const text = q.trim().toLowerCase();
  const otherLetters = (lib?.letters || []).filter(l => l.kind !== 'experience' && (!text || `${l.file_name} ${KIND_LABEL[l.kind]}`.toLowerCase().includes(text)));
  const asgs = (lib?.assignments || []).filter(a => !text || `${a.name} ${a.fy} ${a.client}`.toLowerCase().includes(text));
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

  return (
    <div role="dialog" aria-modal="true" aria-label="Attach documents" onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(10,14,20,.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: 'var(--surface)', borderRadius: 14, width: 'min(680px, 100%)', maxHeight: '88vh', display: 'flex', flexDirection: 'column', boxShadow: 'var(--shadow)' }}>
        <div style={{ padding: '18px 22px 10px' }}>
          <div className="tw-hint" style={{ margin: 0 }}>Attach documents to</div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{req.label}</div>
          <input className="form-input" style={{ marginTop: 12 }} aria-label="Search documents" placeholder="Search documents" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <div style={{ overflowY: 'auto', padding: '0 22px', flex: 1, minHeight: 160 }}>
          {err && <div role="alert" style={{ color: 'var(--error)', fontSize: 13, padding: '6px 0' }}>{err}</div>}
          {!lib && !err ? <div className="tw-hint" style={{ padding: 12 }}>Loading…</div> : lib && !lib.firms.length ? (
            <div className="tw-hint" style={{ padding: 12 }}>This tender has no bidding firm yet. Add the firm first, then its documents can be attached.</div>
          ) : lib && (
            <>
              <Section id="certs" title="Firm certificates" hint="Registration, VAT, tax clearance, CTEVT" open={open === 'certs'} onToggle={toggleOpen}>
                {lib.firms.map(f => (
                  <div key={f.id}>
                    {multi && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', padding: '6px 0 0 26px' }}>{f.name}</div>}
                    {!f.certs.length ? <div className="tw-hint" style={{ padding: '4px 0 4px 26px' }}>No certificates uploaded for {f.acronym || f.name}.</div>
                      : f.certs.filter(c => !text || c.label.toLowerCase().includes(text)).map(c => {
                        const key = `${f.id}:${c.field}`;
                        return row(certs.has(key), () => flip(certs, setCerts, key), haveCert.has(key), c.label, `${c.pages} page${c.pages > 1 ? 's' : ''}${haveCert.has(key) ? ' · already attached' : ''}`, key);
                      })}
                  </div>
                ))}
              </Section>
              <Section id="experience" title="Experience by assignment" hint="Tick assignments; their letters are attached" open={open === 'experience'} onToggle={toggleOpen}>
                {!asgs.length ? <div className="tw-hint" style={{ padding: '4px 0 4px 26px' }}>No assignments.</div> : asgs.map(a => {
                  const ls = (a.letter_ids || []).map(id => letterById[id]).filter(Boolean);
                  const done = ls.length > 0 && ls.every(l => haveLetter.has(l.id));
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
              <Section id="letters" title="Tax, audit and NSTB letters" hint="Documents kept on the file server" open={open === 'letters'} onToggle={toggleOpen}>
                {!otherLetters.length ? <div className="tw-hint" style={{ padding: '4px 0 4px 26px' }}>None yet. Add them from the firm’s Tax and NSTB tabs.</div> : otherLetters.map(l => {
                  const years = yearsText((l.links || []).map(x => x.fy));
                  return row(letterIds.has(l.id), () => flip(letterIds, setLetterIds, l.id), haveLetter.has(l.id), l.file_name,
                    [KIND_LABEL[l.kind], years, sizeText(l.file_size), haveLetter.has(l.id) ? 'already attached' : ''].filter(Boolean).join(' · '), `l${l.id}`);
                })}
              </Section>
            </>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 22px', borderTop: '1px solid var(--border)' }}>
          <span className="tw-hint" style={{ margin: 0, flex: 1 }}>{count ? `${count} file${count === 1 ? '' : 's'} to attach` : 'Nothing chosen'}</span>
          <Btn className="btn btn-ghost" onClick={onClose}>Cancel</Btn>
          <Btn className="btn btn-primary" disabled={busy || !count} onClick={attach}>{busy ? 'Attaching…' : 'Attach'}</Btn>
        </div>
      </div>
    </div>
  );
}
