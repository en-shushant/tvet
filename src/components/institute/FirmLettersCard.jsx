import { useState } from 'react';
import { Btn } from '../../md.jsx';
import { api } from '../../utils/api.js';
import { FIRM_FORMATS, LETTER_KINDS, draftLetter, templatize } from '../../utils/eoiLetters.js';
import { CV_FORMATS } from '../../reports/cv.jsx';
import { DEFAULT_TEMPLATE } from '../../reports/expLetter.js';

/* Fill-ins are shown as plain words in brackets, never as {braces}. */
const WORDS = { name: 'Name', firm: 'Firm', position: 'Position', period: 'Dates', a_position: 'a Position', in_occupation: 'in Occupation', period_phrase: 'Dates', events_sentence: 'Training events sentence', occupation: 'Occupation', clients: 'Clients', events: 'Events', he: 'he', He: 'He', his: 'his', His: 'His', him: 'him', has: 'has', is: 'is', was: 'was', has_been: 'has been', include: 'include', s: 's', duties: 'Duties' };
const expShow = (t) => t.replace(/\{(\w+)\}/g, (m, k) => (WORDS[k] ? `[${WORDS[k]}]` : m));
const expSave = (t) => t.replace(/\[([^\]]+)\]/g, (m, w) => { const k = Object.keys(WORDS).find(x => WORDS[x] === w); return k ? `{${k}}` : m; });

const SAMPLE_TENDER = { title: 'Tender title' };
const eoiShow = (t, firm) => t.replace(/\{who\}/g, firm).replace(/\{tender\}/g, '“[Tender title]”').replace(/\{notice\}/g, '[, in accordance with the notice date]');
const eoiSave = (t, firm) => t.split(firm).join('{who}').split('“[Tender title]”').join('{tender}').split('[, in accordance with the notice date]').join('{notice}');

const ROWS = [
  { key: 'exp', label: 'Experience letter', note: 'For staff on a CV pack.' },
  ...['poa', 'sdBlacklist', 'sdConflict', 'sdTor', 'conduct'].map(k => ({ key: k, label: LETTER_KINDS[k].name, note: k === 'poa' ? 'When this firm bids alone.' : 'For an EOI.' })),
];

/**
 * Everything a firm writes on its own paper, in one place: the look of its letters and CVs,
 * and its own wording for each letter. A tender uses the lead firm's choices.
 */
export default function FirmLettersCard({ institute, token, canEdit }) {
  const firmName = institute.acronym || institute.name || 'the firm';
  const [exp, setExp] = useState(institute.expLetterTemplate || '');
  const [tpl, setTpl] = useState(institute.letterTemplates || {});
  const [letterFmt, setLetterFmt] = useState(institute.letterFormat || 'letterhead');
  const [cvFmt, setCvFmt] = useState(institute.cvFormat || '');
  const [open, setOpen] = useState('');
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');

  const custom = (key) => (key === 'exp' ? !!exp : !!tpl[key]?.body);
  const standardEoi = (key) => { const d = draftLetter(key, SAMPLE_TENDER, [{ name: firmName, acronym: firmName }]); return { subject: templatize(d.subject, SAMPLE_TENDER, [{ name: firmName, acronym: firmName }]), body: templatize(d.body, SAMPLE_TENDER, [{ name: firmName, acronym: firmName }]) }; };

  const start = (key) => {
    setMsg(''); setOpen(key);
    if (key === 'exp') setText(expShow(exp || DEFAULT_TEMPLATE));
    else { const t = tpl[key] || standardEoi(key); setText(`${eoiShow(t.subject, firmName)}\n\n${eoiShow(t.body, firmName)}`); }
  };
  const flash = (m) => { setMsg(m); setOpen(''); };
  const guard = async (fn) => { try { await fn(); } catch (e) { setMsg(e.message || 'Could not save.'); } };

  const save = () => guard(async () => {
    if (open === 'exp') {
      const t = expSave(text); const std = t.trim() === DEFAULT_TEMPLATE.trim();
      await api('PUT', `/institutes/${institute.id}/exp-letter-template`, { template: std ? '' : t }, token);
      setExp(std ? '' : t); flash(std ? 'Back to the standard wording.' : 'Saved.');
    } else {
      const [subject, ...rest] = text.split(/\n\s*\n/);
      const r = await api('PUT', `/institutes/${institute.id}/letter-templates`, { key: open, subject: eoiSave(subject.trim(), firmName), body: eoiSave(rest.join('\n\n').trim(), firmName) }, token);
      setTpl(r.letter_templates || {}); flash('Saved.');
    }
  });
  const reset = (key) => guard(async () => {
    if (key === 'exp') { await api('PUT', `/institutes/${institute.id}/exp-letter-template`, { template: '' }, token); setExp(''); }
    else { const r = await api('PUT', `/institutes/${institute.id}/letter-templates`, { key, body: '' }, token); setTpl(r.letter_templates || {}); }
    flash('Back to the standard wording.');
  });
  const saveFormat = (path, body, apply) => guard(async () => { await api('PUT', `/institutes/${institute.id}/${path}`, body, token); apply(); setMsg('Saved.'); });

  const sel = { display: 'block', width: '100%', marginTop: 6, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 14 };
  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 4 }}>Letters and formats</div>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12 }}>How this firm’s letters and CVs look and read. Any tender where this firm leads uses these.</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 20px', marginBottom: 14 }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text3)' }}>Letter style
          <select aria-label="Letter style" value={letterFmt} disabled={!canEdit} style={sel} onChange={e => { const v = e.target.value; saveFormat('letter-format', { letter_format: v }, () => setLetterFmt(v)); }}>
            {Object.entries(FIRM_FORMATS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text3)' }}>CV format
          <select aria-label="CV format" value={cvFmt} disabled={!canEdit} style={sel} onChange={e => { const v = e.target.value; saveFormat('cv-format', { cv_format: v }, () => setCvFmt(v)); }}>
            <option value="">Whatever the tender asks for</option>
            {CV_FORMATS.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </label>
      </div>
      {ROWS.map(r => (
        <div key={r.key} style={{ borderTop: '1px solid var(--border)', padding: '10px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{r.label}</div>
              <div style={{ fontSize: 12, color: 'var(--text3)' }}>{r.note} {custom(r.key) ? 'Uses this firm’s own wording.' : 'Uses the standard wording.'}</div>
            </div>
            {open !== r.key && <Btn variant="tonal" disabled={!canEdit} onClick={() => start(r.key)}>Edit</Btn>}
            {open !== r.key && custom(r.key) && <Btn variant="text" disabled={!canEdit} onClick={() => reset(r.key)}>Use standard</Btn>}
          </div>
          {open === r.key && (
            <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 4 }}>
                {r.key === 'exp' ? 'Words in [brackets] are filled in for each person. Leave a blank line between paragraphs; start a line with “- ” for a bullet.' : 'The first paragraph is the subject line. Words in [brackets] are filled in for each bid.'}
              </div>
              <textarea aria-label={`Wording of ${r.label}`} rows={14} value={text} onChange={e => setText(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 13, fontFamily: 'inherit' }} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <Btn variant="tonal" onClick={save}>Save</Btn>
                <Btn variant="text" onClick={() => setOpen('')}>Cancel</Btn>
              </div>
            </div>
          )}
        </div>
      ))}
      {msg && <div role="status" style={{ fontSize: 12, color: 'var(--text3)', marginTop: 8 }}>{msg}</div>}
    </div>
  );
}
