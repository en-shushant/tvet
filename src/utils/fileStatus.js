/** Status of a document by its end date (typed in BS, or AD), shared by Files, the firm Overview, Home and the tender checklist. */
import { parseDeadline, daysUntil, todayUtcDay } from '../components/tenders/kpis.js';

export const SOON_DAYS = 60;

/** Whole days from today to the end date: negative once it has passed, null when there is no readable date. */
export function expiryDays(expiry) {
  const at = parseDeadline(expiry);
  return at == null ? null : daysUntil(at, todayUtcDay());
}

/** 'expired' | 'expiring' | 'ready', or null when the file has no end date. */
export function fileStatus(expiry, soon = SOON_DAYS) {
  const d = expiryDays(expiry);
  if (d == null) return null;
  return d < 0 ? 'expired' : d <= soon ? 'expiring' : 'ready';
}

/** True when a still-valid document ends before the notice's deadline (both read as typed). */
export function endsBeforeDeadline(expiry, deadlineText) {
  const end = parseDeadline(expiry), due = parseDeadline(deadlineText);
  if (end == null || due == null) return false;
  return end >= todayUtcDay() && end < due;
}

/** "ends in 12 days", "ended 3 days ago". */
export function expiryText(expiry) {
  const d = expiryDays(expiry);
  if (d == null) return '';
  if (d === 0) return 'ends today';
  return d > 0 ? `ends in ${d} day${d === 1 ? '' : 's'}` : `ended ${-d} day${d === -1 ? '' : 's'} ago`;
}
