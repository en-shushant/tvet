/**
 * Whether someone in the pool meets what a tender asks of a position.
 *
 * Experience is counted from the year the qualifying degree was passed to
 * today, which is how the notices state it ("Bachelor's degree with 7 years'
 * experience") and how the evaluator will read it. It is not read from the
 * person's listed jobs: those record what they did, with gaps, and no notice
 * asks for the sum of employed months.
 */
import { getNepaliDate } from '../constants/nepali.js';
import { educationRank, levelOfQualification, streamOf, vocationalMeets,
         labelOfGeneral, labelOfVocational } from '../constants/education.js';

/** The BS year we are in now, which is what passed years are stated in. */
export function currentBSYear() {
  return getNepaliDate().bs.y;
}

/**
 * Read a passed year as BS.
 *
 * The pool asks for it in BS and labels the field so, but a record typed as AD
 * would otherwise read as a career of minus fifty years. The two calendars are
 * 56–57 apart and no one in the pool passed a degree after the current BS year,
 * so anything far below it is an AD year and is converted rather than believed.
 */
export function passedYearBS(raw, nowBS = currentBSYear()) {
  const y = parseInt(String(raw ?? '').trim(), 10);
  if (!Number.isInteger(y)) return null;
  if (y >= 1900 && y <= 2100 && y < nowBS - 40) return y + 57;
  if (y < 1900 || y > nowBS) return null;
  return y;
}

/** Academic qualifications only, newest ladder rank first. */
function academics(person) {
  return (person?.qualifications || person?.academics || [])
    .filter(q => !q.kind || q.kind === 'Academic')
    .map(q => ({ ...q, level: levelOfQualification(q), rank: educationRank(levelOfQualification(q)) }))
    .filter(q => q.rank >= 0);
}

/** The highest academic level this person holds, blank if none is readable. */
export function highestEducation(person) {
  const best = academics(person).sort((a, b) => b.rank - a.rank)[0];
  return best ? best.level : '';
}

/**
 * Years since qualifying, counted to today.
 *
 * When the position names a minimum level, the clock starts at the *earliest*
 * degree that already meets it — someone who took a Master's on top of a
 * qualifying Bachelor's does not lose the years in between. With no minimum
 * stated, it runs from their earliest academic record or NSTB certificate.
 */
export function experienceYears(person, minLevel = '', nowBS = currentBSYear()) {
  const need = educationRank(minLevel);
  const quals = academics(person).filter(q => need < 0 || q.rank >= need);
  // With no degree level asked for, an NSTB certificate starts the clock too:
  // a trainer qualified only by skill tests has years since qualifying as well.
  if (need < 0) {
    quals.push(...(person?.qualifications || person?.academics || [])
      .filter(q => (!q.kind || q.kind === 'Academic') && streamOf(q) === 'Vocational'));
  }
  const years = quals
    .map(q => passedYearBS(q.passed_year, nowBS))
    .filter(y => Number.isInteger(y));
  if (!years.length) return null;
  return nowBS - Math.min(...years);
}

/**
 * The alternatives a post accepts, in the shape the notice states them.
 *
 * Posts saved before alternatives existed carry one general minimum; that reads
 * as a single alternative, so both kinds of post are checked the same way.
 */
export function acceptedOf(position) {
  const alts = Array.isArray(position?.education_options) ? position.education_options.filter(a => a?.any?.length) : [];
  if (alts.length) return alts;
  return position?.min_education
    ? [{ any: [{ ladder: 'general', level: position.min_education, related: false }], min_years: null }]
    : [];
}

/**
 * The groups an alternative needs, all of which must be met: `any` is the first, and each entry of `and` is a
 * further group ("Bachelor in education" OR "any Bachelor AND NSTB Level 1" is two alternatives, the second with
 * two groups). Within a group any one option is enough.
 */
export const groupsOf = (alt) => [alt?.any || [], ...(Array.isArray(alt?.and) ? alt.and : [])].filter(g => g.length);
export const describeOption = (o) => o.ladder === 'vocational'
  ? `NSTB ${labelOfVocational(o.level)}`
  : `${labelOfGeneral(o.level)}${o.related ? ' in related subject' : ''}`;

