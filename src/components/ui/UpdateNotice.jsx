import { useEffect, useState } from 'react';
import { isNewVersionOut } from '../../utils/newVersion.js';
import { Btn } from '../../md.jsx';

/**
 * "A new version is ready." A tab left open across a deploy keeps the old code until it is reloaded, so the app
 * asks now and then (and when the tab comes back into view) whether the server has moved on, and says so.
 * It never reloads by itself: someone may be halfway through a form.
 */
export default function UpdateNotice({ everyMs = 10 * 60 * 1000 }) {
  const [stale, setStale] = useState(false);
  const [later, setLater] = useState(false);

  useEffect(() => {
    let alive = true;
    let last = 0;
    const check = async () => {
      if (Date.now() - last < 30000) return;           // at most twice a minute, however often it is nudged
      last = Date.now();
      const out = await isNewVersionOut();
      if (alive && out) setStale(true);
    };
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    const timer = setInterval(check, everyMs);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    check();
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', check); };
  }, [everyMs]);

  if (!stale || later) return null;
  return (
    <div role="status" aria-live="polite" className="update-notice">
      <span className="material-icons-round" aria-hidden="true">autorenew</span>
      <span className="update-notice-text">A new version of TVET Track is ready.</span>
      <Btn className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>Refresh</Btn>
      <button type="button" className="update-notice-later" onClick={() => setLater(true)}>Later</button>
    </div>
  );
}
