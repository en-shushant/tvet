import { limitClientName, MAX_OFFICE_LINES } from '../../utils/clientName.js';
import { useEffect, useMemo, useState } from 'react';
import { saveAs } from 'file-saver';
import { Btn } from '../../md.jsx';
import Select from '../ui/Select.jsx';
import { api, normInst } from '../../utils/api.js';
import { urlToDataUrl } from '../../utils/neaLetter.js';
import { FIRM_FORMATS, DEFAULT_FORMAT, FONT_PT, fontOf, sizeOfFirm, LETTER_KINDS, letterFor, lettersFor, templatize, templatizeHtml, fillTemplate, templateKey, addresseeParts, signersOf, withSignerEdits } from '../../utils/eoiLetters.js';
import { buildLetterDocx } from '../../utils/eoiLettersDocx.js';
import LetterEditor from './LetterEditor.jsx';
import { enableInlineEdit } from '../../utils/letterInlineEdit.js';
import { sanitize } from '../../utils/letterRich.js';
import { adToBS, bsToAD, BS_MONTHS_EN, BS_DATA, BS_YEARS } from '../../constants/nepali.js';
import { buildPackZip } from './packZip.js';
import { letterPrintHTML, printDocument, fitSections, paginatePreview } from '../../utils/eoiLettersPrint.js';
import { openPendingWindow, showHtml, printWhenReady } from '../../utils/safeWindow.js';
import { toast } from '../ui/Feedback.jsx';
import AdDateBox from '../ui/AdDateBox.jsx';

/**
 * The POA, declarations and ethics letters for each bidder: worded from the notice and
 * the firms, editable here, drawn in the lead firm's house style, exported to Word.
 * Edits live on this page until downloaded; the wording is a draft, never saved as approved.
 */
