import { useEffect, useMemo, useState } from 'react';
import { saveAs } from 'file-saver';
import { Btn } from '../../md.jsx';
import Select from '../ui/Select.jsx';
import { api, normInst } from '../../utils/api.js';
import { urlToDataUrl } from '../../utils/neaLetter.js';
import { FIRM_FORMATS, DEFAULT_FORMAT, LETTER_KINDS, letterFor, lettersFor } from '../../utils/eoiLetters.js';
import { buildLetterDocx } from '../../utils/eoiLettersDocx.js';
import { buildPackZip } from './packZip.js';
import { letterPrintHTML, printDocument } from '../../utils/eoiLettersPrint.js';
import { openPendingWindow, showHtml, printWhenReady } from '../../utils/safeWindow.js';

/**
 * The POA, declarations and ethics letters for each bidder: worded from the notice and
 * the firms, editable here, drawn in the lead firm's house style, exported to Word.
 * Edits live on this page until downloaded; the wording is a draft, never saved as approved.
 */
export default function EoiLetters({ tender, bidders, forms, token, canWrite }) {
  const [firmRows, setFirmRows] = useState({});            // institute_id -> firm with images and signatory
  const [edits, setEdits] = useState({});                  // `${bidder}:${kind}` -> { subject, body }
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [withSign, setWithSign] = useState(true);
  const [withStamp, setWithStamp] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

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
          got[id] = { id, name: r.name, acronym: r.acronym, signatory: r.contactPerson, designation: r.contactDesignation, letterFormat: r.letterFormat, letterTemplates: r.letterTemplates, poaGrantors: r.poaGrantors, letterFont: r.letterFont, letterTopMargin: r.letterTopMargin, letterBottomPadding: r.letterBottomPadding, letterLrPadding: r.letterLrPadding, letterhead, sign, stamp };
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
  const textOf = (b, kind) => edits[`${b.id}:${kind}`] || letterFor(kind, tender, firmsOf(b));
  const setFormat = async (firm, letterFormat) => {
    setFirmRows(r => ({ ...r, [firm.id]: { ...r[firm.id], letterFormat } }));
    try { await api('PUT', `/institutes/${firm.id}/letter-format`, { letter_format: letterFormat }, token); }
    catch (e) { setErr(e.message || 'Could not save that format.'); }
  };
  const fileName = (b, kind) => `${LETTER_KINDS[kind].file} - ${b.display_name}.docx`.replace(/[\\/:*?"<>|]/g, '_');
  const make = (b, kind) => buildLetterDocx({ letter: { kind, ...textOf(b, kind) }, tender, firms: firmsOf(b), date, sign: withSign, stamp: withStamp });
  const section = (b, kind) => letterPrintHTML({ letter: { kind, ...textOf(b, kind) }, tender, firms: firmsOf(b), date, sign: withSign, stamp: withStamp });
  // PDF: the browser's own print, which saves as PDF; the tab opens in the click so it is not blocked.
  const pdf = (b, kinds, title) => { const w = openPendingWindow(); if (!w) { setErr('Allow pop-ups to get the PDF.'); return; } showHtml(w, printDocument(kinds.map(k => section(b, k)), title)); printWhenReady(w); };
  const one = async (b, kind) => { setBusy(true); setErr(''); try { saveAs(await make(b, kind), fileName(b, kind)); } catch (e) { setErr(e.message || 'Could not build that letter.'); } finally { setBusy(false); } };
  const all = async (b) => {
    setBusy(true); setErr('');
    try {
      const kinds = lettersFor(forms, firmsOf(b));
      const files = [];
      for (const k of kinds) files.push({ name: fileName(b, k), blob: await make(b, k) });
      saveAs(await buildPackZip(files), `EOI letters - ${b.display_name}.zip`);
    } catch (e) { setErr(e.message || 'Could not build the letters.'); } finally { setBusy(false); }
  };

  const shown = bidders.filter(b => (b.firms || []).length && lettersFor(forms, b.firms).length);
  if (!shown.length) return null;

  return (
    <section className="tw-pack" aria-label="Letters for the EOI">
      <div className="tw-section-head" style={{ marginBottom: 8 }}>
        <h3 className="tw-section-title" style={{ fontWeight: 600 }}>Letters: power of attorney, declarations, ethics</h3>
        <label className="tw-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>Letter date
          <input type="date" className="tw-in" value={date} onChange={e => setDate(e.target.value)} aria-label="Letter date" />
        </label>
        <label className="tw-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={withSign} onChange={e => setWithSign(e.target.checked)} aria-label="Include signature" /> Signature</label>
        <label className="tw-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={withStamp} onChange={e => setWithStamp(e.target.checked)} aria-label="Include stamp" /> Stamp</label>
      </div>
      {err && <p className="tw-hint" role="alert" style={{ color: 'var(--red)' }}>{err}</p>}
      {shown.map(b => {
        const firms = firmsOf(b);
        return (
          <div key={b.id} className="tw-bidder" style={{ marginBottom: 12 }}>
            <div className="tw-bidder-head" style={{ background: 'var(--surface)', flexWrap: 'wrap', gap: 8 }}>
              <div className="tw-bidder-name" style={{ flex: 1 }}>{b.display_name}</div>
              <Btn variant="tonal" disabled={busy} onClick={() => pdf(b, lettersFor(forms, firms), `EOI letters - ${b.display_name}`)}>All as PDF</Btn>
              <Btn variant="tonal" disabled={busy} onClick={() => all(b)}>Download all (zip)</Btn>
            </div>
            <div style={{ padding: '8px 12px' }}>
              {firms.map(f => (
                <label key={f.id || f.name} className="tw-hint" style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ minWidth: 160 }}>{f.acronym || f.name}{firms.length > 1 && f === firms[0] ? ' (lead, sets the look)' : ''}</span>
                  <Select className="tw-in" style={{ width: 'auto' }} aria-label={`Letter format for ${f.acronym || f.name}`} disabled={!canWrite || !f.id}
                    value={f.letterFormat || DEFAULT_FORMAT} onChange={e => setFormat(f, e.target.value)}>
                    {Object.entries(FIRM_FORMATS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </Select>
                  {!f.signatory && <span style={{ color: 'var(--amber)' }}>No signatory on the firm yet</span>}
                </label>
              ))}
              {lettersFor(forms, firms).map(kind => {
                const t = textOf(b, kind);
                return (
                  <details key={kind} style={{ marginTop: 8 }}>
                    <summary style={{ cursor: 'pointer' }}>{LETTER_KINDS[kind].name}</summary>
                    <input className="tw-in" style={{ width: '100%', margin: '6px 0' }} aria-label={`Subject of ${LETTER_KINDS[kind].name}`}
                      value={t.subject} onChange={e => setEdits(x => ({ ...x, [`${b.id}:${kind}`]: { ...t, subject: e.target.value } }))} />
                    <textarea className="tw-in" rows={10} style={{ width: '100%' }} aria-label={`Wording of ${LETTER_KINDS[kind].name}`}
                      value={t.body} onChange={e => setEdits(x => ({ ...x, [`${b.id}:${kind}`]: { ...t, body: e.target.value } }))} />
                    <div style={{ marginTop: 6, display: 'flex', gap: 8 }}>
                      <Btn variant="tonal" disabled={busy} onClick={() => one(b, kind)}>Download Word</Btn>
                      <Btn variant="tonal" disabled={busy} onClick={() => pdf(b, [kind], `${LETTER_KINDS[kind].name} - ${b.display_name}`)}>PDF</Btn>
                      {edits[`${b.id}:${kind}`] && <Btn variant="text" onClick={() => setEdits(x => { const n = { ...x }; delete n[`${b.id}:${kind}`]; return n; })}>Reset wording</Btn>}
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
