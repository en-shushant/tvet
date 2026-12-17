import { FY_RANGE_OPTIONS, useFyRange, DURATION_OPTIONS, useDurationRange } from '../../utils/fyRange.js';

/**
 * Segmented "last N fiscal years" control. Reads and writes the shared
 * preference, so changing it here changes every screen that honours it.
 */
export default function FyRangeSelect({ label = 'Show', withDuration = false }) {
  const { range, setRange, floor } = useFyRange();
  const { band, setBand } = useDurationRange();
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
      {withDuration && (
        <>
          <span style={{fontSize:12, color:'var(--text3)', marginLeft:8}}>Training hours</span>
          <div role="group" aria-label="Training duration" style={{display:'inline-flex', border:'1px solid var(--border)', borderRadius:8, overflow:'hidden'}}>
            {DURATION_OPTIONS.map(o => {
              const on = o.value === band;
              return (
                <button key={o.value} type="button" aria-pressed={on} onClick={() => setBand(o.value)}
                  style={{padding:'5px 10px', border:'none', cursor:'pointer', fontFamily:'var(--font)', fontSize:12,
                    fontWeight: on ? 600 : 400, background: on ? 'var(--primary)' : 'transparent',
                    color: on ? '#fff' : 'var(--text2)', borderRight:'1px solid var(--border)'}}>
                  {o.label}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
