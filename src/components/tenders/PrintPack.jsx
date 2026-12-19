import { printSplit } from './printModes.js';

/** One list of what goes into the printed bid, what is only checked, and what is left out. */
export default function PrintPack({ docs = [] }) {
  const s = printSplit(docs);
  if (!docs.length) return null;
  const group = (title, hint, list) => !list.length ? null : (
    <div style={{ borderTop: '1px solid var(--border)', padding: '8px 0' }}>
      <div style={{ fontWeight: 600, fontSize: 13 }}>{title} <span className="tw-hint">{list.length} · {hint}</span></div>
      <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 13 }}>
        {list.map(d => <li key={d.id}>{d.firm ? `${d.firm} · ` : ''}{d.label}</li>)}
      </ul>
    </div>
  );
  return (
    <section className="tw-pack" aria-label="What to print" style={{ marginTop: 18 }}>
      <div className="tw-section-head" style={{ marginBottom: 6 }}>
        <h3 className="tw-section-title" style={{ fontWeight: 600 }}>What to print</h3>
        <span className="tw-hint">{s.print.length} to print</span>
      </div>
      {group('Print these', 'go into the pack', s.print)}
      {group('Checked, not printed', 'kept out of the pack, still checked for expiry', s.check)}
      {group('Do not print', 'left out of the pack', s.skip)}
    </section>
  );
}
