import { useEffect, useState } from 'react';
import { saveAs } from 'file-saver';
import { Btn } from '../../md.jsx';
import Select from '../ui/Select.jsx';
import { api, normInst } from '../../utils/api.js';
import { SEPARATOR_THEMES, THEME_KEYS, SEPARATOR_CSS, LABEL_STYLES, NUMBERINGS, annexTitles, sheetsFor, separatorsPrintHTML } from '../../utils/separators.js';
import { buildSeparatorsDocx } from '../../utils/separatorsDocx.js';
import { openPendingWindow, showHtml, printWhenReady } from '../../utils/safeWindow.js';
import { Thumb } from '../institute/AnnexSeparatorsCard.jsx';

/**
 * Annex separator sheets for one bidder: the lead firm's design and annex list to start from,
 * changeable here for this tender without touching the firm's own saved choice.
 */
export default function TenderSeparators({ bidder, lead, tender, token }) {
  const [theme, setTheme] = useState('minimal');
  const [text, setText] = useState(annexTitles([]).join('\n'));
  const [msg, setMsg] = useState('');
  const [style, setStyle] = useState('annex');
  const [numbering, setNumbering] = useState('num');
  const [assignment, setAssignment] = useState(`${tender?.stage || 'EOI'} for “${tender?.title || ''}”`);
  const [showFirm, setShowFirm] = useState(true);
  const [showAssignment, setShowAssignment] = useState(true);
  const [saved, setSaved] = useState(false);
  const opts = { style, numbering, showFirm, showAssignment };
  // A joint venture's sheets name every partner, lead first.
  const firms = (bidder.firms || []).slice().sort((a, b) => (b === lead) - (a === lead));
  const firm = firms.length > 1 ? `${firms.map(f => f.name).join(' & ')} (Joint Venture)` : (lead?.name || bidder.display_name);

  useEffect(() => {
    let live = true;
    const mine = bidder.separators;
    if (mine?.theme) {
      setTheme(mine.theme); setStyle(mine.style || 'annex'); setNumbering(mine.numbering || 'num');
      setText(annexTitles(mine.titles).join('\n')); if (mine.assignment) setAssignment(mine.assignment);
      setShowFirm(mine.showFirm !== false); setShowAssignment(mine.showAssignment !== false); setSaved(true);
      return undefined;
    }
    if (!lead?.institute_id) return undefined;
    api('GET', `/institutes/${lead.institute_id}`, null, token).then(r => {
      if (!live) return;
      const f = normInst(r);
      if (f.separatorTheme) setTheme(f.separatorTheme);
      if (f.separatorOpts?.style) setStyle(f.separatorOpts.style);
      if (f.separatorOpts?.numbering) setNumbering(f.separatorOpts.numbering);
      setShowFirm(f.separatorOpts?.showFirm !== false); setShowAssignment(f.separatorOpts?.showAssignment !== false);
      setText(annexTitles(f.separatorTitles).join('\n'));
    }).catch(() => {});
    return () => { live = false; };
  }, [lead?.institute_id, token, bidder.id]);

  const titles = text.split('\n').map(t => t.trim()).filter(Boolean);
  const line = tender?.title || '';
  const pdf = () => {
    const w = openPendingWindow(); if (!w) { setMsg('Allow pop-ups to get the PDF.'); return; }
    showHtml(w, separatorsPrintHTML(sheetsFor(theme, titles, firm, line, opts, assignment), `Annex separators - ${bidder.display_name}`)); printWhenReady(w);
  };
  const save = async () => {
    setMsg('');
    try {
      const body = { theme, style, numbering, titles, assignment, showFirm, showAssignment };
      await api('PUT', `/tenders/${tender.id}/bidders/${bidder.id}/separators`, body, token);
      Object.assign(bidder, { separators: body });   // so it is still there when the step is reopened
      setSaved(true);
      // The finished design is also the lead firm's standard, so the next tender starts from it.
      let kept = false;
      if (lead?.institute_id) { try { await api('PUT', `/institutes/${lead.institute_id}/separators`, body, token); kept = true; } catch { /* not assigned to the firm */ } }
      setMsg(kept ? `Saved with this bidder’s ${tender?.stage || 'EOI'}, and kept as ${lead?.acronym || lead?.name}’s standard design.` : `Saved with this bidder’s ${tender?.stage || 'EOI'}.`);
    } catch (e) { setMsg(e.message || 'Could not save.'); }
  };
  const word = async () => {
    try { saveAs(await buildSeparatorsDocx({ theme, titles, firm, tender: line, opts, assignment }), `Annex separators - ${bidder.display_name}.docx`.replace(/[\\/:*?"<>|]/g, '_')); }
    catch (e) { setMsg(e.message || 'Could not build the Word file.'); }
  };

  return (
    <details className="tw-sep" style={{ marginTop: 14 }}>
      <style>{SEPARATOR_CSS}</style>
      <summary style={{ cursor: 'pointer', fontWeight: 500 }}>Annex separators <span className="tw-hint">· the divider page in front of each annex</span></summary>
      <div style={{ marginTop: 10 }}>
        <div role="radiogroup" aria-label="Separator design" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          {THEME_KEYS.map(k => (
            <button key={k} type="button" role="radio" aria-checked={theme === k} onClick={() => setTheme(k)}
              style={{ border: theme === k ? '2px solid var(--text)' : '2px solid transparent', borderRadius: 8, background: 'none', padding: 3, cursor: 'pointer', textAlign: 'center', font: 'inherit' }}>
              <Thumb themeKey={k} firm={firm} />
              <div style={{ fontSize: 11, marginTop: 3, fontWeight: theme === k ? 600 : 400 }}>{SEPARATOR_THEMES[k].label}</div>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
          <label className="tw-hint">Wording
            <Select className="tw-in" style={{ display: 'block', width: 'auto' }} aria-label="Annex wording" value={style} onChange={e => setStyle(e.target.value)}>
              {Object.entries(LABEL_STYLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></label>
          <label className="tw-hint">Numbering
            <Select className="tw-in" style={{ display: 'block', width: 'auto' }} aria-label="Annex numbering" value={numbering} onChange={e => setNumbering(e.target.value)}>
              {Object.entries(NUMBERINGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></label>
          {LABEL_STYLES[style].to && <label className="tw-hint" style={{ flex: 1, minWidth: 220 }}>“to …” line
            <input className="tw-in" style={{ display: 'block', width: '100%' }} value={assignment} onChange={e => setAssignment(e.target.value)} /></label>}
        </div>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 10 }}>
          <label className="tw-hint" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={showFirm} onChange={e => setShowFirm(e.target.checked)} /> Show the firm name{(bidder.firms || []).length > 1 ? 's' : ''}</label>
          <label className="tw-hint" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={showAssignment} onChange={e => setShowAssignment(e.target.checked)} /> Show the assignment name</label>
        </div>
        <label className="tw-hint" htmlFor={`annex-${bidder.id}`} style={{ display: 'block', marginBottom: 4 }}>
          Annexes for this tender, one per line; start a line with “-” for a sub-annex (3.1, 3.2). Starts from {lead?.acronym || lead?.name || 'the lead firm'}&apos;s list; the firm&apos;s own list is not changed.</label>
        <textarea id={`annex-${bidder.id}`} className="tw-in" rows={8} style={{ width: '100%' }} value={text} onChange={e => setText(e.target.value)} />
        <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <Btn className="btn btn-secondary btn-sm" disabled={!titles.length} onClick={pdf}>Print / PDF</Btn>
          <Btn className="btn btn-secondary btn-sm" disabled={!titles.length} onClick={word}>Word</Btn>
          <Btn className="btn btn-primary btn-sm" disabled={!titles.length} onClick={save}>Save with this bidder</Btn>
          {saved && !msg && <span className="tw-hint">Saved with this bidder.</span>}
          {msg && <span className="tw-hint" role="status">{msg}</span>}
        </div>
      </div>
    </details>
  );
}
