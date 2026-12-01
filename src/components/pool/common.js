/**
 * The pool's shared vocabulary, and the summaries both the list and a person's
 * profile read off a record.
 */
import { streamOf, levelOfQualification, educationRank, labelOfGeneral,
         labelOfVocational, VOCATIONAL_LEVELS } from '../../constants/education.js';
import { BS_YEARS, bsToAD, adToBS } from '../../constants/nepali.js';

export const PERSON_TYPES = ['Trainer', 'Support Staff'];
export const TRAINING_KINDS = ['Training', 'TOT'];
export const DOC_TYPES = ['CV', 'Citizenship', 'Academic Certificate', 'Training Certificate',
  'TOT Certificate', 'Skill Test Certificate', 'Experience Letter', 'Other'];
export const FLUENCY = ['Excellent', 'Good', 'Fair', 'Basic'];

export const BLANK_PERSON = {
  person_type: 'Trainer', full_name: '', full_name_np: '', father_name: '', grandfather_name: '',
  citizenship_no: '', citizenship_district: '', date_of_birth: '', gender: '', phone: '', email: '',
  permanent_address: '', temporary_address: '', designation: '', remarks: '', is_active: true,
  profession: '', nationality: 'Nepali', years_with_entity: '', professional_memberships: '',
  key_qualifications: '',
  qualifications: [], experience: [], occupation_overrides: [], languages: [],
};

const baseQual = { rule_id: '', title: '', institution: '', board: '', occupation_id: '', level: '',
  education_level: '', passed_year: '', duration_hours: '', division: '', certificate_no: '',
  remarks: '', specialisation: '', duration_text: '' };
// Who awards a general qualification, for the pick-list: these first-time names, then whatever has been entered.
export const COMMON_BOARDS = ['Tribhuvan University', 'National Examinations Board (NEB)', 'Higher Secondary Education Board (HSEB)',
  'CTEVT', 'Kathmandu University', 'Pokhara University', 'Purbanchal University', 'Mid-Western University',
  'Far-Western University', 'Nepal Sanskrit University', 'Lumbini Buddhist University'];
// An SLC is always the School Leaving Certificate, so the course is filled in rather than typed.
export const SLC_TITLE = 'School Leaving Certificate';
export const emptyGeneral = (education_level = '') =>
  ({ ...baseQual, kind: 'Academic', stream: 'General', education_level, title: education_level === 'SLC/SEE' ? SLC_TITLE : '' });
/**
 * SLC / SEE and +2 qualify nobody to train anything: someone with only these is support staff.
 * (TSLC and JTA are technical qualifications and are not in this list.)
 */
export const BASIC_EDUCATION = ['SLC/SEE', '+2/HSEB'];
export const isBasicEducation = (q) => !!q && (q.kind || 'Academic') === 'Academic' && q.stream !== 'Vocational'
  && BASIC_EDUCATION.includes(q.education_level);

