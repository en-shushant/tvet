import { useState } from 'react';
import { Btn } from '../../md.jsx';
import { api } from '../../utils/api.js';
import { LETTER_KINDS, draftLetter, templatize } from '../../utils/eoiLetters.js';

const KEYS = [['poa', 'Power of attorney (one firm)'], ['poa:jv', 'Power of attorney (joint venture)'],
  ['sdBlacklist', LETTER_KINDS.sdBlacklist.name], ['sdConflict', LETTER_KINDS.sdConflict.name], ['sdTor', LETTER_KINDS.sdTor.name], ['conduct', LETTER_KINDS.conduct.name]];

/** The standard wording of a single-firm letter with the bidder, tender and notice as fill-ins. */
function standard(key) {
  if (key === 'poa:jv') return { subject: '', body: '' };   // names several firms; stays standard until the firm writes its own
  const firms = [{ name: 'FIRM-NAME', acronym: 'FIRM-NAME' }];
  const tender = { title: 'TENDER-TITLE' };
  const d = draftLetter(key, tender, firms);
  return { subject: templatize(d.subject, tender, firms), body: templatize(d.body, tender, firms) };
}

/**
 * This firm's own wording for the EOI letters (power of attorney, declarations, ethics).
 * Saved on the firm; a tender uses the lead firm's wording as its starting text.
 */
export default function FirmLetterWording({ institute, token, canEdit }) {
  const [saved, setSaved] = useState(institute.letterTemplates || {});
  const [open, setOpen] = useState('');
  const [draft, setDraft] = useState({});
  const [msg, setMsg] = useState('');

  const textOf = (key) => draft[key] || saved[key] || standard(key);
  const send = async (key, subject, body) => {
    setMsg('');
    try {
      const r = await api('PUT', `/institutes/${institute.id}/letter-templates`, { key, subject, body }, token);
      setSaved(r.letter_templates || {});
      setDraft(d => { const n = { ...d }; delete n[key]; return n; });
      setMsg(body ? 'Saved.' : 'Back to the standard wording.');
    } catch (e) { setMsg(e.message || 'Could not save.'); }
  };

  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 4 }}>EOI letters wording</div>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 10 }}>
        The power of attorney, declarations and ethics letters this firm uses when it leads a bidder. Fill-ins: {'{who}'} (the bidder), {'{tender}'} (the notice title and package) and {'{notice}'} (the notice date).
        A letter without saved wording uses the standard text.
      </div>
      {KEYS.map(([key, label]) => {
        const t = textOf(key);
        return (
          <details key={key} open={open === key} onToggle={e => { if (e.target.open) setOpen(key); }} style={{ marginBottom: 6 }}>
            <summary style={{ cursor: 'pointer' }}>{label}{saved[key] ? ' · saved for this firm' : ''}</summary>
            <input aria-label={`Subject of ${label}`} value={t.subject} disabled={!canEdit} onChange={e => setDraft(d => ({ ...d, [key]: { ...t, subject: e.target.value } }))}
              style={{ width: '100%', margin: '6px 0', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)' }} />
            <textarea aria-label={`Wording of ${label}`} rows={10} value={t.body} disabled={!canEdit}
              placeholder={key === 'poa:jv' ? 'Write the joint-venture wording here. Until you do, the standard joint wording is used.' : ''}
              onChange={e => setDraft(d => ({ ...d, [key]: { ...t, body: e.target.value } }))}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 13, fontFamily: 'inherit' }} />
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <Btn variant="tonal" disabled={!canEdit || !t.body.trim()} onClick={() => send(key, t.subject, t.body)}>Save wording</Btn>
              {saved[key] && <Btn variant="text" disabled={!canEdit} onClick={() => send(key, '', '')}>Use standard wording</Btn>}
            </div>
          </details>
        );
      })}
      {msg && <div role="status" style={{ fontSize: 12, color: 'var(--text3)', marginTop: 8 }}>{msg}</div>}
    </div>
  );
}
