/**
 * Has a newer build been deployed since this page loaded?
 *
 * The page names its scripts by hash (/assets/index-AbC123.js). A tab that stays open across a deploy keeps
 * running the old code until it is reloaded; asking the server for the page again and comparing the hash says
 * whether that has happened. Nothing is stored and nothing runs in dev, where the script has no hash.
 */
const ENTRY = /\/assets\/index-[A-Za-z0-9_-]+\.js/;

/** The main script this page was loaded with, as a path, or null when it has no hash (dev). */
export function loadedEntry(doc = document) {
  for (const s of doc.querySelectorAll('script[src]')) {
    const m = String(s.getAttribute('src') || '').match(ENTRY);
    if (m) return m[0];
  }
  return null;
}

/** The main script a freshly fetched copy of the page names, or null. */
export const entryOf = (html) => String(html || '').match(ENTRY)?.[0] ?? null;

/** True when the server's page names a different main script than the one running here. */
export async function isNewVersionOut(fetchImpl = globalThis.fetch, doc = document) {
  const mine = loadedEntry(doc);
  if (!mine) return false;
  try {
    const r = await fetchImpl('/', { cache: 'no-store', headers: { Accept: 'text/html' } });
    if (!r.ok) return false;
    const latest = entryOf(await r.text());
    return !!latest && latest !== mine;
  } catch { return false; }   // offline or a hiccup: say nothing
}
