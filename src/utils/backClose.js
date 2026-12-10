import { useEffect, useRef } from 'react';

/**
 * Browser Back closes an open dialog or full-screen viewer instead of leaving the page.
 *
 * While one is open it owns a history entry (same address, marked). Back pops that entry and the topmost
 * overlay closes. Closing it any other way (a Close button, Esc, saving) removes the entry again, so Back
 * does not land on a leftover. If the app has already moved on (go() replaces an overlay's entry), nothing
 * is undone.
 */
const stack = [];      // newest last: { id, close, popped }
let skip = 0;          // popstates caused by our own history.back()
let seq = 0;
let listening = false;

function onPop() {
  if (skip > 0) { skip -= 1; return; }
  const top = stack[stack.length - 1];
  if (!top) return;
  top.popped = true;
  top.close();
}

export function useBackClose(close, active = true) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!active || typeof window === 'undefined') return undefined;
    if (!listening) { window.addEventListener('popstate', onPop); listening = true; }
    const entry = { id: `ov${++seq}`, close: () => closeRef.current?.(), popped: false };
    stack.push(entry);
    window.history.pushState({ ...(window.history.state || {}), tvetOverlay: entry.id }, '');
    return () => {
      const i = stack.indexOf(entry);
      if (i !== -1) stack.splice(i, 1);
      if (entry.popped) return;
      // Still on our own entry: take it away. (Deferred so a remount in the same tick keeps its entry.)
      setTimeout(() => {
        if (window.history.state?.tvetOverlay === entry.id) { skip += 1; window.history.back(); }
      }, 0);
    };
  }, [active]);
}
