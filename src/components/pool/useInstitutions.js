import { useEffect, useState } from 'react';
import { api } from '../../utils/api.js';

/**
 * The institutes already entered on trainer and staff records: where people trained, and where they studied.
 * Fetched when the editor opens, so a name entered on someone else's record a moment ago is there.
 * A name typed in this form's other rows is added by the caller (see withTyped).
 */
export function useInstitutions(token) {
  const [lists, setLists] = useState({ training: [], college: [], board: [] });
  useEffect(() => {
    let alive = true;
    Promise.all([
      api('GET', '/hr/institutions?kind=training', null, token).catch(() => ({ names: [] })),
      api('GET', '/hr/institutions?kind=college', null, token).catch(() => ({ names: [] })),
      api('GET', '/hr/institutions?kind=board', null, token).catch(() => ({ names: [] })),
    ]).then(([t, c, b]) => { if (alive) setLists({ training: t.names || [], college: c.names || [], board: b?.names || [] }); });
    return () => { alive = false; };
  }, [token]);
  return lists;
}

/** `names` plus any institutes typed on this form's other rows, without repeats (case aside), the typed ones last. */
export function withTyped(names, typed) {
  const seen = new Set(names.map(n => n.trim().toLowerCase()));
  const out = [...names];
  for (const t of typed.map(x => String(x || '').trim()).filter(Boolean)) {
    const k = t.toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(t); }
  }
  return out;
}