/** The whole requirement on one line: "Diploma / PCL … or NSTB Level 3 — OR — …". */
export function describeAccepted(position) {
  return acceptedOf(position).map(a => {
    const gs = groupsOf(a);
    return gs.map(g => { const t = g.map(describeOption).join(' or '); return gs.length > 1 && g.length > 1 ? `(${t})` : t; }).join(' and ')
      + (a.min_years ? ` + ${a.min_years} yrs` : '');
  }).join(' — OR — ');
}

/**
 * The passed years of every qualification this person holds that meets one option.
 *
 * "Or equivalent" is read as "or higher on the same ladder": a Bachelor meets a
 * Diploma, a Level 3 meets a Level 2. "In related subject" is read against the
 * post's trade — an NSTB certificate must name it; a degree must be one the
 * rules count towards it, which is what the person's eligible trades say.
 */
/** TSLC (Pre-Diploma), Diploma, Bachelor and above: enough to stand in for an NSTB Level 1 or 2. */
const academicMeetsNstb = (level) => level === 'TSLC' || educationRank(level) >= 2;

function holdingsFor(person, option, occupationId) {
  const quals = person?.qualifications || person?.academics || [];
  const related = option.related && occupationId;
  if (option.ladder === 'vocational') {
    const eligible = (person?.eligible_occupations || []).some(o => String(o.id) === String(occupationId));
    // A certificate granted this trade through a rule (a Beautician certificate for Nail Art) counts as much as one that names it.
    const certs = quals.filter(q => streamOf(q) === 'Vocational' && vocationalMeets(q.level, option.level)
      && (!related || String(q.occupation_id || '') === String(occupationId) || eligible));
    // In a related trade only: a TSLC, Diploma or Bachelor in its sector is as good as an NSTB Level 1 or 2 for it.
    // (An unrelated "Bachelor AND NSTB Level 1" still needs both.)
    const degrees = (option.level === 'Level 1' || option.level === 'Level 2') && related && eligible
      ? quals.filter(q => streamOf(q) === 'General' && academicMeetsNstb(levelOfQualification(q)))
      : [];
    return [...certs, ...degrees];
  }
  const need = educationRank(option.level);
  const general = quals.filter(q => streamOf(q) === 'General' && educationRank(levelOfQualification(q)) >= need);
  if (related && !(person?.eligible_occupations || []).some(o => String(o.id) === String(occupationId))) {
    // A degree above the one asked for (a Master where a Bachelor is the minimum) is enough on its own: the subject is not held against it.
    return general.filter(q => educationRank(levelOfQualification(q)) > need);
  }
  return general;
}

/** How one alternative stands for this person: whether any option is held, and the years since. */
function checkAlternative(person, alt, position, nowBS) {
  const perGroup = groupsOf(alt).map(g => g.flatMap(o => holdingsFor(person, o, position.occupation_id)));
  const held = perGroup.every(h => h.length) ? perGroup.flat() : [];
  const years = held.map(q => passedYearBS(q.passed_year, nowBS)).filter(Number.isInteger);
  const since = years.length ? nowBS - Math.min(...years) : null;
  const want = parseInt(alt.min_years ?? position.min_experience_years, 10);
  const needsYears = Number.isInteger(want) && want > 0;
  return { holds: held.length > 0, since, want: needsYears ? want : null,
           ok: held.length > 0 && (!needsYears || (since !== null && since >= want)) };
}

/**
 * The trainings a post makes compulsory, one per comma-separated term:
 * "TOT, Computer training". TOT is a kind of record in its own right.
 */
export const requiredTrainings = (position) =>
  String(position?.required_training || '').split(',').map(t => t.trim()).filter(Boolean);
export const requiresTot = (position) => requiredTrainings(position).some(t => /^tot$/i.test(t));

/** Does this person hold the training? A TOT must be a TOT record; anything else is matched by the words of its title. */
export function holdsTraining(person, term) {
  const quals = person?.qualifications || person?.academics || [];
  if (/^tot$/i.test(term)) return quals.some(q => q.kind === 'TOT');
  const hay = quals.map(q => `${q.title || ''} ${q.kind || ''}`.toLowerCase()).join(' | ');
  // Match on any word of substance so "Computer training" finds "Basic
  // Computer Application", which is how the certificates are actually titled.
  const words = term.toLowerCase().split(/[^a-z0-9+]+/i)
    .filter(w => w.length > 2 && !['and', 'the', 'training', 'certificate'].includes(w));
  return words.length ? words.some(w => hay.includes(w)) : hay.includes(term.toLowerCase());
}

