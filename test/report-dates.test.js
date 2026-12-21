import { describe, it, expect } from 'vitest';
import { fmtDate } from '../src/reports/detailed.jsx';

describe('report dates', () => {
  it('shows a BS contract date with its own month, not as a Gregorian one', () => {
    expect(fmtDate('2081/01/21')).toBe('21 Baishakh 2081');
    expect(fmtDate('2081-02-21')).toBe('21 Jestha 2081');
  });
  it('still formats an AD date, and leaves empty or unreadable text alone', () => {
    expect(fmtDate('2024-04-13')).toMatch(/13 Apr 2024/);
    expect(fmtDate('')).toBe('—');
    expect(fmtDate('Baisakh 2081')).toBe('Baisakh 2081');
  });
});

import { formatBs, DATE_STYLES, normaliseDateStyle, setDateStyle } from '../src/utils/dateStyle.js';
describe('choosing the date format', () => {
  it('offers four styles and falls back to the month name', () => {
    expect(DATE_STYLES.map(s => s.id)).toEqual(['bs-name', 'bs-number', 'bs-nepali', 'ad']);
    expect(normaliseDateStyle('nope')).toBe('bs-name');
  });
  it('writes a BS date in each style', () => {
    expect(formatBs(2081, 1, 21, 'bs-name')).toBe('21 Baishakh 2081');
    expect(formatBs(2081, 1, 21, 'bs-number')).toBe('2081/01/21');
    expect(formatBs(2081, 1, 21, 'bs-nepali')).toBe('२१ बैशाख २०८१');
    expect(formatBs(2081, 1, 21, 'ad')).toBe('03 May 2024');
  });
  it('reports follow the saved choice', () => {
    const mem = {};
    globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
    setDateStyle('bs-number');
    expect(fmtDate('2081/01/21')).toBe('2081/01/21');
    setDateStyle('bs-name');
    expect(fmtDate('2081/01/21')).toBe('21 Baishakh 2081');
    delete globalThis.localStorage;
  });
});