export default function EoiLetters({ tender, bidders, forms, token, canWrite }) {
  const [firmRows, setFirmRows] = useState({});            // institute_id -> firm with images and signatory
  const [edits, setEdits] = useState({});                  // `${bidder}:${kind}` -> { subject, body }
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dateBS, setDateBS] = useState(false);          // print the letter date in BS
  const [withSign, setWithSign] = useState(true);
  const [withStamp, setWithStamp] = useState(true);
  const [withHead, setWithHead] = useState(true);
  const [showFields, setShowFields] = useState(false);          // preview shows {who}, {tender}… instead of this bid's values
  const [skip, setSkip] = useState({});                     // letters ticked off the list: left out of 'All as PDF' and the zip
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pageCount, setPageCount] = useState({});          // pages each letter needs once fitted to its letterhead
  const [, bump] = useState(0);                            // the approved wording lives on the bidder object

  const ids = useMemo(() => [...new Set(bidders.flatMap(b => (b.firms || []).map(f => f.institute_id)))], [bidders]);
  useEffect(() => {
    let live = true;
    (async () => {
      const got = {};
      for (const id of ids) {
        if (firmRows[id]) { got[id] = firmRows[id]; continue; }
        try {
          const r = normInst(await api('GET', `/institutes/${id}`, null, token));
          const [letterhead, sign, stamp] = await Promise.all([urlToDataUrl(r.letterhead), urlToDataUrl(r.sign), urlToDataUrl(r.stamp)]);
          got[id] = { id, address: r.address, name: r.name, acronym: r.acronym, signatory: r.contactPerson, designation: r.contactDesignation, letterFormat: r.letterFormat, letterTemplates: r.letterTemplates, poaGrantors: r.poaGrantors, letterFont: r.letterFont, letterSize: r.letterSize, letterTopMargin: r.letterTopMargin, letterBottomPadding: r.letterBottomPadding, letterLrPadding: r.letterLrPadding, letterhead, sign, stamp };
        } catch { got[id] = { id, name: '', acronym: '' }; }
      }
      if (live) setFirmRows(got);
    })();
    return () => { live = false; };
  }, [ids.join(',')]);

  // The bidder's own Bid settings win over the firm's defaults: a signatory set for this bid (single firm only),
  // and the letter date, which starts from the saved one.
  const firmsOf = (b) => (b.firms || []).map(f => {
    const row = { ...(firmRows[f.institute_id] || {}), name: firmRows[f.institute_id]?.name || f.name, acronym: firmRows[f.institute_id]?.acronym || f.acronym };
    const set = b.settings || {};
    if ((b.firms || []).length === 1) {
      if (set.signatory) row.signatory = set.signatory;
      if (set.designation) row.designation = set.designation;
    }
    return row;
  });
  const savedLetterDate = bidders.find(b => b.settings?.letterDate)?.settings.letterDate;
  useEffect(() => { if (savedLetterDate) setDate(savedLetterDate); }, [savedLetterDate]);
  const savedOf = (b, kind) => b.settings?.letters?.[kind];
  const textOf = (b, kind) => edits[`${b.id}:${kind}`] || (savedOf(b, kind) ? (({ subject, body, to, date, signers, subjectAlign, subjectColor }) => ({ subject, body, to, date, signers, subjectAlign, subjectColor }))(savedOf(b, kind)) : letterFor(kind, tender, firmsOf(b)));
  const approve = async (b, kind) => {
    setBusy(true); setErr('');
    try {
      const t = textOf(b, kind);
      const r = await api('PUT', `/tenders/${tender.id}/bidders/${b.id}/letters/${kind}`, t, token);
      b.settings = r.settings;
      setEdits(x => { const n = { ...x }; delete n[`${b.id}:${kind}`]; return n; });
      bump(n => n + 1);
      await keepAsStandard(b, kind, t);
    } catch (e) { setErr(e.message || 'Could not approve the letter.'); } finally { setBusy(false); }
  };
  /**
   * An approved wording becomes that firm's standard (the lead firm's, for a joint letter): the next tender
   * starts from it, with this bid's firm, notice and date turned back into fill-ins. Who the letter is
   * addressed to, its date and its signatories belong to this bid and are not kept.
   */
  const keepAsStandard = async (b, kind, t) => {
    const firms = firmsOf(b);
    const lead = firms[0];
    if (!lead?.id) return;
    const key = templateKey(kind, firms);
    const subject = templatize(t.subject, tender, firms), body = templatize(t.body, tender, firms);
    try {
      await api('PUT', `/institutes/${lead.id}/letter-templates`, { key, subject, body }, token);
      setFirmRows(r => ({ ...r, [lead.id]: { ...r[lead.id], letterTemplates: { ...(r[lead.id]?.letterTemplates || {}), [key]: { subject, body } } } }));
      toast(`Approved, and kept as ${lead.acronym || lead.name}’s standard wording.`);
    } catch { toast('Approved for this bid. It could not be kept as the firm’s standard, because you are not assigned to that firm.'); }
  };
  const unapprove = async (b, kind) => {
    setBusy(true); setErr('');
    try {
      const r = await api('DELETE', `/tenders/${tender.id}/bidders/${b.id}/letters/${kind}`, null, token);
      b.settings = r.settings;
      setEdits(x => { const n = { ...x }; delete n[`${b.id}:${kind}`]; return n; });
      bump(n => n + 1);
    } catch (e) { setErr(e.message || 'Could not reset the letter.'); } finally { setBusy(false); }
  };
  const setFormat = async (firm, letterFormat) => {
    setFirmRows(r => ({ ...r, [firm.id]: { ...r[firm.id], letterFormat } }));
    try { await api('PUT', `/institutes/${firm.id}/letter-format`, { letter_format: letterFormat }, token); }
    catch (e) { setErr(e.message || 'Could not save that format.'); }
  };
  const setFont = async (firm, letterFont) => {
    setFirmRows(r => ({ ...r, [firm.id]: { ...r[firm.id], letterFont, letterSize: undefined } }));
    try { await api('PUT', `/institutes/${firm.id}/letter-font`, { letter_font: letterFont }, token); }
    catch (e) { setErr(e.message || 'Could not save that font.'); }
  };
  const setSize = async (firm, size) => {
    const letterSize = Number(size) || undefined;
    setFirmRows(r => ({ ...r, [firm.id]: { ...r[firm.id], letterSize } }));
    try { await api('PUT', `/institutes/${firm.id}/letter-font`, { letter_font: firm.letterFont || '', letter_size: letterSize }, token); }
    catch (e) { setErr(e.message || 'Could not save that size.'); }
  };
  const picked = (b, firms) => lettersFor(forms, firms).filter(k => !skip[`${b.id}:${k}`]);
  const fileName = (b, kind) => `${LETTER_KINDS[kind].file} - ${b.display_name}.docx`.replace(/[\\/:*?"<>|]/g, '_');
  const make = (b, kind) => buildLetterDocx({ letter: { kind, ...textOf(b, kind) }, tender, firms: firmsOf(b), date, dateBS, sign: withSign, stamp: withStamp, showHead: withHead });
  // With "Show fields" on, the preview shows the fill-ins ({who}, {tender}…) in place of their values.
  const previewText = (b, kind) => { const t = textOf(b, kind); const f = firmsOf(b);
    return showFields ? { ...t, subject: templatize(t.subject, tender, f), body: templatizeHtml(t.body, tender, f) } : t; };
  const section = (b, kind, preview = false) => letterPrintHTML({ letter: { kind, ...(preview ? previewText(b, kind) : textOf(b, kind)) }, tender, firms: firmsOf(b), date, dateBS, sign: withSign, stamp: withStamp, showHead: withHead });
  // PDF: the browser's own print, which saves as PDF; the tab opens in the click so it is not blocked.
  const pdf = (b, kinds, title) => { const w = openPendingWindow(); if (!w) { setErr('Allow pop-ups to get the PDF.'); return; } showHtml(w, printDocument(kinds.map(k => section(b, k)), title)); printWhenReady(w, 8000, fitSections); };
  const one = async (b, kind) => { setBusy(true); setErr(''); try { saveAs(await make(b, kind), fileName(b, kind)); } catch (e) { setErr(e.message || 'Could not build that letter.'); } finally { setBusy(false); } };
  const all = async (b) => {
    setBusy(true); setErr('');
    try {
      const kinds = picked(b, firmsOf(b));
      const files = [];
      for (const k of kinds) files.push({ name: fileName(b, k), blob: await make(b, k) });
      saveAs(await buildPackZip(files), `EOI letters - ${b.display_name}.zip`);
    } catch (e) { setErr(e.message || 'Could not build the letters.'); } finally { setBusy(false); }
  };

  const shown = bidders.filter(b => (b.firms || []).length && lettersFor(forms, b.firms).length);
  if (!shown.length) return null;

  return (
    <section className="tw-pack" aria-label="Letters for the EOI">
      <div className="tw-section-head" style={{ marginBottom: 8, display: 'flex', alignItems: 'center', columnGap: 18, rowGap: 8, flexWrap: 'wrap' }}>
        <span className="tw-hint" style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'nowrap', whiteSpace: 'nowrap', margin: 0 }}>Letter date
          <span className="tw-seg" role="group" aria-label="Calendar of the letter date">
            <button type="button" aria-pressed={!dateBS} onClick={() => setDateBS(false)}>AD</button>
            <button type="button" aria-pressed={dateBS} onClick={() => setDateBS(true)}>BS</button>
          </span>
          {dateBS ? <BsPicker value={date} onChange={setDate} /> : <AdDateBox ariaLabel="Letter date" value={date} onChange={setDate} />}
        </span>
        <label className="tw-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={withSign} onChange={e => setWithSign(e.target.checked)} aria-label="Include signature" /> Signature</label>
        <label className="tw-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }} title="Show {who}, {tender}, {notice}, {attorney} and {grantors} in the preview instead of their values. Typing one in the wording fills it in."><input type="checkbox" checked={showFields} onChange={e => setShowFields(e.target.checked)} aria-label="Show fields" /> Show fields</label>
        <label className="tw-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={withHead} onChange={e => setWithHead(e.target.checked)} aria-label="Show letterhead" /> Letterhead</label>
        <label className="tw-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={withStamp} onChange={e => setWithStamp(e.target.checked)} aria-label="Include stamp" /> Stamp</label>
        {shown.length === 1 && (() => { const b = shown[0]; const fs = firmsOf(b); return (<>
          <span style={{ flex: 1 }} />
          <Btn variant="tonal" disabled={busy} onClick={() => pdf(b, picked(b, fs), `EOI letters - ${b.display_name}`)}>All as PDF</Btn>
          <Btn variant="tonal" disabled={busy} onClick={() => all(b)}>Download all (zip)</Btn>
        </>); })()}
      </div>
      {err && <p className="tw-hint" role="alert" style={{ color: 'var(--red)' }}>{err}</p>}
      {shown.map(b => {
        const firms = firmsOf(b);
        return (
          <div key={b.id} className="tw-bidder" style={{ marginBottom: 12 }}>
            {shown.length > 1 && <div className="tw-bidder-head" style={{ background: 'var(--surface)', flexWrap: 'wrap', gap: 8 }}>
              <div className="tw-bidder-name" style={{ flex: 1 }}>{b.display_name}</div>
              <Btn variant="tonal" disabled={busy} onClick={() => pdf(b, picked(b, firms), `EOI letters - ${b.display_name}`)}>All as PDF</Btn>
              <Btn variant="tonal" disabled={busy} onClick={() => all(b)}>Download all (zip)</Btn>
            </div>}
            <div style={{ padding: '8px 12px' }}>
              {firms.map(f => (
                <label key={f.id || f.name} className="tw-hint" style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ minWidth: 160 }}>{firms.length === 1 && shown.length === 1 ? 'Font' : (f.acronym || f.name)}{firms.length > 1 && f === firms[0] ? ' (lead, sets the look)' : ''}</span>
                  <Select className="tw-in" style={{ width: 'auto' }} aria-label={`Font for ${f.acronym || f.name}`} disabled={!canWrite || !f.id}
                    value={f.letterFont || fontOf(f)} onChange={e => setFont(f, e.target.value)}>
                    {Object.keys(FONT_PT).map(n => <option key={n} value={n}>{n}</option>)}
                  </Select>
                  <Select className="tw-in" style={{ width: 'auto' }} aria-label={`Font size for ${f.acronym || f.name}`} disabled={!canWrite || !f.id}
                    value={String(sizeOfFirm(f))} onChange={e => setSize(f, e.target.value)}>
                    {[...new Set([9, 10, 10.5, 11, 11.5, 12, 13, 14, sizeOfFirm(f)])].sort((x, y) => x - y).map(n => <option key={n} value={n}>{n} pt</option>)}
                  </Select>
                  {!f.signatory && <span style={{ color: 'var(--amber)' }}>No signatory on the firm yet</span>}
                </label>
              ))}
              <div className="tw-hint" role="group" aria-label="Letters to include in the downloads" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', alignItems: 'center', margin: '6px 0 10px' }}>
                <span>Include</span>
                {lettersFor(forms, firms).map(k => <label key={k} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>
                  <input type="checkbox" checked={!skip[`${b.id}:${k}`]} onChange={e => setSkip(x => ({ ...x, [`${b.id}:${k}`]: !e.target.checked }))} /> {LETTER_KINDS[k].name}</label>)}
              </div>
              {lettersFor(forms, firms).map((kind, i) => {
                const t = textOf(b, kind);
                const edited = !!edits[`${b.id}:${kind}`];
                const saved = savedOf(b, kind);
                const setT = (patch) => setEdits(x => ({ ...x, [`${b.id}:${kind}`]: { ...t, ...patch } }));
                return (
                  <details key={kind} open={i === 0} className="lt-card">
                    <summary><span className="lt-name">{LETTER_KINDS[kind].name}</span>{edited ? <span className="lt-chip is-warn">Not approved yet</span> : saved ? <span className="lt-chip is-ok">Approved · {new Date(saved.approvedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span> : null}</summary>
                    <div className="lt-body">
                      <div className="lt-edit">
                        <label className="lt-label" htmlFor={`lt-s-${b.id}-${kind}`}>Subject</label>
                        <input id={`lt-s-${b.id}-${kind}`} className="tw-in" style={{ width: '100%' }} aria-label={`Subject of ${LETTER_KINDS[kind].name}`}
                          value={t.subject} onChange={e => setT({ subject: e.target.value })} />
                        <LetterDetails t={t} setT={setT} tender={tender} kind={kind} firms={firms} date={date} dateBS={dateBS} disabled={!canWrite} />
                        <span className="lt-label">Wording</span>
                        <LetterEditor label={`Wording of ${LETTER_KINDS[kind].name}`} disabled={!canWrite} value={t.body} onChange={html => setT({ body: html })} />
                        <div className="lt-actions">
                          <Btn variant="tonal" disabled={busy} onClick={() => one(b, kind)}>Download Word</Btn>
                          <Btn variant="tonal" disabled={busy} onClick={() => pdf(b, [kind], `${LETTER_KINDS[kind].name} - ${b.display_name}`)}>PDF</Btn>
                          {canWrite && (!saved || edited) && <Btn disabled={busy} onClick={() => approve(b, kind)}>{saved ? 'Approve changes' : 'Approve'}</Btn>}
                          {canWrite && (saved || edited) && <Btn variant="text" disabled={busy} onClick={() => unapprove(b, kind)}>{saved ? 'Back to the draft wording' : 'Discard changes'}</Btn>}
                        </div>
                      </div>
                      <div className="lt-page" style={{ height: 790 * (pageCount[`${b.id}:${kind}`] || 1) }}>
                        <iframe title={`Preview of ${LETTER_KINDS[kind].name}`} srcDoc={printDocument([section(b, kind, true)], LETTER_KINDS[kind].name)}
                          onLoad={e => {
                            const d = e.target.contentDocument; if (!d) return;
                            const n = (fitSections(d), paginatePreview(d)); setPageCount(p => (p[`${b.id}:${kind}`] === n ? p : { ...p, [`${b.id}:${kind}`]: n }));
                            if (!canWrite) return;
                            enableInlineEdit(d, {
                              to: lines => setT({ to: lines }), subject: v => setT({ subject: fillTemplate(v, tender, firms) }), body: html => setT({ body: fillTemplate(sanitize(html), tender, firms) }),
                              signer: (i, patch) => setT({ signers: withSignerEdits(signersOf(kind, firms), t.signers).map(({ name, designation, firm, align }, j) => (j === i ? { name, designation, firm, align, ...patch } : { name, designation, firm, align })) }),
                              subjectStyle: (patch, text) => setT({ ...patch, ...(text ? { subject: fillTemplate(text, tender, firms) } : {}) }),
                            });
                          }}
                          style={{ width: 794, height: 1123 * (pageCount[`${b.id}:${kind}`] || 1), border: 0, transform: 'scale(.705)', transformOrigin: 'top left', background: '#fff' }} />
                        {(pageCount[`${b.id}:${kind}`] || 1) > 1 && <span className="lt-chip is-warn" style={{ position: 'absolute' }}>{pageCount[`${b.id}:${kind}`]} pages</span>}
                      </div>
                    </div>
                  </details>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** A BS date picked as year, month and day; the letter keeps the AD date it stands for. */
function BsPicker({ value, onChange }) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  const bs = m ? adToBS(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))) : adToBS(new Date());
  const days = (BS_DATA[bs.y] || [])[bs.m - 1] || 30;
  const set = (y, mo, d) => onChange(bsToAD(y, mo, Math.min(d, (BS_DATA[y] || [])[mo - 1] || 30)));
  return (
    <span style={{ display: 'inline-flex', gap: 4 }}>
      <Select className="tw-in" style={{ width: 'auto' }} aria-label="BS year" value={bs.y} onChange={e => set(+e.target.value, bs.m, bs.d)}>
        {BS_YEARS.filter(y => y >= 2075 && y <= 2095).map(y => <option key={y} value={y}>{y}</option>)}
      </Select>
      <Select className="tw-in" style={{ width: 'auto' }} aria-label="BS month" value={bs.m} onChange={e => set(bs.y, +e.target.value, bs.d)}>
        {BS_MONTHS_EN.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
      </Select>
      <Select className="tw-in" style={{ width: 'auto' }} aria-label="BS day" value={bs.d} onChange={e => set(bs.y, bs.m, +e.target.value)}>
        {Array.from({ length: days }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
      </Select>
    </span>
  );
}

/**
 * What a letter says beside its wording, each editable for this letter alone: who it is addressed to (name or
 * title, office, address), its date, and who signs for each firm. Left alone, they follow the notice, the Letter
 * date above and the firms; once changed they travel with the letter when it is approved.
 */
function LetterDetails({ t, setT, tender, kind, firms, date, dateBS, disabled }) {
  const base = addresseeParts(tender);
  const to = [0, 1, 2].map(i => (Array.isArray(t.to) && t.to.length ? (t.to[i] ?? '') : base[i]));
  const setTo = (i, v) => { const n = [...to]; n[i] = v; setT({ to: n }); };
  const signers = withSignerEdits(signersOf(kind, firms), t.signers);
  const setSigner = (i, patch) => {
    const n = signers.map(s => ({ name: s.name || '', designation: s.designation || '' }));
    n[i] = { ...n[i], ...patch };
    setT({ signers: n });
  };
  const shownDate = t.date || date;
  const field = (label, value, onChange, ph) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
      <span className="lt-label">{label}</span>
      <input className="tw-in" style={{ width: '100%' }} value={value || ''} placeholder={ph} disabled={disabled} onChange={e => onChange(e.target.value)} aria-label={label} />
    </label>
  );
  return (
    <details className="lt-details">
      <summary className="lt-label" style={{ cursor: 'pointer' }}>Addressed to, date and signatories</summary>
      <div style={{ display: 'grid', gap: 8, margin: '8px 0' }}>
        {field('To: name or title', to[0], v => setTo(0, v), 'The Project Director')}
        <label style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span className="lt-label">To: client or office (one line each)</span>
          <textarea className="tw-in" rows={Math.max(1, String(to[1] || '').split('\n').length)} style={{ width: '100%', resize: 'vertical' }} value={to[1] || ''} placeholder="Client name" disabled={disabled} onChange={e => setTo(1, limitClientName(e.target.value, MAX_OFFICE_LINES))} aria-label="To: client or office" />
        </label>
        {field('To: address', to[2], v => setTo(2, v), 'Office address')}
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="lt-label">Date of this letter</span>
          {dateBS ? <BsPicker value={shownDate} onChange={v => setT({ date: v })} />
            : <AdDateBox ariaLabel="Date of this letter" value={shownDate || ''} disabled={disabled} onChange={v => setT({ date: v })} />}
          {t.date && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setT({ date: '' })}>Use the common date</button>}
        </div>
        {signers.map((s, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {field(`Signatory${signers.length > 1 ? ` for ${s.firm}` : ''}`, s.name, v => setSigner(i, { name: v }), 'Name')}
            {field('Designation', s.designation, v => setSigner(i, { designation: v }), 'Designation')}
          </div>
        ))}
      </div>
    </details>
  );
}