/**
 * Check a person against one position's stated minimums.
 *
 * Returns every reason they fall short rather than a bare boolean, because the
 * screen has to say why somebody cannot be put in a slot — "no Master's on
 * record" and "6 of 10 years" are different problems with different fixes.
 */
export function checkAgainstPosition(person, position, nowBS = currentBSYear()) {
  const reasons = [];
  if (!position) return { ok: true, reasons, years: experienceYears(person, '', nowBS) };

  // Any one alternative is enough. Only when none is met are reasons given,
  // and they describe the nearest miss: holding the qualification but short
  // on years is a different problem from not holding it at all.
  const alts = acceptedOf(position);
  let years = experienceYears(person, '', nowBS);
  let held = highestEducation(person);
  if (alts.length) {
    const results = alts.map(a => checkAlternative(person, a, position, nowBS));
    const pass = results.find(r => r.ok);
    if (pass) years = pass.since ?? years;
    else {
      const near = results.filter(r => r.holds).sort((a, b) => (b.since ?? -1) - (a.since ?? -1))[0];
      if (near) {
        reasons.push(near.since === null ? `no passed year on record, needs ${near.want} years`
                                         : `${near.since} of ${near.want} years`);
        years = near.since;
      } else if (alts.length === 1 && alts[0].any.length === 1 && alts[0].any[0].ladder === 'general') {
        // The plain single-minimum case keeps its plain message.
        const lvl = alts[0].any[0].level;
        reasons.push(held ? `holds ${held}, needs ${lvl}` : `no ${lvl} on record`);
      } else {
        reasons.push(`needs ${describeAccepted(position)}`);
      }
    }
  } else {
    const wantYears = parseInt(position.min_experience_years, 10);
    if (Number.isInteger(wantYears) && wantYears > 0) {
      if (years === null) reasons.push(`no passed year on record, needs ${wantYears} years`);
      else if (years < wantYears) reasons.push(`${years} of ${wantYears} years`);
    }
  }

  // A missing training is a gap that can be closed (a certificate to add), so it is
  // reported apart: the picker still offers the person and says what is missing.
  const trainingGaps = [];
  for (const term of requiredTrainings(position)) {
    if (!holdsTraining(person, term)) { const r = `no ${term} on record`; reasons.push(r); trainingGaps.push(r); }
  }

  return { ok: reasons.length === 0, reasons, trainingGaps, onlyTraining: reasons.length > 0 && reasons.length === trainingGaps.length, years, held };
}

/*
 * Who may train which level, by role.
 *
 * A co-trainer (or instructor) teaches at their own level: Plumber Level 2
 * co-trains Level 2. A main trainer is one level above the class: Plumber
 * Level 2 is main trainer for Level 1. Where a trade stops at the class's
 * level — Shoe Maker has only Level 1 — nobody can be above it, so main and
 * co are both drawn from that level.
 */
const TRADE_RANK = { 'Level 1': 1, 'Level 2': 2, 'Level 3': 3, Professional: 4 };
const tradeKey = (name) => String(name || '').trim().toLowerCase();
export const isMainTrainerRole = (title) => /main\s*trainer/i.test(String(title || ''));

/** The rank a main trainer (main=true) or co-trainer needs for a class, or null if unlevelled. */
export function rankNeededFor(occupation, allOccupations = [], main = false) {
  const lv = TRADE_RANK[occupation?.level];
  if (!lv) return null;
  if (!main) return lv;
  const top = Math.max(lv, ...allOccupations
    .filter(o => tradeKey(o.name) === tradeKey(occupation.name))
    .map(o => TRADE_RANK[o.level] || 0));
  return Math.min(lv + 1, top);
}

/** Ids a rule marks as main-trainer for this occupation's trade, or null if none does. */
function ruledMainIds(person, occupation, allOccupations = []) {
  const known = [...(person?.eligible_occupations || []), ...allOccupations];
  const key = tradeKey(occupation.name);
  const ofTrade = (list) => (list || []).map(String)
    .filter(id => known.some(o => String(o.id) === id && tradeKey(o.name) === key));
  const mine = ofTrade(person?.main_occupations);
  if (mine.length) return new Set(mine);
  // A rule that spells out this trade's levels is exact: listing none for main means no main trainer.
  return ofTrade(person?.level_ruled_occupations).length ? new Set() : null;
}