// The 79 places a citizenship certificate can say it was issued in: the 77 districts of today, and
// Nawalparasi and Rukum as older certificates name them, before each was divided in two.
export const CITIZENSHIP_DISTRICTS = [
  'Achham', 'Arghakhanchi', 'Baglung', 'Baitadi', 'Bajhang', 'Bajura', 'Banke', 'Bara', 'Bardiya', 'Bhaktapur', 'Bhojpur',
  'Chitwan', 'Dadeldhura', 'Dailekh', 'Dang', 'Darchula', 'Dhading', 'Dhankuta', 'Dhanusha', 'Dolakha', 'Dolpa', 'Doti',
  'East Rukum', 'Gorkha', 'Gulmi', 'Humla', 'Ilam', 'Jajarkot', 'Jhapa', 'Jumla', 'Kailali', 'Kalikot', 'Kanchanpur',
  'Kapilvastu', 'Kaski', 'Kathmandu', 'Kavrepalanchok', 'Khotang', 'Lalitpur', 'Lamjung', 'Mahottari', 'Makwanpur', 'Manang',
  'Morang', 'Mugu', 'Mustang', 'Myagdi', 'Nawalparasi', 'Nawalparasi (East)', 'Nawalparasi (West)', 'Nuwakot', 'Okhaldhunga',
  'Palpa', 'Panchthar', 'Parbat', 'Parsa', 'Pyuthan', 'Ramechhap', 'Rasuwa', 'Rautahat', 'Rolpa', 'Rukum', 'Rupandehi',
  'Salyan', 'Sankhuwasabha', 'Saptari', 'Sarlahi', 'Sindhuli', 'Sindhupalchok', 'Siraha', 'Solukhumbu', 'Sunsari', 'Surkhet',
  'Syangja', 'Tanahun', 'Taplejung', 'Terhathum', 'Udayapur', 'West Rukum',
];
// Spellings already in the records, mapped to the name in the list above.
const DISTRICT_ALIASES = {
  makawanpur: 'Makwanpur', kavre: 'Kavrepalanchok', sindupalchok: 'Sindhupalchok', syanjga: 'Syangja', udhayapur: 'Udayapur',
  tanahu: 'Tanahun', tanahau: 'Tanahun', lamjgung: 'Lamjung', terathum: 'Terhathum', nunwakot: 'Nuwakot',
  arghakhachhi: 'Arghakhanchi', 'nawalparasi`': 'Nawalparasi',
};
/** A district as written in an old record → the listed name, or what was written if it is not one we know. */
export function canonicalDistrict(v) {
  const t = String(v || '').trim();
  if (!t) return '';
  const key = t.toLowerCase();
  return CITIZENSHIP_DISTRICTS.find(d => d.toLowerCase() === key) || DISTRICT_ALIASES[key] || t;
}
// The testing board is almost always the NSTB, so it is filled in rather than asked.
export const emptyVocational = (level = '') =>
  ({ ...baseQual, kind: 'Academic', stream: 'Vocational', level, board: 'NSTB' });
// Who gives a TOT: nearly always one of these two, otherwise typed.
export const TOT_PROVIDERS = [
  { id: 'TITI', name: 'Training Institute for Technical Instruction' },
  { id: 'NAVT', name: 'National Academy of Vocational Training' },
];
/** 'TITI' | 'NAVT' | 'Other' | '' for a TOT's "given by" text. */
export function totProviderOf(text) {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return '';
  for (const p of TOT_PROVIDERS) {
    if (new RegExp(`\\b${p.id.toLowerCase()}\\b`).test(t) || t.includes(p.name.toLowerCase())) return p.id;
  }
  return 'Other';
}
export const totHasDates = (q) => !!(q.start_date || q.end_date || q.start_date_ad || q.end_date_ad);

// A TOT is almost always titled exactly this, so it starts there.
export const TOT_TITLE = 'Training of Trainers';
export const emptyTraining = (kind = 'Training') =>
  ({ ...baseQual, kind, title: kind === 'TOT' ? TOT_TITLE : '', start_date: '', end_date: '',
     start_date_ad: '', end_date_ad: '', duration_days: '' });
export const emptyExp = () => ({ organisation: '', position: '', occupation_id: '',
  from_date: '', to_date: '', is_current: false, description: '',
  country: '', project_name: '', reference_text: '' });
export const emptyLang = () => ({ language: '', speaking: '', reading: '', writing: '' });
/** Every CV here lists these two; other languages are added when someone has them. */
export const DEFAULT_LANGUAGES = () => [
  { language: 'Nepali', speaking: 'Excellent', reading: 'Excellent', writing: 'Excellent' },
  { language: 'English', speaking: 'Good', reading: 'Good', writing: 'Good' },
];

/**
 * A BS date as it is typed: digits only, slashes put in for you.
 * "20580911" and "2058/9/11" both become "2058/09/11" once complete.
 */
