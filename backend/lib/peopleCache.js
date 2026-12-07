// lib/peopleCache.js
// The pool list is expensive to work out (eligibility for every person) and identical for everyone, so the
// computed rows are kept in memory. Any write anywhere under /api empties it (see server.js), so a changed
// record, rule, trade or verification is never served from here; the age limit is a backstop only.
const TTL_MS = 10 * 60 * 1000;
const held = new Map();
let version = 0;

module.exports = {
  get(key) {
    const h = held.get(key);
    if (!h) return null;
    if (Date.now() - h.at > TTL_MS) { held.delete(key); return null; }
    return h.rows;
  },
  /** Take this before querying; pass it back to set(), which drops the rows if a write happened meanwhile. */
  stamp() { return version; },
  set(key, rows, stamp) { if (stamp === version) held.set(key, { rows, at: Date.now() }); },
  clear() { version++; held.clear(); },
};
