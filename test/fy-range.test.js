import { describe, it, expect } from 'vitest';
import { fyFloor, inFyRange, filterByFy, normaliseRange } from '../src/utils/fyRange.js';

describe('fy range', () => {
  it('counts the anchor year as one of the N', () => {
    expect(fyFloor('5', '2082/83')).toBe('2078/79');
    expect(fyFloor('3', '2082/83')).toBe('2080/81');
    expect(fyFloor('10', '2082/83')).toBe('2073/74');
  });
  it('rolls the two-digit suffix across a century', () => {
    expect(fyFloor('3', '2100/01')).toBe('2098/99');
  });
  it('all time has no floor', () => {
    expect(fyFloor('all', '2082/83')).toBe('');
    expect(fyFloor('5', '')).toBe('');
  });
  it('filters by floor and keeps rows without a usable FY', () => {
    expect(inFyRange('2078/79', '2078/79')).toBe(true);
    expect(inFyRange('2077/78', '2078/79')).toBe(false);
    expect(inFyRange('', '2078/79')).toBe(true);
    expect(filterByFy([{ fy: '2070/71' }, { fy: '2080/81' }], r => r.fy, '2078/79')).toEqual([{ fy: '2080/81' }]);
    expect(filterByFy([{ fy: '2070/71' }], r => r.fy, '')).toHaveLength(1);
  });
  it('rejects unknown stored values', () => {
    expect(normaliseRange('99')).toBe('all');
    expect(normaliseRange('7')).toBe('7');
  });
});

import { inDuration } from '../src/utils/fyRange.js';
describe('training duration band', () => {
  const exp = { occupations: [{ duration: '390' }, { duration: '' }] };
  it('matches on any occupation and leaves unrecorded hours out', () => {
    expect(inDuration(exp, 'all')).toBe(true);
    expect(inDuration(exp, 'm')).toBe(true);
    expect(inDuration(exp, 's')).toBe(false);
    expect(inDuration(exp, 'xl')).toBe(false);
    expect(inDuration({ occupations: [{ duration: '' }] }, 'm')).toBe(false);
  });
});
