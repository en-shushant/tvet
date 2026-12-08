import { describe, it, expect } from 'vitest';
import { bidderParts, partsDone } from '../src/components/tenders/bidderFlow.js';

const tender = { stage: 'EOI', people: [{ bidder_id: 1 }, { bidder_id: 2 }] };
const forms = [{ form_key: 'letter', enabled: true, status: 'Approved' }, { form_key: 'attorney', enabled: true, status: 'Draft' }, { form_key: 'x', enabled: false, status: 'Not started' }];

describe('a bidder’s documents flow', () => {
  it('counts each part for that bidder only', () => {
    const parts = bidderParts(tender, { id: 1, status: 'Preparing' }, [{ bidder_id: 2, kind: 'EOI' }], forms);
    expect(parts.map(p => [p.key, p.done])).toEqual([['forms', false], ['cvs', true], ['doc', false], ['pack', false]]);
    expect(parts[0].summary).toBe('1 of 2 approved');
    expect(partsDone(parts)).toBe(1);
  });
  it('is done when everything is approved, built and answered', () => {
    const ok = forms.map(f => ({ ...f, status: 'Approved' }));
    const parts = bidderParts(tender, { id: 2, status: 'Submitted' }, [{ bidder_id: 2, kind: 'EOI' }], ok);
    expect(partsDone(parts)).toBe(4);
    expect(parts[3].summary).toBe('Submitted');
  });
  it('reads the RFP on an RFP stage', () => {
    const parts = bidderParts({ stage: 'RFP', people: [] }, { id: 1 }, [{ bidder_id: 1, kind: 'EOI' }], []);
    expect(parts[2].label).toBe('RFP');
    expect(parts[2].done).toBe(false);
  });
});