export function maskBsDate(raw) {
  const v = String(raw || '');
  // A complete date with single-digit parts is padded rather than re-read.
  const parts = v.split('/');
  if (parts.length === 3 && parts[0].length === 4 && parts[1] && parts[2] && parts.every(p => /^\d+$/.test(p))) {
    return `${parts[0]}/${parts[1].padStart(2, '0').slice(-2)}/${parts[2].padStart(2, '0').slice(-2)}`;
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
  const mo = +m[2], d = +m[3];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 32;
}

/**
 * Days from start to end, inclusive — or null when it cannot be known.
 *
 * Counting BS days needs each month's length for that year, and the app's
 * calendar table only covers the years it lists. Outside them the converter
 * guesses, so rather than print a count that may be days out, this returns
 * null and the form asks for the number instead.
 */
export function bsDaysBetween(start, end) {
  if (!isBsDate(start) || !isBsDate(end)) return null;
  const [ys, ms, ds] = start.split('/').map(Number);
  const [ye, me, de] = end.split('/').map(Number);
  const lo = Math.min(...BS_YEARS), hi = Math.max(...BS_YEARS);
  if (ys < lo || ye > hi) return null;
  const a = Date.parse(bsToAD(ys, ms, ds)), b = Date.parse(bsToAD(ye, me, de));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.round((b - a) / 86400000) + 1;
}

/** A complete AD date as the date input gives it: "2019-07-17". */
export const isAdDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));

/** "2019-07-17" → "2076/04/01", or '' outside the calendar. */
export function adToBsDate(v) {
  if (!isAdDate(v)) return '';
  const [y, m, d] = v.split('-').map(Number);
  try {
    const bs = adToBS(new Date(Date.UTC(y, m - 1, d)));
    return bs && bs.y ? `${bs.y}/${String(bs.m).padStart(2, '0')}/${String(bs.d).padStart(2, '0')}` : '';
  } catch { return ''; }
}

/** "2076/04/01" → "2019-07-17", or '' outside the calendar. */
export function bsToAdDate(v) {
  if (!isBsDate(v)) return '';
  const [y, m, d] = v.split('/').map(Number);
  if (y < Math.min(...BS_YEARS) || y > Math.max(...BS_YEARS)) return '';
  try { const out = bsToAD(y, m, d); return isAdDate(out) && adToBsDate(out) === v ? out : ''; } catch { return ''; }
}

/** Days from start to end inclusive, from AD dates — exact at any year. */
export function adDaysBetween(start, end) {
  if (!isAdDate(start) || !isAdDate(end)) return null;
  const n = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  return n >= 1 ? n : null;
}

