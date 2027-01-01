import { Stepper } from '../ui/kit.jsx';

/** A bidder's page: three stages of work, and the settings that rarely change. */
export const BIDDER_STAGES = [
  { id: 'team', label: 'Team and CVs', keys: ['team', 'cvs'] },
  { id: 'forms', label: 'Forms and letters', keys: ['letters', 'doc'] },
  { id: 'review', label: 'Download', keys: ['submit'] },
  // Filled from the firm's own record; opened only to change something for this bid.
  { id: 'settings', label: 'Bid settings', keys: ['details', 'cover', 'annex'] },
];

/**
 * Stages for a bidder's steps (from bidderSteps): done when every required step in it is done,
 * with the number still to fix, and the step to open when the stage is chosen.
 */
export function groupBidderSteps(steps, current) {
  return BIDDER_STAGES.map(g => {
    const mine = g.keys.map(k => steps.find(s => s.key === k)).filter(Boolean);
    const required = mine.filter(s => !s.optional);
    const open = required.filter(s => !s.done);
    const fix = mine.filter(s => !s.optional).reduce((n, s) => n + (s.gaps?.length || 0), 0);
    const target = mine.find(s => !s.done && !s.locked && !s.optional) || mine.find(s => !s.locked) || mine[0];
    return {
      ...g, steps: mine, current: g.keys.includes(current),
      done: required.length > 0 && !open.length,
      locked: mine.length > 0 && mine.every(s => s.locked),
      sum: g.id === 'review' ? (mine[0]?.summary || '') : fix ? `${fix} to fix` : g.id === 'settings' ? 'From the firm' : 'All clear',
      target: target?.key,
    };
  });
}

/** Stage bar on top; inside the open stage, its own steps as small pills. */
export default function BidderStepBar({ steps, current, onStep, pillsOnly = false }) {
  const stages = groupBidderSteps(steps, current);
  const open = stages.find(g => g.current) || stages[0];
  return (
    <div style={{ marginBottom: 14 }}>
      {!pillsOnly && <Stepper current={open.id} onStep={(id) => { const g = stages.find(x => x.id === id); if (g?.target) onStep(g.target); }}
        steps={stages.map(g => ({ id: g.id, label: g.label, sum: g.sum, done: g.done, disabled: g.locked }))} />}
      {open.steps.length > 1 && (
        <ol className="bs-bar" aria-label={`${open.label}: steps`} style={{ marginBottom: 0 }}>
          {open.steps.map((x, i) => (
            <li key={x.key}>
              <button type="button" className={`bs-step${current === x.key ? ' is-current' : ''}${x.done && current !== x.key ? ' is-done' : ''}`}
                aria-current={current === x.key ? 'step' : undefined} disabled={!!x.locked}
                title={x.locked ? x.lockedWhy : `${x.label}: ${x.summary || ''}`} onClick={() => onStep(x.key)}>
                <span className="bs-n">{x.done && current !== x.key ? <span className="material-icons-round" style={{ fontSize: 14 }}>check</span> : i + 1}</span>
                <span className="bs-label">{x.label}</span>
                {!x.done && !x.optional && x.gaps?.length > 0 && <span className="bs-gap" aria-label={`${x.gaps.length} to fix`}>{x.gaps.length}</span>}
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
