/** The annex list as rows. It is stored as strings, where a leading "-" marks a sub-annex. */
import { numberText } from './separators.js';

const MARK = /^\s*[-–•]\s*/;

export const toRows = (list) => (list || []).map(s => ({ title: String(s).replace(MARK, ''), sub: MARK.test(String(s)) }));
/** Back to strings. The first row cannot be a sub-annex: there is nothing above it. */
export const fromRows = (rows) => rows.map((r, i) => (r.sub && i > 0 ? `-${r.title}` : r.title));
/** Only the rows that have a title, as the sheets and the server take them. */
export const filled = (list) => fromRows(toRows(list).filter(r => r.title.trim())).map(s => s.trim());
/** The number shown beside each row: 1, 2, 2.1 (or A, I). */
export function rowNumbers(rows, numbering = 'num') {
  let n = 0, sub = 0;
  return rows.map((r, i) => {
    if (r.sub && i > 0) { sub += 1; return `${numberText(n, numbering)}.${sub}`; }
    n += 1; sub = 0; return numberText(n, numbering);
  });
}
/** Lines from the checklist that are not in the list yet. */
export const notListed = (list, labels) => {
  const have = new Set(toRows(list).map(r => r.title.trim().toLowerCase()));
  return [...new Set((labels || []).map(l => String(l || '').trim()).filter(Boolean))].filter(l => !have.has(l.toLowerCase()));
};