/** Whether a person can take a trainer post for this class. */
export function fitsTrainerLevel(person, occupation, allOccupations = [], title = '') {
  if (!occupation) return true;
  const eligible = person?.eligible_occupations || [];
  const main = isMainTrainerRole(title);
  // A qualification rule can name the levels someone may lead as main trainer;
  // where it does for this trade, it decides — the fallback below does not add more.
  if (main) {
    const ruled = ruledMainIds(person, occupation, allOccupations);
    if (ruled) return ruled.has(String(occupation.id));
  }
  const needed = rankNeededFor(occupation, allOccupations, main);
  if (needed == null) return eligible.some(o => o.id === occupation.id);
  // The highest level of this trade they hold, read off what they are eligible for.
  const held = Math.max(0, ...eligible
    .filter(o => tradeKey(o.name) === tradeKey(occupation.name))
    .map(o => TRADE_RANK[o.level] || 0));
  return held >= needed;
}

/**
 * A post's minimums, one line each, marked met or not for this person — what
 * the team picker shows beside a name so the notice's bar is visible, not just
 * applied.
 */
export function criteriaChecks(person, position, allOccupations = [], nowBS = currentBSYear()) {
  if (!position) return [];
  const out = [];
  const alts = acceptedOf(position);
  const fit = checkAgainstPosition(person, position, nowBS);
  if (alts.length) {
    const results = alts.map(a => checkAlternative(person, a, position, nowBS));
    const pass = results.find(r => r.ok);
    const held = results.some(r => r.holds);
    out.push({ key: 'edu', label: describeAccepted(position).replace(/ \+ \d+ yrs/g, ''),
      ok: held, detail: highestEducation(person) || topVocationalOf(person) || 'none on record' });
    const want = pass?.want ?? results.find(r => r.holds)?.want
      ?? (parseInt(position.min_experience_years, 10) || null);
    if (want) {
      const since = pass?.since ?? results.filter(r => r.holds).map(r => r.since).find(s => s != null) ?? null;
      out.push({ key: 'yrs', label: `${want} yrs`, ok: since != null && since >= want,
        detail: since == null ? 'no passed year' : `${since} yrs` });
    }
  } else if (parseInt(position.min_experience_years, 10) > 0) {
    const want = parseInt(position.min_experience_years, 10);
    const y = experienceYears(person, '', nowBS);
    out.push({ key: 'yrs', label: `${want} yrs`, ok: y != null && y >= want, detail: y == null ? 'no passed year' : `${y} yrs` });
  }
  for (const term of requiredTrainings(position)) {
    { const ok = !fit.reasons.includes(`no ${term} on record`); out.push({ key: `trn-${term}`, label: ok ? term : `${term} missing`, ok, detail: '' }); }
  }
  if (position.occupation_id) {
    const occ = allOccupations.find(o => o.id === position.occupation_id) || { id: position.occupation_id };
    const main = isMainTrainerRole(position.title);
    const need = rankNeededFor(occ, allOccupations, main);
    out.push({ key: 'occ',
      label: `${occ.name || position.occupation_name || 'Trade'}${need ? ` Level ${need === 4 ? '4' : need}+` : ''}`,
      ok: fitsTrainerLevel(person, occ, allOccupations, position.title), detail: '' });
  }
  return out;
}

function topVocationalOf(person) {
  const v = (person?.qualifications || []).filter(q => streamOf(q) === 'Vocational' && q.level)
    .map(q => labelOfVocational(q.level));
  return v.length ? `NSTB ${v[v.length - 1]}` : '';
}

/**
 * What someone can train, one entry per trade: the levels they may take as
 * co-trainer, and those they may lead as main trainer. Unlevelled trades are
 * listed with no levels.
 */
export function canTrainByTrade(person, allOccupations = []) {
  const trades = new Map();
  for (const o of person?.eligible_occupations || []) {
    const key = tradeKey(o.name);
    const t = trades.get(key) || { name: o.name, levelled: false, main: [], co: [] };
    if (TRADE_RANK[o.level]) {
      t.levelled = true;
      if (!t.co.includes(o.level)) t.co.push(o.level);
      if (fitsTrainerLevel(person, o, allOccupations, 'Main trainer') && !t.main.includes(o.level)) t.main.push(o.level);
    }
    trades.set(key, t);
  }
  const byRank = (a, b) => TRADE_RANK[a] - TRADE_RANK[b];
  return [...trades.values()]
    .map(t => ({ ...t, main: t.main.sort(byRank), co: t.co.sort(byRank) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
