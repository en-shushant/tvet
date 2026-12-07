import { useState, useEffect } from 'react';

/**
 * What a list was showing, kept in memory for this tab, so opening an item and pressing Back returns to
 * the same search, filter and scroll position instead of a fresh list.
 *
 * "Returning" is decided by the history entry, not by listening for events: when an item is opened, the
 * list's own entry is stamped with an id (in its history state). A screen mounted on an entry carrying
 * that id is that list being returned to by Back/Forward. A visit from the sidebar or a link is a new
 * entry without the stamp, so it starts clean: a filter left on from earlier would look like missing data.
 * (Listening for popstate was tried first; the app re-renders the list before a later listener has run.)
 */
const held = new Map();     // key -> remembered values
const marks = new Map();    // key -> { id, y }

const stampOf = (key) => window.history.state?.listMemory?.[key];
const returning = (key) => !!marks.get(key) && stampOf(key) === marks.get(key).id;

/** Like useState, but starts from the last value when the list is being returned to. */
export function useRemembered(key, initial) {
  const [value, setValue] = useState(() => {
    const listKey = key.split('.')[0];
    return returning(listKey) && held.has(key) ? held.get(key) : initial;
  });
  useEffect(() => { held.set(key, value); }, [key, value]);
  return [value, setValue];
}

/** Call when an item is opened from the list (before leaving it): marks this entry and notes the scroll. */
export function rememberScroll(key) {
  const id = `${Date.now()}-${Math.random()}`;
  marks.set(key, { id, y: window.scrollY });
  try {
    window.history.replaceState({ ...(window.history.state || {}), listMemory: { ...(window.history.state?.listMemory || {}), [key]: id } }, '');
  } catch { /* history unavailable: the list just starts clean */ }
}

/** On mount, scroll back to where the list was left, when the list is being returned to. */
export function useRestoreScroll(key, ready = true) {
  useEffect(() => {
    if (!ready || !returning(key)) return undefined;
    const y = marks.get(key).y;
    if (!y) return undefined;
    const t = setTimeout(() => window.scrollTo?.({ top: y }), 60);
    return () => clearTimeout(t);
  }, [key, ready]);
}

/** For tests. */
export const forgetLists = () => { held.clear(); marks.clear(); };
