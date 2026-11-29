/** "Bachelor in education, OR any Bachelor and NSTB Level 1": an alternative can need several groups at once. */
import { describe, it, expect } from 'vitest';
import { checkAgainstPosition, describeAccepted, groupsOf } from '../src/utils/hrFit.js';

const post = {
  occupation_id: 5,
  education_options: [
    { any: [{ ladder: 'general', level: 'Bachelor', related: true }], min_years: null },
    { any: [{ ladder: 'general', level: 'Bachelor', related: false }],
      and: [[{ ladder: 'vocational', level: 'Level 1', related: false }]], min_years: null },
  ],
};
const bachelor = { stream: 'General', kind: 'Academic', education_level: 'Bachelor', passed_year: '2070' };
const nstb1 = { stream: 'Vocational', kind: 'Academic', level: 'Level 1', passed_year: '2075' };

describe('nested qualification', () => {
  it('reads as one line', () => {
    expect(describeAccepted(post)).toMatch(/ and NSTB .*— OR —|— OR —.* and NSTB/);
  });
  it('lists every group of an alternative', () => {
    expect(groupsOf(post.education_options[1])).toHaveLength(2);
    expect(groupsOf({ any: [{ a: 1 }] })).toHaveLength(1);
  });
  it('needs both parts of the second alternative', () => {
    expect(checkAgainstPosition({ qualifications: [bachelor] }, post).ok).toBe(false);
    expect(checkAgainstPosition({ qualifications: [nstb1] }, post).ok).toBe(false);
    expect(checkAgainstPosition({ qualifications: [bachelor, nstb1] }, post).ok).toBe(true);
  });
});
