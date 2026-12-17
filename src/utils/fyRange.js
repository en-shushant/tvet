import { useState, useEffect, useCallback } from 'react';
import { FISCAL_YEARS, getCurrentFY } from '../constants/data.js';

/**
 * "Last N fiscal years" window, shared by the dashboard and institute pages.
 *
 * The registry holds a decade or more of assignments; the question people ask
 * is almost always "how has this firm done recently". The choice is stored once
 * and read by every screen, so the dashboard and an institute never disagree
 * about what "last 5 years" means.
 */
export const FY_RANGE_OPTIONS = [
  { value: 'all', label: 'All time' },
  { value: '3',   label: 'Last 3 FYs' },
  { value: '5',   label: 'Last 5 FYs' },
  { value: '7',   label: 'Last 7 FYs' },
  { value: '10',  label: 'Last 10 FYs' },
];

const KEY = 'tvettrack_fy_range';
const EVENT = 'tvettrack-fy-range';

export function normaliseRange(v) {
  return FY_RANGE_OPTIONS.some(o => o.value === v) ? v : 'all';
}

/** Start year of "2081/82" → 2081, or null when the text is not a fiscal year. */
function startYear(fy) {
  const m = /^(\d{4})\/\d{2}$/.exec(String(fy || '').trim());
  return m ? parseInt(m[1], 10) : null;
}

/** The newest fiscal year the window counts back from. */
export function anchorFy() {
  const current = getCurrentFY();
  if (startYear(current) != null) return current;
  const known = (FISCAL_YEARS || []).filter(f => startYear(f) != null).sort();
  return known.length ? known[known.length - 1] : '';
}

/**
 * Oldest fiscal year inside the window, as "YYYY/YY" — or '' for all time.
 * "Last 5" from 2082/83 runs 2078/79 … 2082/83, so the current year counts as one.
 */
export function fyFloor(range, anchor = anchorFy()) {
  const n = parseInt(range, 10);
  const y = startYear(anchor);
  if (!n || y == null) return '';
  const from = y - (n - 1);
  return `${from}/${String((from + 1) % 100).padStart(2, '0')}`;
}

/** True when `fy` falls inside the window. Rows without a usable FY stay visible. */
export function inFyRange(fy, floor) {
  if (!floor) return true;
  if (startYear(fy) == null) return true;
  return String(fy).trim() >= floor;
}

export function filterByFy(rows, getFy, floor) {
  return floor ? (rows || []).filter(r => inFyRange(getFy(r), floor)) : (rows || []);
}

function readStored() {
  try { return normaliseRange(localStorage.getItem(KEY)); } catch { return 'all'; }
}

export function useFyRange() {
  const [range, setRangeState] = useState(readStored);
  useEffect(() => {
    const sync = () => setRangeState(readStored());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const setRange = useCallback((v) => {
    try { localStorage.setItem(KEY, normaliseRange(v)); } catch { /* private mode: keep in memory only */ }
    setRangeState(normaliseRange(v));
    window.dispatchEvent(new Event(EVENT));
  }, []);
  const floor = fyFloor(range);
  return { range, setRange, floor };
}

/**
 * Training duration, in hours of an occupation's course. An assignment counts when any of its occupations falls in the band;
 * one with no hours recorded is left out once a band is chosen. Stored like the year window so every screen agrees.
 */
export const DURATION_OPTIONS = [
  { value: 'all', label: 'Any length', min: 0, max: Infinity },
  { value: 's',   label: 'Up to 200 h', min: 1, max: 200 },
  { value: 'm',   label: '200–400 h', min: 200.0001, max: 400 },
  { value: 'l',   label: '400–800 h', min: 400.0001, max: 800 },
  { value: 'xl',  label: 'Over 800 h', min: 800.0001, max: Infinity },
];
const DKEY = 'tvettrack_duration_range';
const DEVENT = 'tvettrack-duration-range';
export const normaliseDuration = (v) => DURATION_OPTIONS.some(o => o.value === v) ? v : 'all';

/** True when an assignment (its `occupations` with `duration` hours) fits the band. */
export function inDuration(exp, band) {
  const o = DURATION_OPTIONS.find(x => x.value === band);
  if (!o || band === 'all') return true;
  return (exp?.occupations || []).some(oc => { const h = parseFloat(oc.duration); return h > 0 && h >= o.min && h <= o.max; });
}

const readDuration = () => { try { return normaliseDuration(localStorage.getItem(DKEY)); } catch { return 'all'; } };
export function useDurationRange() {
  const [band, setBandState] = useState(readDuration);
  useEffect(() => {
    const sync = () => setBandState(readDuration());
    window.addEventListener(DEVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(DEVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const setBand = useCallback((v) => {
    try { localStorage.setItem(DKEY, normaliseDuration(v)); } catch { /* keep in memory only */ }
    setBandState(normaliseDuration(v));
    window.dispatchEvent(new Event(DEVENT));
  }, []);
  return { band, setBand };
}
