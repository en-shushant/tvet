import { BS_MONTHS_EN, BS_MONTHS, toNpNum, bsToAD } from '../constants/nepali.js';

/**
 * How the reports print a contract date. Dates are kept in BS ("2081/01/21"); people differ on how they want to
 * read them, so the choice is stored once on this browser and every report follows it.
 */
export const DATE_STYLES = [
  { id: 'bs-name', label: '21 Baishakh 2081', hint: 'BS, month in English letters' },
  { id: 'bs-number', label: '2081/01/21', hint: 'BS, numbers only' },
  { id: 'bs-nepali', label: '२१ बैशाख २०८१', hint: 'BS, in Nepali' },
  { id: 'ad', label: '04 May 2024', hint: 'Converted to AD' },
];
const KEY = 'tvettrack_date_style';
export const normaliseDateStyle = (v) => (DATE_STYLES.some(s => s.id === v) ? v : 'bs-name');
export const getDateStyle = () => { try { return normaliseDateStyle(localStorage.getItem(KEY)); } catch { return 'bs-name'; } };
export const setDateStyle = (v) => { try { localStorage.setItem(KEY, normaliseDateStyle(v)); } catch { /* kept for this session only */ } };

const AD_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');

/** A BS date as text in the chosen style, or null when the day does not exist in the calendar. */
export function formatBs(y, m, d, style = getDateStyle()) {
  if (style === 'bs-number') return `${y}/${p2(m)}/${p2(d)}`;
  if (style === 'bs-nepali') return `${toNpNum(d)} ${BS_MONTHS[m - 1]} ${toNpNum(y)}`;
  if (style === 'ad') {
    try {
      const [ay, am, ad] = bsToAD(y, m, d).split('-').map(Number);
      if (Number.isFinite(ay) && am >= 1 && am <= 12) return `${p2(ad)} ${AD_MONTHS[am - 1]} ${ay}`;
    } catch { /* a day outside the calendar table: fall back to the BS name */ }
    return null;
  }
  return `${p2(d)} ${BS_MONTHS_EN[m - 1]} ${y}`;
}
