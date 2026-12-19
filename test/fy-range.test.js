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
describe('training duration minimum', () => {
  const exp = { occupations: [{ duration: '390' }, { duration: '' }] };
  it('matches when any occupation has at least the hours, and leaves unrecorded hours out', () => {
    expect(inDuration(exp, 'all')).toBe(true);
    expect(inDuration(exp, '160')).toBe(true);
    expect(inDuration(exp, '390')).toBe(true);
    expect(inDuration({ occupations: [{ duration: '200' }] }, '390')).toBe(false);
    expect(inDuration({ occupations: [{ duration: '200' }] }, '160')).toBe(true);
    expect(inDuration({ occupations: [{ duration: '' }] }, '160')).toBe(false);
  });
});

import { readFileSync } from 'fs';
describe('the dashboard training-hours filter', () => {
  const route = readFileSync('backend/routes/dashboard.js', 'utf8');
  const view = readFileSync('src/components/Dashboard.jsx', 'utf8');
  it('is validated as a whole number and counts an assignment when any occupation runs that long', () => {
    expect(route).toMatch(/min_hours must be a whole number/);
    expect(route).toMatch(/hx\.duration_hours >= \$\{minHours\}/);
  });
  it('is sent from the dashboard with the year window', () => {
    expect(view).toMatch(/min_hours=\$\{minHours\}/);
    expect(view).toMatch(/<FyRangeSelect label="Figures for" withDuration\/>/);
  });
});
