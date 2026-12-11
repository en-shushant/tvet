import { FY_RANGE_OPTIONS, useFyRange } from '../../utils/fyRange.js';

/**
 * Segmented "last N fiscal years" control. Reads and writes the shared
 * preference, so changing it here changes every screen that honours it.
 */
export default function FyRangeSelect({ label = 'Show' }) {
  const { range, setRange, floor } = useFyRange();
  return (
    <div role="group" aria-label="Fiscal year range"
      style={{display:'inline-flex', alignItems:'center', gap:8, flexWrap:'wrap'}}>
      <span style={{fontSize:12, color:'var(--text3)'}}>{label}</span>
      <div style={{display:'inline-flex', border:'1px solid var(--border)', borderRadius:8, overflow:'hidden'}}>
        {FY_RANGE_OPTIONS.map(o => {
          const on = o.value === range;
          return (
            <button key={o.value} type="button" aria-pressed={on} onClick={() => setRange(o.value)}
              style={{padding:'5px 10px', border:'none', cursor:'pointer', fontFamily:'var(--font)', fontSize:12,
                fontWeight: on ? 600 : 400, background: on ? 'var(--primary)' : 'transparent',
                color: on ? '#fff' : 'var(--text2)', borderRight:'1px solid var(--border)'}}>
              {o.label.replace('Last ', '').replace(' FYs', 'y')}
            </button>
          );
        })}
      </div>
      {floor && <span style={{fontSize:12, color:'var(--text3)'}}>FY {floor} onwards</span>}
    </div>
  );
}
