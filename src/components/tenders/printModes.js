/**
 * Which attached documents go into the printed bid. Each document is Print (goes in the pack), Check only (its
 * validity is tracked but it is not printed) or Don't print. A document with no saved choice takes the default for
 * its type, so tenders made before this existed print as they did.
 */
export const PRINT_MODES = [
  { id: 'print', label: 'Print', short: 'Print' },
  { id: 'check', label: 'Check only', short: 'Check only' },
  { id: 'skip', label: 'Don’t print', short: 'Don’t print' },
];

/** Renewals and date extensions only prove the original is still valid, so they are checked rather than printed. */
export const defaultPrintMode = (kind) => (/_(renewal|extension)$/.test(kind || '') ? 'check' : 'print');

export const resolvePrintMode = (d) => (PRINT_MODES.some(m => m.id === d?.print_mode) ? d.print_mode : defaultPrintMode(d?.kind));

/** A short reason for the default, shown beside the control. */
export const printReason = (d) => (d?.print_mode ? '' : defaultPrintMode(d?.kind) === 'check' ? 'Proves the original is valid' : '');

/** The documents split by what happens to them, in their given order. */
export function printSplit(docs = []) {
  const out = { print: [], check: [], skip: [] };
  for (const d of docs) out[resolvePrintMode(d)].push(d);
  return out;
}
