import { checkAgainstPosition, experienceYears, fitsTrainerLevel, isMainTrainerRole } from '../../utils/hrFit.js';
import { need } from './common.js';

/** How someone stands against a post: null if they cannot be put in it. Used by the picker and by "Suggest team". */
export function fitForPost(person, post, positions, allOccupations) {
  const occ = allOccupations.find(o => o.id === post.occupation_id)
    || (post.occupation_id ? { id: post.occupation_id } : null);
  // Whoever may lead a trade may also assist in it, so a co-trainer post also accepts
  // anyone who meets the main trainer post of the same trade.
  const posts = isMainTrainerRole(post.title) ? [post]
    : [post, ...positions.filter(x => x.id !== post.id && x.occupation_id === post.occupation_id && isMainTrainerRole(x.title))];
  let best = null;
  for (const p of posts) {
    const c = checkAgainstPosition(person, p);
    if ((c.ok || c.onlyTraining) && fitsTrainerLevel(person, occ, allOccupations, p.title)) {
      if (c.ok) return { ok: true };
      best = { ok: false };
    }
  }
  return best;
}

/**
 * People for the posts still empty. Only those who meet the post are offered, nobody already
 * on this notice, and nobody twice. The posts fewest people fit are filled first, so a person
 * two posts could use goes where there is no one else. Among those who fit: not on another
 * live bid first, then meeting every minimum, then the longest experience.
 *
 * @returns [{ person, position }] in the notice's order
 */
export function suggestTeam({ positions, pool, rows, taken, elsewhere = {}, allOccupations = [] }) {
  const used = new Set([...taken, ...rows.map(r => r.person_id)]);
  const open = positions.map((position, at) => {
    const short = need(position) - rows.filter(r => r.position_id === position.id).length;
    const fits = short > 0 ? pool.filter(p => p.is_active !== false && !used.has(p.id))
      .map(person => ({ person, fit: fitForPost(person, position, positions, allOccupations) }))
      .filter(x => x.fit)
      .sort((a, b) => (elsewhere[a.person.id] ? 1 : 0) - (elsewhere[b.person.id] ? 1 : 0)
        || (b.fit.ok ? 1 : 0) - (a.fit.ok ? 1 : 0)
        || (experienceYears(b.person) || 0) - (experienceYears(a.person) || 0)) : [];
    return { position, at, short, fits };
  }).filter(s => s.short > 0);
  const out = [];
  for (const s of [...open].sort((a, b) => (a.fits.length - a.short) - (b.fits.length - b.short))) {
    let left = s.short;
    for (const { person } of s.fits) {
      if (!left) break;
      if (used.has(person.id)) continue;
      used.add(person.id);
      out.push({ person, position: s.position, at: s.at });
      left--;
    }
  }
  return out.sort((a, b) => a.at - b.at).map(({ person, position }) => ({ person, position }));
}
