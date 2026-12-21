/**
 * Typing dates. One rule for every date box in the app:
 *   - BS dates (the firm's papers, contracts, people) are YYYY/MM/DD, slashes put in as you type;
 *   - AD dates are YYYY-MM-DD (people's English dates, shortlist lists) or DD-MM-YYYY (tender notices), hyphens put in;
 *   - the year is exactly four digits; extra digits are dropped as they are typed, never kept;
 *   - a date is checked for being real (month 1–12, a day the month has) and shown in red when it is not.
 */
import { BS_DATA } from '../constants/nepali.js';

export const BS_MIN_YEAR = 1990;
export const BS_MAX_YEAR = 2200;
export const BS_PLACEHOLDER = 'YYYY/MM/DD';
export const AD_PLACEHOLDER = 'YYYY-MM-DD';

/**
 * A BS date as it is typed: digits only, slashes put in for you.
 * "20580911" and "2058/9/11" both become "2058/09/11" once complete.
 */
export function maskBsDate(raw) {
  const v = String(raw || '');
  // A complete date with single-digit parts is padded rather than re-read.
  const parts = v.split('/');
  if (parts.length === 3 && parts[0].length === 4 && parts[1] && parts[2] && parts.every(p => /^\d+$/.test(p))) {
    // "2" shows as "02"; typing on turns "027" into "27", while an extra digit after a full "27" is dropped.
    const fit = (p) => { const t = p.padStart(2, '0'); return t.length <= 2 ? t : t[0] === '0' ? t.slice(-2) : t.slice(0, 2); };
    return `${parts[0]}/${fit(parts[1])}/${fit(parts[2])}`;
  }
  const d = v.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 4) return d;
  if (d.length <= 6) return `${d.slice(0, 4)}/${d.slice(4)}`;
  return `${d.slice(0, 4)}/${d.slice(4, 6)}/${d.slice(6)}`;
}

/**
 * Typing an English (A.D.) date as YYYY-MM-DD, one key at a time. Digits alone are enough: 20240205 becomes
 * 2024-02-05, the hyphens going in as the year and month fill up. A separator typed by hand (2024-2-5, 2024/2/5)
 * closes the part before it, so a single-digit month or day is left as typed until normaliseAdDate pads it on
 * leaving the field. The field's own text is fed back in on every key, so this reads parts, not hyphens.
 */
export function maskAdDate(raw) {
  const max = [4, 2, 2];
  const parts = [''];
  for (const ch of String(raw || '')) {
    const i = parts.length - 1;
    if (/\d/.test(ch)) {
      if (parts[i].length < max[i]) parts[i] += ch;
      else if (i < 2) parts.push(ch);              // the part is full: this digit starts the next one
    } else if (/[-/.\s]/.test(ch) && parts[i] !== '' && i < 2) {
      parts.push('');                               // a typed separator closes the part before it
    }
  }
  // A separator typed after a short part ("2019-1-") stays, so the next digit starts the next part; after a full
  // part the hyphen would go in by itself, so it is dropped.
  const last = parts.length - 1;
  const keepTrailing = parts[last] === '' && last > 0 && parts[last - 1].length < max[last - 1];
  return (keepTrailing ? parts : parts.filter(p => p !== '')).join('-');
}

/** "2024-2-5" → "2024-02-05" (year first only; anything else is returned as it is). */
export function normaliseAdDate(v) {
  const parts = String(v || '').split('-');
  if (parts.length === 3 && parts[0].length === 4 && parts.every(p => /^\d+$/.test(p)) && parts[1].length <= 2 && parts[2].length <= 2) {
    return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
  }
  return v;
}

/** A real calendar day: 2024-02-30 is not one, though Date.parse is lenient about it. */
export function isRealAdDate(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Whether a BS date string is complete and plausible: YYYY/MM/DD, month 1–12, day 1–32. */
export function isBsDate(v) {
  const m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(String(v || ''));
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < BS_MIN_YEAR || y > BS_MAX_YEAR) return false;
  const len = BS_DATA[y]?.[mo - 1];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= (len || 32);
}


