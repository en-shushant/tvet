/**
 * A firm in the address by its short name: /institutes/ghrc/documents rather than /detail/42/documents.
 *
 * The app keeps reading and writing the numbered form ("detail/42/documents") internally; route.js
 * swaps the two at the edge, using the names registered here. Twins get a number (ghrc, ghrc-2) and a
 * firm with no usable name keeps a numbered address, so an old link or a new firm never breaks.
 */
export const slugify = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** One short, unique name per firm: its acronym (else its name, shortened); a number only tells twins apart. */
export function firmSlugs(list = []) {
  const seen = new Map();
  const out = new Map();
  for (const f of [...list].sort((a, b) => Number(a.id) - Number(b.id))) {
    let base = slugify(f.acronym);
    if (!base) {
      const words = slugify(f.name).split('-').filter(Boolean);
      for (const w of words) { if ((base + '-' + w).length > 28 && base) break; base = base ? `${base}-${w}` : w; }
    }
    if (!base || /^\d+$/.test(base)) continue;          // no name to use, or a bare number that would read as an id
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    out.set(String(f.id), n > 1 ? `${base}-${n}` : base);
  }
  return out;
}
