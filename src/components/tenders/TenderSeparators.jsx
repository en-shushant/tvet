import { useEffect, useState } from 'react';
import { saveAs } from 'file-saver';
import { Btn } from '../../md.jsx';
import Select from '../ui/Select.jsx';
import { api, normInst } from '../../utils/api.js';
import { SEPARATOR_THEMES, THEME_KEYS, SEPARATOR_CSS, LABEL_STYLES, NUMBERINGS, annexTitles, sheetsFor, separatorsPrintHTML, annexItems, separatorHTML, labelFor, shown } from '../../utils/separators.js';
import { buildSeparatorsDocx } from '../../utils/separatorsDocx.js';
import { openPendingWindow, showHtml, printWhenReady } from '../../utils/safeWindow.js';
import AnnexList from '../AnnexList.jsx';
import { filled } from '../../utils/annexRows.js';
import { Thumb } from '../institute/AnnexSeparatorsCard.jsx';

/**
 * Annex separator sheets for one bidder: the lead firm's design and annex list to start from,
 * changeable here for this tender without touching the firm's own saved choice.
 */
export default function TenderSeparators({ bidder, lead, tender, token, collapsed, checklist = [] }) {
  const [theme, setTheme] = useState('minimal');
  const [list, setList] = useState(annexTitles([]));
  const [load, setLoad] = useState('loading');   // loading | ready | failed
  const [retry, setRetry] = useState(0);
  const [base, setBase] = useState(null);        // what is on the server, to tell unsaved edits
  const [asStandard, setAsStandard] = useState(false);
  const [msg, setMsg] = useState('');
  const [style, setStyle] = useState('annex');
  const [numbering, setNumbering] = useState('num');
  const [assignment, setAssignment] = useState(`${tender?.stage || 'EOI'} for “${tender?.title || ''}”`);
  const [showFirm, setShowFirm] = useState(true);
  const [showAssignment, setShowAssignment] = useState(true);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [row, setRow] = useState(0);        // the list row the preview shows
  const [open, setOpen] = useState(!collapsed);
  const opts = { style, numbering, showFirm, showAssignment };
  // A joint venture's sheets name every partner, lead first.
  const firms = (bidder.firms || []).slice().sort((a, b) => (b === lead) - (a === lead));
  const firm = firms.length > 1 ? `${firms.map(f => f.name).join(' & ')} (Joint Venture)` : (lead?.name || bidder.display_name);

  useEffect(() => {
    let live = true;
    const mine = bidder.separators;
    if (mine?.theme) {
      setTheme(mine.theme); setStyle(mine.style || 'annex'); setNumbering(mine.numbering || 'num');
      setList(annexTitles(mine.titles)); if (mine.assignment) setAssignment(mine.assignment);
      setShowFirm(mine.showFirm !== false); setShowAssignment(mine.showAssignment !== false); setSaved(true); setLoad('ready');
      return undefined;
    }
    if (!lead?.institute_id) { setLoad('ready'); return undefined; }
    setLoad('loading');
    api('GET', `/institutes/${lead.institute_id}`, null, token).then(r => {
      if (!live) return;
      const f = normInst(r);
      if (f.separatorTheme) setTheme(f.separatorTheme);
      if (f.separatorOpts?.style) setStyle(f.separatorOpts.style);
      if (f.separatorOpts?.numbering) setNumbering(f.separatorOpts.numbering);
      setShowFirm(f.separatorOpts?.showFirm !== false); setShowAssignment(f.separatorOpts?.showAssignment !== false);
      setList(annexTitles(f.separatorTitles)); setLoad('ready');
    }).catch(() => { if (live) setLoad('failed'); });
    return () => { live = false; };
  }, [lead?.institute_id, token, bidder.id, retry]);

  const titles = filled(list);
  const current = JSON.stringify({ theme, style, numbering, titles, assignment, showFirm, showAssignment });
  useEffect(() => { if (load === 'ready' && base === null) setBase(current); }, [load, base, current]);
  const dirty = base !== null && base !== current;
  useEffect(() => { if (dirty) setMsg(''); }, [current]);
  const line = tender?.title || '';
  const pdf = () => {
    const w = openPendingWindow(); if (!w) { setMsg('Allow pop-ups to get the PDF.'); return; }
    showHtml(w, separatorsPrintHTML(sheetsFor(theme, titles, firm, line, opts, assignment), `Annex separators - ${bidder.display_name}`)); printWhenReady(w);
  };
  const save = async () => {
    setMsg(''); setFailed(false); setBusy(true);
    try {
      const body = { theme, style, numbering, titles, assignment, showFirm, showAssignment };
      await api('PUT', `/tenders/${tender.id}/bidders/${bidder.id}/separators`, body, token);
      Object.assign(bidder, { separators: body });   // so it is still there when the step is reopened
      setSaved(true); setBase(current);
      const done = `Saved with this bidder’s ${tender?.stage || 'EOI'}.`;
      // Only when asked: the firm's standard is shared by its other tenders.
      if (asStandard && lead?.institute_id) {
        try { await api('PUT', `/institutes/${lead.institute_id}/separators`, body, token); setAsStandard(false); setMsg(`${done} Also kept as ${lead?.acronym || lead?.name}’s standard.`); }
        catch (e) { setFailed(true); setMsg(`${done} The firm’s standard was not changed${e.status === 403 ? ': you are not assigned to that firm' : ''}.`); }
      } else setMsg(done);
    } catch (e) {
      setFailed(true);
      setMsg(e.status >= 500 ? 'Could not save. Your choices are still on screen; try again.' : (e.message || 'Could not save.'));
    } finally { setBusy(false); }
  };
  const word = async () => {
    try { saveAs(await buildSeparatorsDocx({ theme, titles, firm, tender: line, opts, assignment }), `Annex separators - ${bidder.display_name}.docx`.replace(/[\\/:*?"<>|]/g, '_')); }
    catch (e) { setFailed(true); setMsg(e.message || 'Could not build the Word file.'); }
  };

  // The preview is the real sheet, one annex at a time.
  const items = titles.length ? annexItems(titles, numbering) : [];
  // The preview follows the row being edited; blank rows have no page.
  // Worked out from the row on every render, so a row shows as soon as it is typed.
  const printed = list.flatMap((s, i) => (filled([s]).length ? [i] : []));
  const at = Math.max(Math.min(printed.filter(i => i <= row).length, items.length) - 1, 0);
  const sheet = () => {
    const w = shown(opts, firm, line, assignment);
    const it = items[at];
    return separatorHTML(theme, { ...labelFor(it.number, opts, w.assignment), title: it.title, firm: w.firm, tender: w.tender });
  };
  const many = (bidder.firms || []).length > 1;

  return (
    <section className="ts">
      <style>{SEPARATOR_CSS + PANEL_CSS}</style>
      <div className="ts-head">
        <div>
          <h3 className="ts-title">Annex separators</h3>
          <p className="tw-hint">The divider page in front of each annex.</p>
        </div>
        {collapsed && <Btn className="btn btn-secondary btn-sm" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Design'}</Btn>}
      </div>

      {open && <div className="ts-body">
        <div className="ts-controls">
          <h4 className="ts-sub">Design <span>{SEPARATOR_THEMES[theme]?.label}</span></h4>
          <div className="ts-designs" role="radiogroup" aria-label="Separator design">
            {THEME_KEYS.map(k => (
              <button key={k} type="button" role="radio" aria-checked={theme === k} aria-label={SEPARATOR_THEMES[k].label}
                title={SEPARATOR_THEMES[k].label} className="ts-design" onClick={() => setTheme(k)}>
                <Thumb themeKey={k} firm={firm} />
              </button>
            ))}
          </div>

          <h4 className="ts-sub">Annexes <span>{items.length}</span></h4>
          {load === 'loading' && <p className="tw-hint">Loading {lead?.acronym || lead?.name}’s list…</p>}
          {load === 'failed' && <p className="ts-error" role="alert">Could not load {lead?.acronym || lead?.name}’s annex list.{' '}
            <button type="button" className="tw-link" onClick={() => setRetry(n => n + 1)}>Try again</button></p>}
          {load === 'ready' && <AnnexList value={list} onChange={setList} numbering={numbering} checklist={checklist} onFocusRow={setRow} />}
          <p className="tw-hint">Press Enter for the next annex. You can paste a whole list.</p>

          <h4 className="ts-sub">Wording</h4>
          <div className="ts-row">
            <label className="tw-hint">Heading
              <Select className="tw-in" aria-label="Annex wording" value={style} onChange={e => setStyle(e.target.value)}>
                {Object.entries(LABEL_STYLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></label>
            <label className="tw-hint">Numbering
              <Select className="tw-in" aria-label="Annex numbering" value={numbering} onChange={e => setNumbering(e.target.value)}>
                {Object.entries(NUMBERINGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></label>
          </div>
          {LABEL_STYLES[style].to && <label className="tw-hint ts-field">“to …” line
            <input className="tw-in" value={assignment} onChange={e => setAssignment(e.target.value)} /></label>}
          <div className="ts-checks">
            <label><input type="checkbox" checked={showFirm} onChange={e => setShowFirm(e.target.checked)} /> Show the firm name{many ? 's' : ''}</label>
            <label><input type="checkbox" checked={showAssignment} onChange={e => setShowAssignment(e.target.checked)} /> Show the assignment name</label>
          </div>
        </div>

        <div className="ts-side">
          <div className="ts-sheet" aria-label="Preview">
            {items.length
              ? <div dangerouslySetInnerHTML={{ __html: sheet() }} />
              : <p className="tw-empty">Add an annex to see the page.</p>}
          </div>
          {items.length > 0 && <div className="ts-pager">
            <Btn className="btn btn-secondary btn-sm" aria-label="Previous annex" disabled={at === 0} onClick={() => setRow(printed[at - 1])}>‹</Btn>
            <span className="tw-hint">Page {at + 1} of {items.length}</span>
            <Btn className="btn btn-secondary btn-sm" aria-label="Next annex" disabled={at >= items.length - 1} onClick={() => setRow(printed[at + 1])}>›</Btn>
          </div>}
          <Btn className="btn btn-primary btn-sm" disabled={busy || load !== 'ready' || !titles.length} onClick={save}>{busy ? 'Saving…' : 'Save for this tender'}</Btn>
          {lead?.institute_id && <label className="tw-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={asStandard} onChange={e => setAsStandard(e.target.checked)} /> Also make this {lead.acronym || lead.name}’s standard</label>}
          <div className="ts-pair">
            <Btn className="btn btn-secondary btn-sm" disabled={load !== 'ready' || !titles.length} onClick={pdf}>Print / PDF</Btn>
            <Btn className="btn btn-secondary btn-sm" disabled={load !== 'ready' || !titles.length} onClick={word}>Word</Btn>
          </div>
          {!msg && (dirty ? <p className="tw-hint" role="status" style={{ color: 'var(--warning)' }}>Unsaved changes</p>
            : saved && <p className="tw-hint">Saved with this bidder.</p>)}
          {msg && <p className={failed ? 'ts-error' : 'tw-hint'} role={failed ? 'alert' : 'status'}>{msg}</p>}
        </div>
      </div>}
    </section>
  );
}

const PANEL_CSS = `
.ts{margin-top:14px}
.ts-head{display:flex;justify-content:space-between;align-items:center;gap:12px}
.ts-title{margin:0;font-size:15px;font-weight:600;color:var(--text)}
.ts-head p{margin:2px 0 0}
.ts-body{display:flex;flex-wrap:wrap;gap:28px;align-items:flex-start;margin-top:14px}
.ts-controls{flex:1 1 380px;min-width:0}
.ts-side{flex:0 0 300px;position:sticky;top:12px;display:flex;flex-direction:column;gap:8px}
.ts-sub{margin:18px 0 8px;font-size:13px;font-weight:600;color:var(--text)}
.ts-sub:first-child{margin-top:0}
.ts-sub span{margin-left:6px;font-weight:400;color:var(--text3)}
.ts-designs{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px}
.ts-design{display:flex;justify-content:center;padding:3px;border:2px solid transparent;border-radius:8px;background:none;cursor:pointer}
.ts-design:hover{background:var(--primary-light)}
.ts-design[aria-checked="true"]{border-color:var(--primary);background:var(--primary-light)}
.ts-row{display:grid;grid-template-columns:2fr 1fr;gap:12px}
.ts-row label,.ts-field{display:flex;flex-direction:column;gap:4px}
.ts-field{margin-top:10px}
.ts-checks{display:flex;flex-wrap:wrap;gap:18px;margin-top:12px;font-size:13px;color:var(--text2)}
.ts-checks label{display:inline-flex;gap:6px;align-items:center}
.ts-sheet{width:300px;height:424px;overflow:hidden;background:#fff;border:1px solid var(--border);border-radius:4px;box-shadow:var(--shadow)}
.ts-sheet>div{width:210mm;height:297mm;transform:scale(.378);transform-origin:top left}
.ts-pager{display:flex;justify-content:center;align-items:center;gap:12px}
.ts-pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.ts-error{font-size:12px;color:var(--red);margin:0}
@media (max-width:760px){.ts-side{position:static;margin:0 auto}}
`;
