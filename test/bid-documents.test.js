import { describe, it, expect } from 'vitest';
import { groupBidDocs, BID_GROUPS } from '../src/components/tenders/BidDocuments.jsx';

describe('bid-wide firm documents', () => {
  const docs = [
    { id: 1, requirement_id: null, kind: 'experience' }, { id: 2, requirement_id: null, kind: 'nstb' },
    { id: 3, requirement_id: null, kind: 'vat_extension' }, { id: 4, requirement_id: null, kind: 'other' },
    { id: 5, requirement_id: 9, kind: 'tax_clearance' },
  ];
  it('groups by type and leaves checklist-line files out', () => {
    const g = Object.fromEntries(groupBidDocs(docs).map(x => [x.id, x.docs.map(d => d.id)]));
    expect(g.experience).toEqual([1]); expect(g.nstb).toEqual([2]); expect(g.vat).toEqual([3]);
    expect(g.other).toEqual([4]); expect(g.tax).toEqual([]);
  });
  it('covers every group the notice asks for', () => {
    expect(BID_GROUPS.map(g => g.id)).toEqual(['experience', 'nstb', 'tax', 'audit', 'ctevt', 'reg', 'vat']);
  });
});

import { inBidYears } from '../src/components/tenders/checklistStatus.js';
describe('fiscal years for the bid', () => {
  it('limits year-bound documents only', () => {
    const yrs = ['2081/82', '2080/81'];
    expect(inBidYears('experience', ['2078/79'], yrs)).toBe(false);
    expect(inBidYears('tax_clearance', ['2080/81', '2079/80'], yrs)).toBe(true);
    expect(inBidYears('nstb', ['2070/71'], yrs)).toBe(false);
    expect(inBidYears('ctevt', ['2070/71'], yrs)).toBe(true);
    expect(inBidYears('audit', [], yrs)).toBe(true);
    expect(inBidYears('audit', ['2060/61'], [])).toBe(true);
  });
});
