import { useState } from 'react';

const SHOWN = 8;

/** Find a trade by name or sector and add it. The list is only there while you are looking. */
export default function TradeAdder({ occupations, selected, onAdd }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const needle = q.trim().toLowerCase();
  const found = occupations.filter(o => !selected.includes(o.id)
    && (!needle || o.name.toLowerCase().includes(needle) || (o.sector || '').toLowerCase().includes(needle)));
  const add = (o) => { onAdd(o.id); setQ(''); };
  return (
    <div style={{ position: 'relative', maxWidth: 520 }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
      <input className="tw-in" aria-label="Add a trade" placeholder="Add a trade: type its name or sector" value={q}
        onFocus={() => setOpen(true)} onChange={e => { setQ(e.target.value); setOpen(true); }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (needle && found[0]) add(found[0]); } }} />
      {open && (
        <div style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, top: 36, maxHeight: 300, overflowY: 'auto', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)', padding: 4 }}>
          {found.slice(0, SHOWN).map(o => (
            <button key={o.id} type="button" onClick={() => add(o)}
              style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 0, borderRadius: 6, padding: '7px 9px', font: '13px var(--font)', color: 'var(--text)', cursor: 'pointer' }}>
              {o.name}<span style={{ color: 'var(--text3)', fontSize: 12 }}> · {o.sector}{o.level ? ` · ${o.level}` : ''}</span>
            </button>
          ))}
          {!found.length && <div className="tw-hint" style={{ padding: '7px 9px' }}>No trades match.</div>}
          {found.length > SHOWN && <div className="tw-hint" style={{ padding: '7px 9px' }}>{found.length - SHOWN} more. Keep typing to narrow the list.</div>}
        </div>
      )}
    </div>
  );
}
