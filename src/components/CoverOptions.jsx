import { useState } from 'react';
import { COVER_KINDS, COVER_COPIES, coverModel, coverDocument, defaultKind, clientLinesOf } from '../reports/coverPage.js';

const lbl = { fontSize: 12, fontWeight: 600, color: 'var(--text2)', display: 'block', marginBottom: 4 };
const box = { width: '100%', boxSizing: 'border-box', fontFamily: 'var(--font)', fontSize: 13, padding: '7px 9px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg)', color: 'var(--text)' };

/**
 * The cover page of the complete EOI: what the document is called, what it is
 * marked, and the lines a notice adds (package, lot, trades). The look is the
 * lead firm's own — set where the firm is edited — and shown here as it will print.
 */
export default function CoverOptions({ value, onChange, firms, tender, assets }) {
  const [open, setOpen] = useState(false);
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
        <div style={{ padding: '0 14px 14px', display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 300px', display: 'grid', gap: 10, alignContent: 'start' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={include} onChange={e => set({ include: e.target.checked })} />
              Start the document with a cover page
            </label>
            {include && (<>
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
              {(tender?.trades || []).length > 0 && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input type="checkbox" checked={v.trades !== false} onChange={e => set({ trades: e.target.checked })} />
                  List the notice’s trades on the cover, named as the client names them
                </label>
              )}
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
            <div style={{ flex: '0 0 auto' }}>
              <div style={{ ...lbl, textTransform: 'uppercase', letterSpacing: '.4px', color: 'var(--text3)' }}>Preview</div>
              <div style={{ width: 300, height: 424, border: '1px solid var(--border)', boxShadow: '0 2px 10px rgba(0,0,0,.12)', overflow: 'hidden', background: '#fff' }}>
                <iframe title="Cover page preview" srcDoc={coverDocument(model)} sandbox="" tabIndex={-1}
                  style={{ width: 794, height: 1123, border: 0, transform: 'scale(.378)', transformOrigin: '0 0', pointerEvents: 'none' }} />
              </div>
              <div className="input-hint" style={{ marginTop: 6, maxWidth: 300 }}>
                The look is {model.theme.layout === 'frame' ? 'a solid-colour frame' : `the ${model.theme.layout} layout`} chosen for {firms[0]?.inst?.name || 'the lead firm'}. Change it under the firm’s “Cover page design”.
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
