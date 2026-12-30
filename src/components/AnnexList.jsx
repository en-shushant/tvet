import { useEffect, useRef, useState } from 'react';
import { toRows, fromRows, rowNumbers, notListed } from '../utils/annexRows.js';

/**
 * The annexes, one row each. Enter adds the next, Backspace on an empty row removes it, and pasting
 * several lines makes several rows. `value` and `onChange` use the stored strings ("-" = sub-annex).
 */
export default function AnnexList({ value, onChange, numbering = 'num', disabled, onFocusRow, checklist = [] }) {
  const rows = toRows(value.length ? value : ['']);
  const numbers = rowNumbers(rows, numbering);
  const inputs = useRef([]);
  const [focus, setFocus] = useState(null);
  useEffect(() => { if (focus != null) { inputs.current[focus]?.focus(); setFocus(null); } }, [focus]);

  const put = (next) => onChange(fromRows(next));
  const set = (i, patch) => { put(rows.map((r, n) => (n === i ? { ...r, ...patch } : r))); onFocusRow?.(i); };
  const insert = (i) => { put([...rows.slice(0, i), { title: '', sub: !!rows[i - 1]?.sub }, ...rows.slice(i)]); setFocus(i); onFocusRow?.(i); };
  const remove = (i) => { put(rows.filter((_, n) => n !== i)); setFocus(Math.max(i - 1, 0)); };
  const move = (i, by) => { const next = [...rows]; [next[i], next[i + by]] = [next[i + by], next[i]]; put(next); };
  const paste = (i, e) => {
    const text = e.clipboardData?.getData('text') || '';
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) return;
    e.preventDefault();
    const added = toRows(lines).map(r => ({ ...r, title: r.title.trim() }));
    put([...rows.slice(0, i), ...(rows[i].title.trim() ? [rows[i]] : []), ...added, ...rows.slice(i + 1)]);
  };
  const extra = notListed(value, checklist);
  const tool = (label, icon, onClick, off) => (
    <button type="button" className="tw-x" aria-label={label} title={label} disabled={disabled || off} style={off ? { opacity: .3 } : undefined} onClick={onClick}>
      <span className="material-icons-round" aria-hidden="true" style={{ fontSize: 17 }}>{icon}</span>
    </button>
  );

  return (
    <div>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
        {rows.map((r, i) => {
          const sub = r.sub && i > 0;
          return (
            <li key={i} style={{ display: 'flex', alignItems: 'center', gap: 2, paddingLeft: sub ? 28 : 0 }}>
              <span style={{ minWidth: 34, fontSize: 12, color: 'var(--text3)', fontVariantNumeric: 'tabular-nums' }}>{numbers[i]}</span>
              <input ref={el => { inputs.current[i] = el; }} className="tw-in" style={{ flex: 1, minWidth: 0 }} aria-label={`Annex ${numbers[i]}`}
                placeholder="Name of the annex" value={r.title} disabled={disabled} maxLength={160}
                onFocus={() => onFocusRow?.(i)} onChange={e => set(i, { title: e.target.value })} onPaste={e => paste(i, e)}
                onKeyDown={e => {
                  if (e.key === 'Enter') { e.preventDefault(); insert(i + 1); }
                  else if (e.key === 'Backspace' && !r.title && rows.length > 1) { e.preventDefault(); remove(i); }
                }} />
              {tool(sub ? 'Make it a main annex' : 'Make it a sub-annex', sub ? 'format_indent_decrease' : 'format_indent_increase', () => set(i, { sub: !sub }), i === 0)}
              {tool('Move up', 'arrow_upward', () => move(i, -1), i === 0)}
              {tool('Move down', 'arrow_downward', () => move(i, 1), i === rows.length - 1)}
              {tool(`Remove annex ${numbers[i]}`, 'close', () => remove(i), rows.length === 1)}
            </li>
          );
        })}
      </ol>
      {!disabled && <div style={{ display: 'flex', gap: 14, marginTop: 8, flexWrap: 'wrap' }}>
        <button type="button" className="tw-link" onClick={() => insert(rows.length)}>+ Add annex</button>
        {extra.length > 0 && <button type="button" className="tw-link"
          onClick={() => put([...rows.filter(r => r.title.trim()), ...extra.map(title => ({ title, sub: false }))])}>
          Add {extra.length} from the Documents checklist</button>}
      </div>}
    </div>
  );
}
