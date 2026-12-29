import { useState } from 'react';
import { coverSvg, COVER_LAYOUTS, COVER_PALETTES, COVER_FONTS, coverThemeOf, styleOf } from '../reports/coverDesign.js';
import { COVER_KINDS, COVER_COPIES, coverModel, coverDocument, defaultKind, clientLinesOf } from '../reports/coverPage.js';

const lbl = { fontSize: 12, fontWeight: 600, color: 'var(--text2)', display: 'block', marginBottom: 4 };
const head = { fontSize: 13, fontWeight: 600, color: 'var(--text)', margin: '4px 0 8px' };
const pair = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, alignItems: 'start' };
const box = { width: '100%', boxSizing: 'border-box', fontFamily: 'var(--font)', fontSize: 13, padding: '7px 9px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg)', color: 'var(--text)' };

/**
 * The cover page of the complete EOI: what the document is called, what it is
 * marked, and the lines a notice adds (package, lot, trades). The look is the
 * lead firm's own — set where the firm is edited — and shown here as it will print.
 */
export default function CoverOptions({ value, onChange, firms, tender, assets, onKeepFirm = null, startOpen = false }) {
  const [open, setOpen] = useState(startOpen);
  const [kept, setKept] = useState('');
  const v = value || {};
  const set = (patch) => onChange({ ...v, ...patch });
  const kind = COVER_KINDS.includes(v.kind) ? v.kind : defaultKind(tender?.stage);
  const hasDeadline = !!(tender?.submissionDate || tender?.submissionTime);
  const notOpen = v.doNotOpen ?? (kind !== 'Expression of Interest');
  const include = v.include !== false;
  const opts = { tender, cover: { ...v, assets } };
  const model = firms.length ? coverModel(firms, opts) : null;
  const t = model?.theme;
  const defaultClient = clientLinesOf(tender?.client).join('\n');
  // The look: the lead firm's own, or what was picked for this bid (v.design).
  const design = v.design || {};
  const setDesign = (patch) => {
    const next = { ...design, ...patch };
    for (const k of Object.keys(next)) if (!next[k]) delete next[k];
    set({ design: Object.keys(next).length ? next : undefined });
  };
  const own = firms[0]?.inst ? coverThemeOf(firms[0].inst) : null;
  const shown = t || own;
  const chip = (on) => ({ cursor: 'pointer', background: 'var(--bg)', fontFamily: 'var(--font)', padding: 4, textAlign: 'center', border: `2px solid ${on ? 'var(--primary, #1d4ed8)' : 'var(--border)'}`, borderRadius: 8 });

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        style={{ width: '100%', background: 'none', border: 0, cursor: 'pointer', padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontFamily: 'var(--font)' }}>
        <span style={{ fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="material-icons-round" style={{ fontSize: 17 }}>auto_stories</span>
          Cover page
        </span>
        <span style={{ fontSize: 12, color: 'var(--text3)' }}>
          {include ? `${kind}${t ? ` · ${t.layout} · ${t.palette}` : ''}` : 'Left out'}
        </span>
      </button>
      {open && (
        <div style={{ padding: '0 14px 14px', display: 'flex', gap: 28, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 380px', minWidth: 0, display: 'grid', gap: 10, alignContent: 'start' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={include} onChange={e => set({ include: e.target.checked })} />
              Start the document with a cover page
            </label>
            {include && (<>
              {shown && (
                <div>
                  <div style={head}>Design</div>
                  <div role="group" aria-label="Cover page layout" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 8, marginBottom: 12 }}>
                    <button type="button" style={{ ...chip(!design.layout) }} aria-pressed={!design.layout} onClick={() => setDesign({ layout: '' })}>
                      <div style={{ fontSize: 11, fontWeight: 600, padding: '40px 0 4px' }}>Firm’s own</div>
                    </button>
                    {COVER_LAYOUTS.map(l => (
                      <button key={l.id} type="button" style={{ ...chip(design.layout === l.id) }} aria-pressed={design.layout === l.id} aria-label={l.label} title={l.label} onClick={() => setDesign({ layout: l.id })}>
                        <div style={{ width: 72, height: 102, margin: '0 auto', border: '1px solid var(--border)' }}
                          dangerouslySetInnerHTML={{ __html: coverSvg({ ...shown, layout: l.id, watermark: false }).replace('<svg ', '<svg width="72" height="102" ') }} />
                        <div style={{ fontSize: 11, marginTop: 4, lineHeight: 1.15 }}>{l.label}</div>
                      </button>
                    ))}
                  </div>
                  <div role="group" aria-label="Cover page colours" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
                    <button type="button" style={{ ...chip(!design.palette), padding: '6px 10px', fontSize: 12 }} aria-pressed={!design.palette} onClick={() => setDesign({ palette: '' })}>Firm’s own</button>
                    {COVER_PALETTES.map(p => (
                      <button key={p.id} type="button" title={p.label} aria-label={p.label} aria-pressed={design.palette === p.id} style={chip(design.palette === p.id)} onClick={() => setDesign({ palette: p.id })}>
                        <span style={{ display: 'flex', width: 34, height: 20, borderRadius: 4, overflow: 'hidden' }}><span style={{ flex: 1, background: p.bg }} /><span style={{ flex: 1, background: p.accent2 }} /></span>
                      </button>
                    ))}
                  </div>
                  <div role="group" aria-label="Cover page typeface" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" style={{ ...chip(!design.font), padding: '5px 10px', fontSize: 12 }} aria-pressed={!design.font} onClick={() => setDesign({ font: '' })}>Firm’s own</button>
                    {COVER_FONTS.map(f => (
                      <button key={f.id} type="button" style={{ ...chip(design.font === f.id), padding: '5px 10px', fontSize: 13, fontFamily: f.css }} aria-pressed={design.font === f.id} onClick={() => setDesign({ font: f.id })}>{f.label}</button>
                    ))}
                  </div>
                  {onKeepFirm && (
                    <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn-secondary btn-sm" disabled={!v.design} onClick={async () => setKept(await onKeepFirm(design))}>Keep as {firms[0]?.inst?.acronym || firms[0]?.inst?.name || 'the firm'}’s standard design</button>
                      {kept && <span className="input-hint" role="status">{kept}</span>}
                    </div>
                  )}
                </div>
              )}
              <div style={head}>What it says</div>
              <div style={pair}>
              <div>
                <label style={lbl} htmlFor="cv-kind">Document</label>
                <select id="cv-kind" style={box} value={kind} onChange={e => set({ kind: e.target.value })}>
                  {COVER_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
                </select>
              </div>
              <div>
                <label style={lbl} htmlFor="cv-copy">Marked as</label>
                <select id="cv-copy" style={box} value={v.copy || ''} onChange={e => set({ copy: e.target.value })}>
                  {COVER_COPIES.map(c => <option key={c} value={c}>{c || 'Not marked'}</option>)}
                </select>
              </div>
              </div>
              {(tender?.trades || []).length > 0 && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input type="checkbox" checked={v.trades !== false} onChange={e => set({ trades: e.target.checked })} />
                  List the notice’s trades on the cover, named as the client names them
                </label>
              )}
              <div style={pair}>
              <div>
                <label style={lbl} htmlFor="cv-lines">Package or lot lines (one line each; replaces the trade list if filled)</label>
                <textarea id="cv-lines" rows={3} style={box} value={v.lines || ''} placeholder={'Package 1: Koshi and Bagmati Provinces\nBuilding Electrician – 390 hrs'}
                  onChange={e => set({ lines: e.target.value })} />
              </div>
              <div>
                <label style={lbl} htmlFor="cv-client">Client heading (one line each)</label>
                <textarea id="cv-client" rows={3} style={box} value={v.clientLines ?? ''} placeholder={defaultClient || 'Government of Nepal\nMinistry of Youth and Sports\nNational Youth Council'}
                  onChange={e => set({ clientLines: e.target.value })} />
                <div className="input-hint" style={{ marginTop: 4 }}>Left empty, this is the client’s name and address from the tender.</div>
              </div>
              </div>
              <div>
                <label style={lbl} htmlFor="cv-date">Date shown</label>
                <input id="cv-date" style={box} value={v.date || ''} placeholder="This month, e.g. April 2026" onChange={e => set({ date: e.target.value })} />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={!!notOpen && hasDeadline} disabled={!hasDeadline} onChange={e => set({ doNotOpen: e.target.checked })} />
                “Do not open before” the submission deadline{hasDeadline ? '' : ' (the tender has no deadline set)'}
              </label>
            </>)}
          </div>
          {include && model && (
            <div style={{ flex: '0 0 auto', position: 'sticky', top: 12 }}>
              <div style={{ ...lbl, textTransform: 'uppercase', letterSpacing: '.4px', color: 'var(--text3)' }}>Preview</div>
              <div style={{ width: 300, height: 424, border: '1px solid var(--border)', boxShadow: '0 2px 10px rgba(0,0,0,.12)', overflow: 'hidden', background: '#fff' }}>
                <iframe title="Cover page preview" srcDoc={coverDocument(model)} sandbox="" tabIndex={-1}
                  style={{ width: 794, height: 1123, border: 0, transform: 'scale(.378)', transformOrigin: '0 0', pointerEvents: 'none' }} />
              </div>
              <div className="input-hint" style={{ marginTop: 6, maxWidth: 300 }}>
                {v.design ? 'The design picked for this bid.' : `The design is ${firms[0]?.inst?.name || 'the lead firm'}’s own.`}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
