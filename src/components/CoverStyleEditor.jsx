import { useMemo } from 'react';
import { MdTextField, MdToggle } from '../md.jsx';
import { coverThemeOf, coverSvg, COVER_LAYOUTS, COVER_PALETTES, COVER_FONTS } from '../reports/coverDesign.js';
import { coverModel, coverDocument } from '../reports/coverPage.js';
import { GON_LOGO } from '../utils/api.js';

const SAMPLE = {
  title: 'Vocational Skill Development Training for Nepali Youths',
  reference: 'NYC-2082/083-VSDT-01', stage: 'EOI',
  submissionDate: '10 April 2026', submissionTime: '12:00',
  client: { fullName: 'National Youth Council', address: 'Sanothimi, Bhaktapur', gon: true, logo: GON_LOGO },
};

const chip = (on) => ({
  cursor: 'pointer', background: 'var(--bg)', fontFamily: 'var(--font)', padding: 6, textAlign: 'center',
  border: `2px solid ${on ? 'var(--primary, #1d4ed8)' : 'var(--border)'}`, borderRadius: 8,
});

/**
 * How this firm's cover pages look. Left alone, the look is automatic and
 * unique to the firm; any part can be pinned. The preview is the real cover.
 */
export default function CoverStyleEditor({ institute, value, onChange }) {
  const style = value && typeof value === 'object' ? value : {};
  const inst = useMemo(() => ({ ...institute, coverStyle: style }), [institute, style]);
  const theme = coverThemeOf(inst);
  const auto = coverThemeOf({ ...institute, coverStyle: null });

  const set = (patch) => {
    const next = { ...style, ...patch };
    for (const k of Object.keys(next)) if (next[k] === '' || next[k] === undefined || next[k] === null) delete next[k];
    onChange(Object.keys(next).length ? next : null);
  };

  const doc = useMemo(
    () => coverDocument(coverModel([{ inst }], { tender: SAMPLE })),
    [inst]);

  return (
    <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'flex-start' }}>
      <div style={{ flex: '1 1 340px', minWidth: 300 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.4px', marginBottom: 6 }}>Layout</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={{ ...chip(!style.layout), width: 76 }} onClick={() => set({ layout: '' })} aria-pressed={!style.layout}>
            <div style={{ fontSize: 12, fontWeight: 600, padding: '18px 0' }}>Automatic</div>
            <div style={{ fontSize: 10, color: 'var(--text3)' }}>{COVER_LAYOUTS.find(l => l.id === auto.layout)?.label}</div>
          </button>
          {COVER_LAYOUTS.map(l => (
            <button key={l.id} type="button" style={{ ...chip(style.layout === l.id), width: 76 }} onClick={() => set({ layout: l.id })} aria-pressed={style.layout === l.id}>
              <div style={{ width: 52, height: 74, margin: '0 auto', border: '1px solid var(--border)' }}
                dangerouslySetInnerHTML={{ __html: coverSvg({ ...theme, layout: l.id, watermark: false }).replace('<svg ', '<svg width="52" height="74" ') }} />
              <div style={{ fontSize: 10, marginTop: 4, lineHeight: 1.2 }}>{l.label}</div>
            </button>
          ))}
        </div>

        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.4px', margin: '14px 0 6px' }}>Colours</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" style={{ ...chip(!style.palette && !style.accent), padding: '6px 10px', fontSize: 12 }}
            onClick={() => set({ palette: '', accent: '' })} aria-pressed={!style.palette && !style.accent}>Automatic</button>
          {COVER_PALETTES.map(p => (
            <button key={p.id} type="button" title={p.label} aria-label={p.label} aria-pressed={style.palette === p.id && !style.accent}
              style={{ ...chip(style.palette === p.id && !style.accent), padding: 4 }} onClick={() => set({ palette: p.id, accent: '' })}>
              <span style={{ display: 'flex', width: 38, height: 22, borderRadius: 4, overflow: 'hidden' }}>
                <span style={{ flex: 1, background: p.bg }} /><span style={{ flex: 1, background: p.accent2 }} />
              </span>
            </button>
          ))}
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            Own colour
            <input type="color" value={style.accent || theme.bg} onChange={e => set({ accent: e.target.value, palette: '' })} aria-label="Own accent colour" />
          </label>
        </div>

        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.4px', margin: '14px 0 6px' }}>Typeface</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={{ ...chip(!style.font), padding: '6px 12px', fontSize: 12 }} onClick={() => set({ font: '' })} aria-pressed={!style.font}>Automatic</button>
          {COVER_FONTS.map(f => (
            <button key={f.id} type="button" style={{ ...chip(style.font === f.id), padding: '6px 12px', fontSize: 13, fontFamily: f.css }}
              onClick={() => set({ font: f.id })} aria-pressed={style.font === f.id}>{f.label}</button>
          ))}
        </div>

        <div style={{ marginTop: 14 }}>
          <MdTextField label="Tagline under the firm name (optional)" value={style.tagline || ''} onChange={e => set({ tagline: e.target.value })} />
        </div>
        <div style={{ marginTop: 10 }}>
          <MdTextField type="textarea" rows={2} label="Branch office (optional) — printed on the cover" value={style.branch || ''} onChange={e => set({ branch: e.target.value })} />
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, fontSize: 13 }}>
          <MdToggle selected={style.watermark !== false} onChange={e => set({ watermark: e.target.selected ? '' : false })} />
          Faint logo behind the text (wave, ruled, panel and plain layouts)
        </label>
        <div className="input-hint" style={{ marginTop: 8 }}>
          Left on automatic, every firm gets its own look from its identity, so two firms bidding together never match. Pin a layout, colour or typeface to keep it.
        </div>
      </div>

      <div style={{ flex: '0 0 auto' }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '.4px', marginBottom: 6 }}>Preview</div>
        <div style={{ width: 300, height: 424, border: '1px solid var(--border)', boxShadow: '0 2px 10px rgba(0,0,0,.12)', overflow: 'hidden', background: '#fff' }}>
          <iframe title="Cover page preview" srcDoc={doc} sandbox="" tabIndex={-1}
            style={{ width: 794, height: 1123, border: 0, transform: 'scale(.378)', transformOrigin: '0 0', pointerEvents: 'none' }} />
        </div>
      </div>
    </div>
  );
}
