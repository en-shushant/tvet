/**
 * Names, not numbers, in a tender's address.
 *
 *   /tenders/6/notice                      a step of the tender
 *   /tenders/6/bidders/wltti               a bidder's page (its team)
 *   /tenders/6/bidders/wltti/documents/forms
 *
 * The older numbered forms (/tenders/6/3, /tenders/6/5/8) still open.
 */
export const STEP_SLUGS = ['notice', 'requirements', 'bidders', 'team', 'submit'];
export const PART_URL = { forms: 'forms', cvs: 'cvs', doc: 'eoi-rfp', pack: 'pack' };

export const stepSlug = (n) => STEP_SLUGS[n - 1] || '';
export const stepFromSlug = (seg) => {
  if (/^\d$/.test(seg || '')) return Number(seg) || null;
  const i = STEP_SLUGS.indexOf(seg);
  return i >= 0 ? i + 1 : null;
};
export const partFromSlug = (seg) => Object.keys(PART_URL).find(k => PART_URL[k] === seg || k === seg) || null;
export const tabFromSlug = (seg) => (seg === 'documents' || seg === 'docs' ? 'docs' : seg === 'settings' ? 'settings' : 'team');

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
