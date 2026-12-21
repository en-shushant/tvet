// Dates and plain fields are checked the same way everywhere: while typing, on save, and on the server.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import {
  maskBsDate, maskAdDate, maskNoticeDate, maskYear, bsDateProblem, adDateProblem, noticeDateProblem,
  firstDateError, rangeOrderError, countProblem, isBsDate,
} from '../src/utils/dateInput.js';
import { panProblem, emailProblem, phoneProblem, mobileProblem, timeProblem } from '../src/utils/fieldRules.js';

const require = createRequire(import.meta.url);
const { dateProblem, bodyProblem } = require('../backend/lib/validate.js');

describe('BS dates', () => {
  it('put the slashes in and keep the year to four digits', () => {
    expect(maskBsDate('20810227')).toBe('2081/02/27');
    expect(maskBsDate('208102')).toBe('2081/02');          // never a six-digit year
    expect(maskBsDate('2081')).toBe('2081');
    expect(maskBsDate('2081/1/1')).toBe('2081/01/01');
    expect(maskBsDate('2081/04/27999')).toBe('2081/04/27');
  });
  it('say what is wrong with an impossible date', () => {
    expect(bsDateProblem('2081/04/27')).toBe('');
    expect(bsDateProblem('')).toBe('');
    expect(bsDateProblem('2081/13/01')).toMatch(/month/);
    expect(bsDateProblem('2081/04/40')).toMatch(/days/);
    expect(bsDateProblem('2081/0')).toMatch(/Finish/);
    expect(isBsDate('2081/04/40')).toBe(false);
    expect(isBsDate('0081/04/10')).toBe(false);
  });
});

describe('AD dates', () => {
  it('put the hyphens in', () => {
    expect(maskAdDate('20260317')).toBe('2026-03-17');
    expect(maskAdDate('2026031799')).toBe('2026-03-17');
    expect(adDateProblem('2026-02-30')).not.toBe('');
    expect(adDateProblem('2026-03-17')).toBe('');
  });
});

describe('tender notice dates', () => {
  it('take DD-MM-YYYY with a time after it', () => {
    expect(maskNoticeDate('17032026')).toBe('17-03-2026');
    expect(maskNoticeDate('170320261')).toBe('17-03-2026');
    expect(maskNoticeDate('17032026 12:00')).toBe('17-03-2026 12:00');
    expect(maskNoticeDate('20260317')).toBe('2026-03-17');
    expect(maskNoticeDate('17-03-')).toBe('17-03');
  });
  it('refuse a year that is not four digits and a month that does not exist', () => {
    expect(noticeDateProblem('17-03-2026')).toBe('');
    expect(noticeDateProblem('17-03-2026 12:00')).toBe('');
    expect(noticeDateProblem('17-03-26')).toMatch(/four-digit/);
    expect(noticeDateProblem('17-13-2026')).toMatch(/month/);
    expect(noticeDateProblem('31-02-2026')).toMatch(/does not exist/);
  });
});

describe('saving', () => {
  it('names the first bad date', () => {
    expect(firstDateError([['Start', '2081/04/27'], ['End', '2081/13/01']])).toMatch(/^End:/);
    expect(firstDateError([['Date', '', 'bs', true]])).toBe('Date is required.');
    expect(rangeOrderError('the start', '2081/04/27', 'The end', '2081/03/01')).toMatch(/before/);
    expect(rangeOrderError('the start', '2081/04/27', 'The end', '2081/05/01')).toBe('');
  });
  it('checks counts', () => {
    expect(countProblem('Applied', '12')).toBe('');
    expect(countProblem('Applied', '-1')).not.toBe('');
    expect(countProblem('Applied', '1.5')).not.toBe('');
    expect(countProblem('Pass', 9, { max: 8 })).toMatch(/more than 8/);
  });
  it('keeps years to four digits', () => { expect(maskYear('20722')).toBe('2072'); });
});

describe('plain fields', () => {
  it('PAN is nine digits', () => { expect(panProblem('123456789')).toBe(''); expect(panProblem('12345')).not.toBe(''); expect(panProblem('')).toBe(''); });
  it('email', () => { expect(emailProblem('a@b.com')).toBe(''); expect(emailProblem('a@b')).not.toBe(''); });
  it('phone and mobile', () => {
    expect(phoneProblem('01-4412345, 01-4412346')).toBe('');
    expect(phoneProblem('abc')).not.toBe('');
    expect(mobileProblem('9841234567')).toBe('');
    expect(mobileProblem('+977 9841234567')).toBe('');
    expect(mobileProblem('98412')).not.toBe('');
  });
  it('time of day', () => { expect(timeProblem('12:00')).toBe(''); expect(timeProblem('5 pm')).toBe(''); expect(timeProblem('25:00')).not.toBe(''); });
});

describe('the server refuses what cannot be a date', () => {
  it('year 208102', () => { expect(dateProblem('208102/01/05')).toMatch(/four digits/); });
  it('passes real dates, dates with a time, and free text', () => {
    for (const ok of ['2081/04/27', '2081-04-27', '17-03-2026 12:00', 'Baisakh 2081', '', 'This month, e.g. April 2026']) expect(dateProblem(ok)).toBe('');
  });
  it('looks inside the body by field name', () => {
    expect(bodyProblem({ reg_date: '2081/13/01' })).toMatch(/month/);
    expect(bodyProblem({ experience: [{ from_date: '208102/01/01' }] })).toMatch(/four digits/);
    expect(bodyProblem({ name: '208102/01/01', reg_date: '2081/04/27' })).toBe('');
    expect(bodyProblem({ email: 'nope' })).toMatch(/email/);
  });
});

describe('typing a BS date one key at a time', () => {
  it('can type any day, and a stray extra digit is dropped', () => {
    let v = '';
    for (const ch of '2081/04/27') v = maskBsDate(v + ch);
    expect(v).toBe('2081/04/27');
    expect(maskBsDate('2081/04/279')).toBe('2081/04/27');
    let w = '';
    for (const ch of '20810427') w = maskBsDate(w + ch);
    expect(w).toBe('2081/04/27');
  });
});

describe('typing notice and AD dates one key at a time', () => {
  const type = (mask, text) => { let v = ''; for (const ch of text) v = mask(v + ch); return v; };
  it('works with and without separators', () => {
    expect(type(maskNoticeDate, '17032026')).toBe('17-03-2026');
    expect(type(maskNoticeDate, '17-03-2026')).toBe('17-03-2026');
    expect(type(maskNoticeDate, '17-03-2026 12:00')).toBe('17-03-2026 12:00');
    expect(type(maskNoticeDate, '5-3-2026')).toBe('5-3-2026');
    expect(type(maskAdDate, '20260317')).toBe('2026-03-17');
    expect(type(maskAdDate, '2026-03-17')).toBe('2026-03-17');
  });
});
