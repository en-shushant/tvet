import { describe, it, expect } from 'vitest';
import { describeDate, normaliseDateText } from '../src/components/tenders/kpis.js';

describe('notice dates', () => {
  it('reads common ways of typing a date', () => {
    expect(describeDate('')).toBe(null);
    expect(describeDate('17-03-2026')).toMatchObject({ ok: true, label: 'Tue 17 Mar 2026', bs: false });
    expect(describeDate('2026/3/17 12:00').label).toBe('Tue 17 Mar 2026');
    expect(describeDate('17.3.2026').ok).toBe(true);
    expect(describeDate('2082-12-05')).toMatchObject({ ok: true, bs: true });
  });
  it('says so when it cannot read the date', () => {
    expect(describeDate('soon')).toEqual({ ok: false });
    expect(describeDate('31/2/26')).toEqual({ ok: false });
  });
  it('tidies AD dates to DD-MM-YYYY and keeps the time', () => {
    expect(normaliseDateText('17/3/2026')).toBe('17-03-2026');
    expect(normaliseDateText('2026-03-17 12:00')).toBe('17-03-2026 12:00');
    expect(normaliseDateText('17-03-2026')).toBe('17-03-2026');
  });
  it('leaves BS dates and unreadable text as typed', () => {
    expect(normaliseDateText('2082/12/5')).toBe('2082/12/5');
    expect(normaliseDateText('soon')).toBe('soon');
  });
});
