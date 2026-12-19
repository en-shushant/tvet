/**
 * The figures at the top of the Tenders page, one per bid (the latest stage of
 * each, as the list shows it). Pure, so the arithmetic can be tested.
 */
import { bsToAD } from '../../constants/nepali.js';

const DAY = 86400000;
const utcDay = (y, m, d) => Date.UTC(y, m - 1, d);

/**
 * A deadline as typed — "17-03-2026", "2026/03/17", "17.3.2026" — as a UTC day,
 * or null. The e-GP notice is in AD; a year of 2070 or more is read as BS.
 */
export function parseDeadline(text) {
  const s = String(text || '').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  let y, mo, d;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 32) return null;
  try {
    if (y >= 2070) {
      const [ay, am, ad] = bsToAD(y, mo, d).split('-').map(Number);
      return utcDay(ay, am, ad);
    }
  } catch { return null; }
  if (y < 1990) return null;
  const t = utcDay(y, mo, d);
  return Number.isNaN(t) ? null : t;
}

/** Whole days from `today` (a UTC day) to the deadline; negative once it has passed. */
export const daysUntil = (deadline, today) => Math.round((deadline - today) / DAY);

/** "13:00", "1:30 PM", "5 pm" as minutes after midnight, or null when there is no readable time. */
export function parseTimeOfDay(text) {
  const m = String(text || '').trim().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?/i);
  if (!m) return null;
  let h = Number(m[1]); const min = Number(m[2] || 0);
  if (m[3]) { const pm = /^p/i.test(m[3]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
  return h > 23 || min > 59 ? null : h * 60 + min;
}

/** Minutes since midnight now, in Nepal. */
export const nowMinutesKtm = () => {
  const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kathmandu', hour12: false }).split(':').map(Number);
  return h * 60 + m;
};

/**
 * A tender has expired once its last date has gone, or — on the last day itself — once the closing
 * time has passed. With no time given, the whole last day counts as open.
 */
export function deadlineExpired(days, time, nowMin = nowMinutesKtm()) {
  if (days == null) return false;
  if (days < 0) return true;
  const at = parseTimeOfDay(time);
  return days === 0 && at != null && nowMin >= at;
}

export function tenderKpis(rows, todayMs, soonDays = 14, nowMin = nowMinutesKtm()) {
  const latest = rows.map(r => r.latest || r.root).filter(Boolean);
  const count = (...statuses) => latest.filter(t => statuses.includes(t.status || 'Preparing')).length;
  const preparing = latest.filter(t => (t.status || 'Preparing') === 'Preparing');
  const dated = preparing
    .map(t => ({ t, at: parseDeadline(t.submission_date) }))
    .filter(x => x.at != null)
    .map(x => ({ ...x, days: daysUntil(x.at, todayMs) }))
    .map(x => ({ ...x, expired: deadlineExpired(x.days, x.t.submission_time, nowMin) }));
  const overdue = dated.filter(x => x.expired);
  const soon = dated.filter(x => !x.expired && x.days >= 0 && x.days <= soonDays).sort((a, b) => a.days - b.days);
  const awarded = count('Awarded');
  const decided = awarded + count('Lost');
  return {
    total: latest.length,
    preparing: preparing.length,
    awaiting: count('Submitted', 'Shortlisted'),
    awarded,
    lost: count('Lost'),
    winRate: decided > 0 ? Math.round((awarded / decided) * 100) : null,
    soon: soon.length, overdue: overdue.length,
    next: soon[0] ? { title: soon[0].t.title, days: soon[0].days } : null,
    withoutDeadline: preparing.length - dated.length,
  };
}

export const todayUtcDay = () => {
  const [y, m, d] = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' }).split('-').map(Number);
  return utcDay(y, m, d);
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n) => String(n).padStart(2, '0');

/** The date at the start of `text`, with where it ends: { y, mo, d, end }, or null. */
function leadingDate(text) {
  const s = String(text || '').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]), end: m[0].length, s };
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  return m ? { y: Number(m[3]), mo: Number(m[2]), d: Number(m[1]), end: m[0].length, s } : null;
}

/**
 * What the typed date was read as, for a line under the field: null when empty, { ok:false } when it cannot be read,
 * otherwise { ok:true, label: "Tue 17 Mar 2026", bs }. A year of 2070 or more is read as BS and shown in AD.
 */
export function describeDate(text) {
  if (!String(text || '').trim()) return null;
  const t = parseDeadline(text);
  if (t == null) return { ok: false };
  const dt = new Date(t);
  const bs = (leadingDate(text)?.y || 0) >= 2070;
  return { ok: true, bs, label: `${DAYS[dt.getUTCDay()]} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}` };
}

/**
 * Tidy a typed AD date to DD-MM-YYYY, keeping anything after it ("12:00"). BS dates and text that cannot be read are
 * left exactly as typed.
 */
export function normaliseDateText(text) {
  const ld = leadingDate(text);
  if (!ld || ld.y >= 2070 || ld.y < 1990 || parseDeadline(text) == null) return text;
  return `${pad(ld.d)}-${pad(ld.mo)}-${ld.y}${ld.s.slice(ld.end)}`;
}
