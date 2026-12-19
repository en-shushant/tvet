import { PRINT_MODES, resolvePrintMode, printReason } from './printModes.js';

/** The small Print / Check only / Don't print choice on an attached document. */
export default function PrintMark({ doc, canWrite, onChange }) {
  const mode = resolvePrintMode(doc);
  const tone = mode === 'print' ? 'var(--text2)' : 'var(--warning)';
  return (
    <select aria-label={`Print setting for ${doc.label}`} title={printReason(doc) || 'Whether this goes into the printed bid'} value={mode} disabled={!canWrite}
      onChange={e => onChange(doc.id, e.target.value)}
      style={{ fontSize: 11, border: 'none', background: 'transparent', color: tone, fontWeight: mode === 'print' ? 400 : 700, cursor: canWrite ? 'pointer' : 'default', maxWidth: 92 }}>
      {PRINT_MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
    </select>
  );
}
