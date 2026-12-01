/** English (A.D.) dates for a TOT, typed fast: digits become YYYY-MM-DD, and a half-typed date never reaches the server. */
import { describe, it, expect } from 'vitest';
import { maskAdDate, normaliseAdDate, isRealAdDate, normaliseQual, emptyTraining } from '../src/components/pool/common.js';

describe('maskAdDate', () => {
  it('turns typed digits into YYYY-MM-DD as they are typed', () => {
    expect(maskAdDate('2')).toBe('2');
    expect(maskAdDate('2024')).toBe('2024');
    expect(maskAdDate('20240')).toBe('2024-0');
    expect(maskAdDate('202402')).toBe('2024-02');
    expect(maskAdDate('2024020')).toBe('2024-02-0');
    expect(maskAdDate('20240205')).toBe('2024-02-05');
    expect(maskAdDate('202402051234')).toBe('2024-02-05');
  });
  it('leaves separators the user typed alone while they type, so a day is not rewritten under the cursor', () => {
    expect(maskAdDate('2024-2')).toBe('2024-2');
    expect(maskAdDate('2024-2-1')).toBe('2024-2-1');
    expect(maskAdDate('2024/2/15')).toBe('2024-2-15');
    expect(maskAdDate('2024.02.05')).toBe('2024-02-05');
  });
  it('drops letters', () => { expect(maskAdDate('2024a0b2')).toBe('2024-02'); });
});

describe('normaliseAdDate (on leaving the field)', () => {
  it('pads single-digit months and days, year first', () => {
    expect(normaliseAdDate('2024-2-5')).toBe('2024-02-05');
    expect(normaliseAdDate('2024-12-5')).toBe('2024-12-05');
  });
  it('leaves anything else as it is', () => {
    expect(normaliseAdDate('05-02-2024')).toBe('05-02-2024');
    expect(normaliseAdDate('2024-02')).toBe('2024-02');
    expect(normaliseAdDate('')).toBe('');
  });
});

describe('isRealAdDate', () => {
  it('accepts real days and refuses impossible ones', () => {
    expect(isRealAdDate('2024-02-29')).toBe(true);
    expect(isRealAdDate('2023-02-29')).toBe(false);
    expect(isRealAdDate('2024-02-30')).toBe(false);
    expect(isRealAdDate('2024-13-01')).toBe(false);
    expect(isRealAdDate('2024-2-5')).toBe(false);
    expect(isRealAdDate('')).toBe(false);
  });
});

describe('a TOT with a half-typed date', () => {
  it('saves without it, and counts the days from complete dates', () => {
    const q = { ...emptyTraining('TOT'), start_date_ad: '2024-02-05', end_date_ad: '2024-02-1' };
    const out = normaliseQual(q);
    expect(out.end_date_ad).toBe('');
    expect(out.start_date_ad).toBe('2024-02-05');
    const full = normaliseQual({ ...emptyTraining('TOT'), start_date_ad: '2024-02-05', end_date_ad: '2024-02-15' });
    expect(full.duration_days).toBe(11);
  });
});
