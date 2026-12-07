import { useState, useEffect } from 'react';

/**
 * What a list was showing, kept in memory for this tab, so opening an item and pressing Back returns to
 * the same search, filter and scroll position instead of a fresh list.
 */
const held = new Map();
const scrolls = new Map();
let popped = false;
if (typeof window !== 'undefined') window.addEventListener('popstate', () => { popped = true; });

/** Like useState, but a remount starts from the last value instead of `initial`. */
export function useRemembered(key, initial) {
  const [value, setValue] = useState(() => (held.has(key) ? held.get(key) : initial));
  useEffect(() => { held.set(key, value); }, [key, value]);
  return [value, setValue];
}

/** Call when an item is opened from the list: remembers where the list was scrolled to. */
export function rememberScroll(key) {
  scrolls.set(key, window.scrollY);
  popped = false;
}

/** On mount, scroll back to where the list was left, but only if the way back here was Back/Forward. */
export function useRestoreScroll(key, ready = true) {
  useEffect(() => {
    if (!ready || !scrolls.has(key)) return undefined;
    const y = scrolls.get(key);
    scrolls.delete(key);
    if (!popped || !y) return undefined;
    const t = setTimeout(() => window.scrollTo?.({ top: y }), 60);
    return () => clearTimeout(t);
  }, [key, ready]);
}

/** For tests. */
export const forgetLists = () => { held.clear(); scrolls.clear(); popped = false; };
