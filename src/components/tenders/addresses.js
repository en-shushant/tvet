/**
 * Names, not numbers, in a tender's address.
 *
 *   /tenders/6/notice                      a step of the tender
 *   /tenders/6/bidders/wltti               a bidder's page (its team)
 *   /tenders/6/bidders/wltti/documents/forms
 *
 * The older numbered forms (/tenders/6/3, /tenders/6/5/8) still open.
 */
export const STEP_SLUGS = ['notice', 'requirements', 'bidders', 'team', 'submit', 'documents'];   // 6 is the documents checklist, shown after Bidders
export const PART_URL = { forms: 'forms', cvs: 'cvs', doc: 'eoi-rfp', pack: 'pack' };

export const stepSlug = (n) => STEP_SLUGS[n - 1] || '';
export const stepFromSlug = (seg) => {
  if (/^\d$/.test(seg || '')) return Number(seg) || null;
  const i = STEP_SLUGS.indexOf(seg);
  return i >= 0 ? i + 1 : null;
};
export const partFromSlug = (seg) => Object.keys(PART_URL).find(k => PART_URL[k] === seg || k === seg) || null;
/**
 * A bidder's page is a run of steps: /tenders/6-x/bidders/wltti/<step>. The older addresses still open:
 * /settings is Bid details, /documents[/<part>] is the step that part became, no step is the team.
 */
export const BIDDER_STEPS = [
  { key: 'details', slug: 'details', label: 'Bid details' },
  { key: 'cover', slug: 'cover-page', label: 'Cover page' },
  { key: 'annex', slug: 'annex', label: 'Annex design' },
  { key: 'letters', slug: 'letters', label: 'Letters' },
  { key: 'team', slug: 'team', label: 'Team' },
  { key: 'cvs', slug: 'cvs', label: 'CVs' },
  { key: 'doc', slug: 'eoi-rfp', label: 'EOI / RFP' },
  { key: 'review', slug: 'review', label: 'Review' },
  { key: 'submit', slug: 'submit', label: 'Download and submit' },
];
const OLD_PART_STEP = { forms: 'letters', cvs: 'cvs', 'eoi-rfp': 'doc', doc: 'doc', pack: 'review' };
export const tabFromSlug = (seg, sub) => {
  const hit = BIDDER_STEPS.find(s => s.slug === seg || s.key === seg);
  if (hit) return hit.key;
  if (seg === 'settings') return 'details';
  if (seg === 'documents' || seg === 'docs') return OLD_PART_STEP[sub] || 'letters';
  return 'team';
};
/** The address segment for a step key (the old 'docs' and 'settings' included). */
export const bidderStepSlug = (key) => (BIDDER_STEPS.find(s => s.key === key) || BIDDER_STEPS.find(s => s.key === (key === 'docs' ? 'letters' : key === 'settings' ? 'details' : 'team'))).slug;

export const slugify = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** One short, readable, unique name per bidder: its display name; a number is added only to tell twins apart. */
export function bidderSlugs(bidders = []) {
  const seen = new Map();
  const out = new Map();
  for (const b of bidders) {
    const base = slugify(b.display_name) || `bidder-${b.id}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    out.set(b.id, n > 1 ? `${base}-${n}` : base);
  }
  return out;
}

/** The bidder a name (or an older numeric id) in the address points at. */
export function bidderFromKey(bidders = [], key) {
  if (!key) return null;
  const slugs = bidderSlugs(bidders);
  return bidders.find(b => slugs.get(b.id) === key) || (/^\d+$/.test(key) ? bidders.find(b => b.id === Number(key)) : null) || null;
}

/** The few words that name a tender in its address: its short name, or the start of its title. */
export function tenderSlug(t) {
  const own = slugify(t?.short_name);
  if (own) return own.slice(0, 40).replace(/-+$/, '');
  const words = slugify(t?.title).split('-').filter(Boolean);
  let out = '';
  for (const w of words) { if ((out + '-' + w).length > 32 && out) break; out = out ? `${out}-${w}` : w; }
  return out;
}
/** /tenders/6-assistant-tailor — the number first, so the address survives a rename. */
export const tenderPath = (t) => `/tenders/${t.id}${tenderSlug(t) ? `-${tenderSlug(t)}` : ''}`;
