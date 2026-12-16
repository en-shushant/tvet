import { describe, it, expect } from 'vitest';
import { groupBidderSteps, BIDDER_STAGES } from '../src/components/tenders/BidderStepBar.jsx';
import { BIDDER_STEPS } from '../src/components/tenders/addresses.js';

const mk = (over = {}) => BIDDER_STEPS.map(s => ({ key: s.key, label: s.label, gaps: [], done: true, ...(over[s.key] || {}) }));

describe('bidder stages', () => {
  it('cover every step of the bidder page exactly once', () => {
    expect(BIDDER_STAGES.flatMap(g => g.keys).sort()).toEqual(BIDDER_STEPS.map(s => s.key).sort());
  });
  it('is done when its required steps are, and counts what is left to fix', () => {
    const g = groupBidderSteps(mk({ team: { done: false, gaps: ['a', 'b'] }, cvs: { done: false, gaps: ['c'] } }), 'team');
    const letters = g.find(x => x.id === 'letters');
    expect(letters.done).toBe(false);
    expect(letters.sum).toBe('3 to fix');
    expect(letters.current).toBe(true);
    expect(letters.target).toBe('team');
    expect(g.find(x => x.id === 'details').done).toBe(true);
  });
  it('ignores optional steps when judging a stage, and is locked only when every step is', () => {
    const g = groupBidderSteps(mk({ cover: { optional: true, done: false }, annex: { optional: true, done: false }, review: { locked: true }, submit: { locked: true } }), 'details');
    expect(g.find(x => x.id === 'details').done).toBe(true);
    expect(g.find(x => x.id === 'review').locked).toBe(true);
  });
});
