import { fileStatus, endsBeforeDeadline } from '../../utils/fileStatus.js';

/** The documents checklist's step number: it sits after Bidders in the rail, and keeps the numbers of the older steps as they were. */
export const DOCS_STEP = 6;

/** Status of one checklist line: Ready, Missing, Expiring or Expired, from what is attached and when it ends. */
export function lineStatus(req, docs, deadline) {
  const mine = docs.filter(d => d.requirement_id === req.id);
  if (mine.some(d => fileStatus(d.expiry_date) === 'expired')) return 'expired';
  if (mine.some(d => fileStatus(d.expiry_date) === 'expiring' || endsBeforeDeadline(d.expiry_date, deadline))) return 'expiring';
  if (req.met || mine.length) return 'ready';
  return req.mandatory ? 'missing' : null;
}

/** Counts for the rail and the step's heading. */
export function checklistFigures(reqs = [], docs = [], deadline) {
  const st = reqs.map(r => lineStatus(r, docs, deadline));
  const count = (k) => st.filter(x => x === k).length;
  const missing = count('missing') + count('expired');
  const total = reqs.length;
  const parts = [];
  if (!total) return { total, missing: 0, expiring: 0, text: 'Not listed yet' };
  parts.push(`${count('ready') + count('expiring')} of ${total} ready`);
  if (count('missing')) parts.push(`${count('missing')} missing`);
  if (count('expired')) parts.push(`${count('expired')} expired`);
  if (count('expiring')) parts.push(`${count('expiring')} expiring`);
  return { total, missing, expiring: count('expiring'), text: parts.join(' · ') };
}


/** Document types a notice asks for only for certain fiscal years. */
export const FY_BOUND = ['experience', 'completion', 'nstb', 'tax_clearance', 'audit'];
/** True unless the file is year-bound, has years on record, and none of them is among the bid's years. */
export const inBidYears = (kind, fiscalYears, years) => {
  if (!years?.length || !FY_BOUND.includes(kind)) return true;
  if (!fiscalYears?.length) return true;
  return fiscalYears.some(y => years.includes(y));
};
