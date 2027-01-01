import { describe, it, expect } from 'vitest';
import { suggestTeam } from '../src/components/tenders/suggest.js';

const person = (id, over = {}) => ({ id, full_name: `P${id}`, qualifications: [], experience: [], eligible_occupations: [], ...over });
const post = (id, over = {}) => ({ id, title: 'Team Leader', category: 'Key expert', count: 1, ...over });
const ids = (s) => s.map(x => [x.position.id, x.person.id]);

describe('suggesting a team', () => {
  it('fills each empty place with a different person', () => {
    const got = suggestTeam({ positions: [post(1, { count: 2 }), post(2)], pool: [person(1), person(2), person(3), person(4)], rows: [], taken: new Set() });
    expect(got).toHaveLength(3);
    expect(new Set(got.map(x => x.person.id)).size).toBe(3);
  });
  it('leaves filled places, and people already on the notice, alone', () => {
    const got = suggestTeam({ positions: [post(1), post(2)], pool: [person(1), person(2), person(3)], rows: [{ person_id: 1, position_id: 1 }], taken: new Set([2]) });
    expect(ids(got)).toEqual([[2, 3]]);
  });
  it('offers someone free before someone on another live bid', () => {
    const got = suggestTeam({ positions: [post(1)], pool: [person(1), person(2)], rows: [], taken: new Set(), elsewhere: { 1: [{}] } });
    expect(ids(got)).toEqual([[1, 2]]);
  });
  it('suggests nobody who is marked not available', () => {
    expect(suggestTeam({ positions: [post(1)], pool: [person(1, { is_active: false })], rows: [], taken: new Set() })).toEqual([]);
  });
});
