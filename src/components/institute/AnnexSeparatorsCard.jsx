import { useMemo, useState } from 'react';
import { saveAs } from 'file-saver';
import { Btn } from '../../md.jsx';
import Select from '../ui/Select.jsx';
import { api } from '../../utils/api.js';
import { SEPARATOR_THEMES, THEME_KEYS, SEPARATOR_CSS, DEFAULT_ANNEXES, LABEL_STYLES, NUMBERINGS, annexTitles, separatorHTML, sheetsFor, separatorsPrintHTML } from '../../utils/separators.js';
import { buildSeparatorsDocx } from '../../utils/separatorsDocx.js';
import { openPendingWindow, showHtml, printWhenReady } from '../../utils/safeWindow.js';

/** A design drawn small, from the same HTML the printed sheet uses. */
export function Thumb({ themeKey, firm, big }) {
  const w = big ? 190 : 84, scale = w / 793.7;
  const html = useMemo(() => separatorHTML(themeKey, { number: 3, title: 'Tax clearance certificate', firm }), [themeKey, firm]);
  return (
    <div aria-hidden="true" style={{ width: w, height: w * 1.414, overflow: 'hidden', border: '1px solid var(--border)', borderRadius: 4, background: '#fff' }}>
      <div style={{ width: '210mm', height: '297mm', transform: `scale(${scale})`, transformOrigin: 'top left' }} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

/**
 * The divider sheets that go in front of each annex of this firm's submissions: pick one of the
 * designs, list the annexes, and print (PDF) or download the sheets.
 */
export default function AnnexSeparatorsCard({ institute, token, canEdit }) {
  const firm = institute.name || institute.acronym || 'The firm';
  const [theme, setTheme] = useState(institute.separatorTheme || 'minimal');
  const [text, setText] = useState(annexTitles(institute.separatorTitles).join('\n'));
  const [tender, setTender] = useState('');
  const [style, setStyle] = useState(institute.separatorOpts?.style || 'annex');
  const [numbering, setNumbering] = useState(institute.separatorOpts?.numbering || 'num');
  const [assignment, setAssignment] = useState('');
  const [showFirm, setShowFirm] = useState(institute.separatorOpts?.showFirm !== false);
  const [showAssignment, setShowAssignment] = useState(institute.separatorOpts?.showAssignment !== false);
  const opts = { style, numbering, showFirm, showAssignment };
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const titles = text.split('\n').map(t => t.trim()).filter(Boolean);

  const save = async () => {
    setBusy(true); setMsg('');
    try { await api('PUT', `/institutes/${institute.id}/separators`, { theme, titles, style, numbering, showFirm, showAssignment }, token); setMsg('Saved.'); }
    catch (e) { setMsg(e.message || 'Could not save.'); } finally { setBusy(false); }
  };
  const pdf = () => {
    const w = openPendingWindow(); if (!w) { setMsg('Allow pop-ups to get the PDF.'); return; }
    showHtml(w, separatorsPrintHTML(sheetsFor(theme, titles, firm, tender, opts, assignment), `Annex separators - ${firm}`)); printWhenReady(w);
  };
  const word = async () => {
    setBusy(true); setMsg('');
    try { saveAs(await buildSeparatorsDocx({ theme, titles, firm, tender, opts, assignment }), `Annex separators - ${institute.acronym || firm}.docx`.replace(/[\\/:*?"<>|]/g, '_')); }
    catch (e) { setMsg(e.message || 'Could not build the Word file.'); } finally { setBusy(false); }
  };

  return (
    <div className="card" data-testid="annex-separators">
      <style>{SEPARATOR_CSS}</style>
      <div className="section-title" style={{ marginBottom: 4 }}>Annex separators</div>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 14 }}>
        The divider page in front of each annex. Pick this firm&apos;s design and list its annexes.
      </div>

      <div role="radiogroup" aria-label="Separator design" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))', justifyItems: 'center', gap: 12, marginBottom: 18 }}>
        {THEME_KEYS.map(k => (
          <button key={k} type="button" role="radio" aria-checked={theme === k} disabled={!canEdit} onClick={() => setTheme(k)}
            style={{ border: theme === k ? '2px solid var(--text)' : '2px solid transparent', borderRadius: 8, background: 'none', padding: 4, cursor: canEdit ? 'pointer' : 'default', textAlign: 'center', font: 'inherit' }}>
            <Thumb themeKey={k} firm={firm} />
            <div style={{ fontSize: 12, marginTop: 4, fontWeight: theme === k ? 600 : 400 }}>{SEPARATOR_THEMES[k].label}</div>
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
        <label className="tw-hint" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>Wording
          <Select className="tw-in" style={{ display: 'block', width: 'auto' }} aria-label="Annex wording" value={style} disabled={!canEdit} onChange={e => setStyle(e.target.value)}>
            {Object.entries(LABEL_STYLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></label>
        <label className="tw-hint" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>Numbering
          <Select className="tw-in" style={{ display: 'block', width: 'auto' }} aria-label="Annex numbering" value={numbering} disabled={!canEdit} onChange={e => setNumbering(e.target.value)}>
            {Object.entries(NUMBERINGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></label>
        {LABEL_STYLES[style].to && <label className="tw-hint" style={{ flex: 1, minWidth: 220 }}>“to …” line (the assignment)
          <input className="tw-in" style={{ display: 'block', width: '100%' }} value={assignment} placeholder="EOI for the assignment name" onChange={e => setAssignment(e.target.value)} /></label>}
      </div>
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 10 }}>
        <label className="tw-hint" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={showFirm} disabled={!canEdit} onChange={e => setShowFirm(e.target.checked)} /> Show the firm name</label>
        <label className="tw-hint" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={showAssignment} disabled={!canEdit} onChange={e => setShowAssignment(e.target.checked)} /> Show the assignment name</label>
      </div>
      <label className="tw-hint" htmlFor="annex-titles" style={{ display: 'block', marginBottom: 4 }}>Annexes, one per line, in order. Start a line with “-” for a sub-annex (3.1, 3.2 …)</label>
      <textarea id="annex-titles" className="tw-in" rows={8} style={{ width: '100%' }} value={text} disabled={!canEdit} onChange={e => setText(e.target.value)} />
      <label className="tw-hint" htmlFor="annex-tender" style={{ display: 'block', margin: '10px 0 4px' }}>Assignment name under the firm name (optional, for example “15 days Skill Development Training”)</label>
      <input id="annex-tender" className="tw-in" style={{ width: '100%' }} value={tender} onChange={e => setTender(e.target.value)} />

      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Btn className="btn btn-secondary btn-sm" disabled={busy || !titles.length} onClick={pdf}>Print / PDF</Btn>
        <Btn className="btn btn-secondary btn-sm" disabled={busy || !titles.length} onClick={word}>Word</Btn>
        {canEdit && <Btn className="btn btn-primary btn-sm" disabled={busy} onClick={save}>Save design</Btn>}
        {canEdit && text.trim() !== DEFAULT_ANNEXES.join('\n') && <button type="button" className="tw-link" onClick={() => setText(DEFAULT_ANNEXES.join('\n'))}>Use the standard list</button>}
        {msg && <span className="tw-hint" role="status">{msg}</span>}
      </div>
    </div>
  );
}