/**
 * Why a BS date is not acceptable, or '' when it is empty or fine. Used under the box and when saving.
 * A half-typed date is "not finished" rather than wrong.
 */
export function bsDateProblem(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (isBsDate(s)) return '';
  const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s);
  if (!m) return /^\d{0,4}(\/\d{0,2}){0,2}$/.test(s) ? 'Finish the date: year, month and day, like 2081/04/27.' : 'Type the date as 2081/04/27.';
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < BS_MIN_YEAR || y > BS_MAX_YEAR) return `The year ${y} looks wrong. Use four digits, like 2081.`;
  if (mo < 1 || mo > 12) return 'The month must be between 01 and 12.';
  const len = BS_DATA[y]?.[mo - 1];
  if (d < 1 || d > (len || 32)) return len ? `Month ${mo} of ${y} has ${len} days.` : 'The day must be between 01 and 32.';
  return 'Type the date as 2081/04/27.';
}

/** Same for an AD date typed as YYYY-MM-DD. */
export function adDateProblem(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (isRealAdDate(s)) { const y = +s.slice(0, 4); return y >= 1900 && y <= 2199 ? '' : `The year ${y} looks wrong. Use four digits, like 2026.`; }
  if (/^\d{0,4}(-\d{0,2}){0,2}$/.test(s)) return 'Finish the date: year, month and day, like 2026-03-17.';
  return 'Type the date as 2026-03-17.';
}

/**
 * Props that make an input take a BS date: slashes go in by themselves, four-digit year, red when impossible.
 * Spread onto <MdTextField {...bsDateField(value, setValue)} /> or a plain <input>.
 */
export function bsDateField(value, setValue, { blank = false } = {}) {
  const problem = blank ? '' : bsDateProblem(value);
  return {
    value: value || '', onChange: (e) => setValue(maskBsDate(e.target.value)),
    placeholder: BS_PLACEHOLDER, inputMode: 'numeric', maxLength: 10, autoComplete: 'off',
    error: !!problem, 'error-text': problem, 'aria-invalid': !!problem || undefined, title: problem || undefined,
  };
}

/** The same for an AD date, YYYY-MM-DD. */
export function adDateField(value, setValue) {
  const problem = adDateProblem(value);
  return {
    value: value || '', onChange: (e) => setValue(maskAdDate(e.target.value)),
    onBlur: (e) => setValue(normaliseAdDate(e.target.value)),
    placeholder: AD_PLACEHOLDER, inputMode: 'numeric', maxLength: 10, autoComplete: 'off',
    error: !!problem, 'error-text': problem, 'aria-invalid': !!problem || undefined, title: problem || undefined,
  };
}

/**
 * A tender notice date, typed as DD-MM-YYYY (or YYYY-MM-DD), with an optional time after it: "17032026 1200" does not
 * need hyphens. Whatever follows the date ("12:00", "5 pm") is kept exactly as typed. Years are four digits.
 */
export function maskNoticeDate(raw) {
  const s = String(raw || '');
  const m = /^([\d\-/.]*)([\s\S]*)$/.exec(s);
  const head = m[1], rest = m[2];
  if (!head) return s;
  let parts;
  if (/[-/.]/.test(head)) {
    parts = head.split(/[-/.]+/);                           // typed separators close a part
  } else {
    const d = head.slice(0, 8);
    const yearFirst = d.length >= 4 && +d.slice(0, 4) >= BS_MIN_YEAR - 100 && +d.slice(2, 4) > 12;
    parts = (yearFirst ? [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8)] : [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)])
      .filter((p, i) => p !== '' || i === 0);
  }
  const yearFirst = parts[0].length > 2;
  const max = yearFirst ? [4, 2, 2] : [2, 2, 4];
  const out = [];
  let carry = '';
  for (let i = 0; i < parts.length && out.length < 3; i++) {
    let p = carry + parts[i]; carry = '';
    if (p.length > max[out.length]) { carry = p.slice(max[out.length]); p = p.slice(0, max[out.length]); }
    out.push(p);
  }
  while (carry && out.length < 3) { out.push(carry.slice(0, max[out.length])); carry = carry.slice(max[out.length - 1]); }
  while (out.length > 1 && out[out.length - 1] === '') out.pop();
  const trailing = /[-/.]$/.test(head) && out.length < 3 && out[out.length - 1].length < max[out.length - 1];
  const dateText = out.join('-') + (trailing ? '-' : '');
  return dateText + rest;
}

