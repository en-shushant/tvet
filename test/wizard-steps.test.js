import { describe, it, expect } from 'vitest';
import { WIZARD, wizardItems } from '../src/components/tenders/wizardSteps.js';
import { railSteps } from '../src/components/tenders/TenderWorkspace.jsx';
import { bidderSteps } from '../src/components/tenders/bidderFlow.js';

const tender = { id: 1, title: 'T', client_name_manual: 'C', submission_date: '17-03-2026', stage: 'EOI', bidders: [{ id: 5, display_name: 'A' }], positions: [], people: [], occupations: [{}] };

describe('the tender wizard', () => {
  it('is one sequence of seven steps', () => {
    expect(WIZARD.map(w => w.label)).toEqual(['Basics', 'Requirements', 'Bidders', 'Documents', 'Team and CVs', 'Forms and letters', 'Print and submit']);
  });
  it('locks the bidder steps until there is a bidder', () => {
    const items = wizardItems({ railList: railSteps({ ...tender, bidders: [] }), bSteps: null, current: { step: 1 } });
    expect(items.slice(4).every(x => x.locked)).toBe(true);
    expect(items[0].current).toBe(true);
  });
  it('shows the bidder page inside the right wizard step', () => {
    const b = tender.bidders[0];
    const bs = bidderSteps(tender, b, [], []);
    const cur = (tab) => wizardItems({ railList: railSteps(tender), bSteps: bs, current: { bTab: tab } }).find(x => x.current)?.id;
    expect(cur('team')).toBe('team'); expect(cur('cvs')).toBe('team');
    expect(cur('letters')).toBe('forms'); expect(cur('doc')).toBe('forms');
    expect(cur('review')).toBe('review'); expect(cur('submit')).toBe('review');
  });
});