/** "21 days, 2076/04/01 – 2076/04/21 (17 Jul – 6 Aug 2019)" — what the CV prints for a TOT. */
export function totDuration(q) {
  const days = parseInt(q.duration_days, 10);
  const span = [q.start_date, q.end_date].filter(Boolean).join(' – ');
  const fmt = (v, withYear) => new Date(`${v}T00:00:00Z`).toLocaleDateString('en-GB',
    { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  const ad = isAdDate(q.start_date_ad) && isAdDate(q.end_date_ad)
    ? `${fmt(q.start_date_ad, q.start_date_ad.slice(0, 4) !== q.end_date_ad.slice(0, 4))} – ${fmt(q.end_date_ad, true)}`
    : isAdDate(q.start_date_ad) ? fmt(q.start_date_ad, true) : '';
  const dates = [span, ad && (span ? `(${ad})` : ad)].filter(Boolean).join(' ');
  return [Number.isInteger(days) && days > 0 ? `${days} day${days === 1 ? '' : 's'}` : '', dates].filter(Boolean).join(', ');
}

/** Which list a qualification belongs to on screen: general, vocational or training. */
export const sectionOf = (q) => {
  const s = streamOf(q);
  return s === 'Vocational' ? 'vocational' : s === 'General' ? 'general' : 'training';
};

export const initials = (name = '') => name.trim().split(/\s+/).filter(Boolean)
  .slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

/** The highest general qualification, e.g. "Master · 2065", or ''. */
export function topGeneral(person) {
  const best = (person?.qualifications || [])
    .filter(q => sectionOf(q) === 'general')
    .map(q => ({ q, level: levelOfQualification(q) }))
    .filter(x => educationRank(x.level) >= 0)
    .sort((a, b) => educationRank(b.level) - educationRank(a.level))[0];
  if (!best) return '';
  return [labelOfGeneral(best.level), best.q.passed_year].filter(Boolean).join(' · ');
}

/** The highest NSTB certificate, e.g. "Level 2 · Plumber", or ''. */
export function topVocational(person) {
  const order = VOCATIONAL_LEVELS.map(l => l.value);
  const best = (person?.qualifications || [])
    .filter(q => sectionOf(q) === 'vocational' && q.level)
    .sort((a, b) => order.indexOf(b.level) - order.indexOf(a.level))[0];
  if (!best) return '';
  return [labelOfVocational(best.level), best.occupation_name].filter(Boolean).join(' · ');
}

/**
 * What a qualification row is saved as.
 *
 * The toggle decides the ladder, so each stream only asks what it needs — and
 * the title a CV prints is filled in from the choices when nobody typed one,
 * rather than printing a blank course line.
 */
export function normaliseQual(q, occupations = []) {
  // A half-typed English date never reaches the server: it would be refused as a date.
  if (q.kind === 'TOT') q = { ...q, start_date_ad: isRealAdDate(q.start_date_ad) ? q.start_date_ad : '', end_date_ad: isRealAdDate(q.end_date_ad) ? q.end_date_ad : '' };
  const out = { ...q, rule_id: isBasicEducation(q) ? null : (q.rule_id || null), occupation_id: q.occupation_id || null,
    duration_hours: q.duration_hours || null };
  const section = sectionOf(q);
  if (section === 'general') {
    out.kind = 'Academic'; out.stream = 'General'; out.level = q.level || null;
    out.education_level = q.education_level || levelOfQualification(q) || null;
    out.title = String(q.title || '').trim() || labelOfGeneral(out.education_level);
  } else if (section === 'vocational') {
    out.kind = 'Academic'; out.stream = 'Vocational'; out.education_level = null;
    const trade = occupations.find(o => String(o.id) === String(q.occupation_id))?.name;
    out.board = String(q.board || '').trim() || 'NSTB';
    out.title = String(q.title || '').trim()
      || [labelOfVocational(q.level), trade].filter(Boolean).join(' — ');
  } else {
    out.stream = null;
    if (q.kind === 'TOT') {
      out.title = String(q.title || '').trim() || TOT_TITLE;
      // The dates decide the rest: the year counted for experience, and the
      // duration the Form 5 CV prints.
      // Whichever calendar was typed fills the other, so both are always kept.
      if (isAdDate(q.start_date_ad) && !isBsDate(q.start_date)) out.start_date = adToBsDate(q.start_date_ad);
      if (isAdDate(q.end_date_ad) && !isBsDate(q.end_date)) out.end_date = adToBsDate(q.end_date_ad);
      if (isBsDate(out.start_date) && !isAdDate(q.start_date_ad)) out.start_date_ad = bsToAdDate(out.start_date);
      if (isBsDate(out.end_date) && !isAdDate(q.end_date_ad)) out.end_date_ad = bsToAdDate(out.end_date);
      if (isBsDate(out.end_date)) out.passed_year = out.end_date.slice(0, 4);
      const auto = adDaysBetween(out.start_date_ad, out.end_date_ad) ?? bsDaysBetween(out.start_date, out.end_date);
      out.duration_days = auto ?? (parseInt(q.duration_days, 10) || null);
      out.duration_text = totDuration(out) || q.duration_text || '';
    }
  }
  return out;
}

/*
 * Events a job can claim: at most four a year, one per full quarter worked —
 * March 2019 to March 2026 is 84 months, so 28. Same rule as the server
 * (backend/lib/cvWording.js), which also caps what is saved.
 */
const monthIndex = (d) => {
  const m = String(d || '').trim().match(/^(\d{4})(?:[/-](\d{1,2}))?/);
  return m ? parseInt(m[1], 10) * 12 + ((parseInt(m[2], 10) || 1) - 1) : null;
};
export function maxEvents(e, now = new Date()) {
  const from = monthIndex(e.from_date);
  const to = e.is_current ? (now.getFullYear() + 56) * 12 + now.getMonth() + 8 : monthIndex(e.to_date);
  if (from == null || to == null || to < from) return null;
  return Math.floor((to - from) / 3);
}