/** What is wrong with a tender notice date, or ''. Only the part before any time is judged. */
export function noticeDateProblem(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  const m = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})/.exec(s);
  if (!m) return /^[\d\-/.]*$/.test(s) ? 'Finish the date: day, month and four-digit year, like 17-03-2026.' : '';
  const a = m[1], b = +m[2], c = m[3];
  const yearFirst = a.length === 4;
  const y = +(yearFirst ? a : c), mo = b, d = +(yearFirst ? c : a);
  if ((yearFirst ? c : a).length > 2 || (yearFirst ? a : c).length !== 4) return 'Use a four-digit year, like 17-03-2026.';
  if (mo < 1 || mo > 12) return 'The month must be between 01 and 12.';
  if (y >= 2070) {                                           // a BS date copied from a notice
    const len = BS_DATA[y]?.[mo - 1];
    return d < 1 || d > (len || 32) ? 'That day does not exist in that month.' : '';
  }
  if (y < 1990 || y > 2069) return `The year ${y} looks wrong. Use four digits, like 2026.`;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? '' : 'That day does not exist in that month.';
}

/** Props for a notice-date box: hyphens go in as you type, the year is four digits. */
export function noticeDateField(value, setValue) {
  const problem = noticeDateProblem(value);
  return {
    value: value || '', onChange: (e) => setValue(maskNoticeDate(e.target.value)),
    placeholder: 'DD-MM-YYYY', maxLength: 24, autoComplete: 'off',
    error: !!problem, 'error-text': problem, 'aria-invalid': !!problem || undefined,
  };
}

/** A four-digit year box: digits only, at most four. */
export const maskYear = (raw) => String(raw || '').replace(/\D/g, '').slice(0, 4);
export function yearProblem(v, { min = 1950, max = 2200 } = {}) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (!/^\d{4}$/.test(s)) return 'Use four digits, like 2081.';
  return +s < min || +s > max ? `The year ${s} looks wrong.` : '';
}

/**
 * The first problem among several dates, as one sentence for a banner, or ''.
 * items: [label, value, kind ('bs' | 'ad' | 'notice'), required?]
 */
export function firstDateError(items) {
  for (const [label, value, kind = 'bs', required = false] of items) {
    const v = String(value || '').trim();
    if (!v) { if (required) return `${label} is required.`; continue; }
    const p = kind === 'ad' ? adDateProblem(v) : kind === 'notice' ? noticeDateProblem(v) : bsDateProblem(v);
    if (p) return `${label}: ${p}`;
  }
  return '';
}

/** A date range's order: '' when fine or when either end is empty or unreadable. Works for BS and AD ISO text. */
export function rangeOrderError(startLabel, start, endLabel, end) {
  const a = String(start || '').replace(/\D/g, ''), b = String(end || '').replace(/\D/g, '');
  if (a.length !== 8 || b.length !== 8) return '';
  return b < a ? `${endLabel} is before ${startLabel}.` : '';
}

/** A whole-number count: '' when fine (or empty), else why not. */
export function countProblem(label, v, { max } = {}) {
  if (v === '' || v == null) return '';
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) return `${label} must be a whole number, 0 or more.`;
  return max != null && n > max ? `${label} cannot be more than ${max}.` : '';
}

/** The same props for a plain <input>, which has no error / error-text attributes. */
const plain = ({ error, 'error-text': _t, ...rest }) => rest;
export const bsDateInput = (value, setValue) => plain(bsDateField(value, setValue));
export const adDateInput = (value, setValue) => plain(adDateField(value, setValue));
export const noticeDateInput = (value, setValue) => plain(noticeDateField(value, setValue));
