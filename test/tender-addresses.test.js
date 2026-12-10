import { describe, it, expect } from 'vitest';
import { tenderSlug, tenderPath, bidderSlugs, bidderFromKey, stepFromSlug } from '../src/components/tenders/addresses.js';

describe('names in a tender’s address', () => {
  it('uses the short name when there is one, else the start of the title', () => {
    expect(tenderPath({ id: 6, short_name: 'Assistant Tailor, Budhanilkantha', title: 'x' })).toBe('/tenders/6-assistant-tailor-budhanilkantha');
    expect(tenderSlug({ title: '15 days Skill Development Training in Assistant Tailor Occupation' })).toBe('15-days-skill-development');
    expect(tenderPath({ id: 7 })).toBe('/tenders/7');
  });
  it('names bidders and tells twins apart', () => {
    const bs = [{ id: 1, display_name: 'WLTTI' }, { id: 2, display_name: 'CHRA + IC (JV)' }, { id: 3, display_name: 'WLTTI' }];
    const m = bidderSlugs(bs);
    expect([m.get(1), m.get(2), m.get(3)]).toEqual(['wltti', 'chra-ic-jv', 'wltti-2']);
    expect(bidderFromKey(bs, 'chra-ic-jv').id).toBe(2);
    expect(bidderFromKey(bs, '3').id).toBe(3);
  });
  it('reads step names and the older numbers', () => {
    expect(stepFromSlug('notice')).toBe(1);
    expect(stepFromSlug('submit')).toBe(5);
    expect(stepFromSlug('3')).toBe(3);
    expect(stepFromSlug('nope')).toBeNull();
  });
});
