import { api } from './api.js';

/**
 * The Trainer Pool as last fetched in this tab. Memory only: at this size it would not fit sessionStorage.
 * `prefetchPool` starts the fetch once the app is signed in and idle, so by the time the pool is opened the
 * list is usually already here; the pool still refreshes it behind the scenes.
 */
let held = { token: null, people: [], rules: [], at: 0 };
let inflight = null;

export const heldPool = (token) => (held.token === token ? held : null);

export function fetchPool(token) {
  // One request at a time: opening the pool while the prefetch is still running joins it.
  if (inflight && inflight.token === token) return inflight.promise;
  const promise = Promise.all([
    api('GET', '/hr/people?include_inactive=1', null, token),
    api('GET', '/hr/rules', null, token),
  ]).then(([ps, rs]) => {
    held = { token, people: ps || [], rules: rs || [], at: Date.now() };
    return held;
  }).finally(() => { if (inflight?.promise === promise) inflight = null; });
  inflight = { token, promise };
  return promise;
}

export function prefetchPool(token) {
  if (!token || held.token === token || inflight) return;
  const go = () => { fetchPool(token).catch(() => {}); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 4000 });
  else setTimeout(go, 1500);
}

/** For tests and sign-out. */
export const forgetPool = () => { held = { token: null, people: [], rules: [] }; inflight = null; };
