import { useState } from 'react';
import AttachPicker from './AttachPicker.jsx';
import { FileViewer } from '../ui/FileViewer.jsx';
import { StatusChip, Button } from '../ui/kit.jsx';
import { fileStatus, endsBeforeDeadline } from '../../utils/fileStatus.js';
import { FISCAL_YEARS } from '../../constants/data.js';
import { inBidYears } from './checklistStatus.js';
import PrintMark from './PrintMark.jsx';

/** The firm documents a bid carries, in the order a notice usually asks for them. `kinds` are file types from the Files store. */
export const BID_GROUPS = [
  { id: 'experience', title: 'Experience letters', kinds: ['experience', 'completion'] },
  { id: 'nstb', title: 'NSTB letters', kinds: ['nstb'] },
  { id: 'tax', title: 'Tax clearance', kinds: ['tax_clearance'] },
  { id: 'audit', title: 'Audit reports', kinds: ['audit'] },
  { id: 'ctevt', title: 'CTEVT affiliation and renewal', kinds: ['ctevt', 'ctevt_renewal'] },
  { id: 'reg', title: 'Firm registration and renewal', kinds: ['ocr', 'ocr_renewal', 'local', 'local_renewal'] },
  { id: 'vat', title: 'VAT registration and extensions', kinds: ['vat', 'vat_extension'] },
];
const KNOWN = new Set(BID_GROUPS.flatMap(g => g.kinds));

/** Split the bid-wide documents into the groups above; anything else is "Other documents". */
export const groupBidDocs = (docs) => {
  const own = docs.filter(d => d.requirement_id == null);
  const groups = BID_GROUPS.map(g => ({ ...g, docs: own.filter(d => g.kinds.includes(d.kind)) }));
  groups.push({ id: 'other', title: 'Other documents', kinds: [], docs: own.filter(d => !KNOWN.has(d.kind)) });
  return groups;
};

const docStatus = (d, deadline) => {
  const st = fileStatus(d.expiry_date);
  if (st === 'expired') return 'expired';
  if (st === 'expiring' || endsBeforeDeadline(d.expiry_date, deadline)) return 'expiring';
  return d.expiry_date ? 'ready' : null;
};

/**
 * Firm documents for the bid as a whole: experience letters, NSTB, tax clearance, audit, CTEVT, registration, VAT and
 * anything else, picked from the bidding firms' Files. They are not tied to a checklist line.
 */
export default function BidDocuments({ tenderId, token, canWrite, docs = [], deadline, onAttach, onRemoveDoc, years = [], onYears, onPrintMode }) {
  const [picking, setPicking] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [editYears, setEditYears] = useState(false);
  const groups = groupBidDocs(docs);
  const own = docs.filter(d => d.requirement_id == null);
  const options = [...new Set([...(FISCAL_YEARS || []), ...years])].sort().reverse().slice(0, 12);
  const flip = (y) => onYears(years.includes(y) ? years.filter(x => x !== y) : [...years, y]);
  const urlFor = (d, dl) => `/api/tenders/${tenderId}/requirement-docs/${d.id}/file${dl ? '?download=1' : ''}`;
  const download = async (d) => {
    const res = await fetch(urlFor(d, true), { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return;
    const { saveAs } = await import('file-saver');
    saveAs(await res.blob(), d.file_name || d.label);
  };
  return (
    <section className="tw-pack" aria-label="Firm documents for the bid" style={{ marginBottom: 18 }}>
      <div className="tw-section-head" style={{ marginBottom: 8 }}>
        <h3 className="tw-section-title" style={{ fontWeight: 600 }}>Firm documents for the bid</h3>
        <span className="tw-hint">{own.length ? `${own.length} added` : 'Nothing added yet'}</span>
        {canWrite && <Button kind="secondary" size="sm" onClick={() => setPicking(true)}>Add from Files</Button>}
      </div>
      <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 13 }}>
          <span style={{ fontWeight: 600 }}>Fiscal years for this bid:</span>{' '}
          {years.length ? [...years].sort().join(', ') : 'every year'}
          {canWrite && <button type="button" className="tw-link" style={{ marginLeft: 8 }} onClick={() => setEditYears(v => !v)}>{editYears ? 'Done' : 'Change'}</button>}
        </div>
        {editYears && (
          <>
            <div className="tw-hint" style={{ marginTop: 4 }}>Experience letters, NSTB letters, tax clearance and audit reports are limited to these years.</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {options.map(y => (
                <button key={y} type="button" disabled={!canWrite} aria-pressed={years.includes(y)} onClick={() => flip(y)}
                  style={{ padding: '3px 10px', borderRadius: 100, fontSize: 12, cursor: canWrite ? 'pointer' : 'default', border: '1px solid var(--border)', background: years.includes(y) ? 'var(--primary)' : 'var(--bg)', color: years.includes(y) ? '#fff' : 'var(--text)' }}>{y}</button>
              ))}
            </div>
          </>
        )}
      </div>
      {!own.length ? (
        <p className="tw-hint" style={{ margin: 0 }}>Experience letters, NSTB letters, tax clearance, audit reports, CTEVT affiliation and renewal, firm registration and renewal, VAT and date extensions. Add them from the bidding firms’ Files.</p>
      ) : groups.filter(g => g.docs.length).map(g => (
        <div key={g.id} style={{ borderTop: '1px solid var(--border)', padding: '8px 0' }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{g.title} <span className="tw-hint">{g.docs.length}</span></div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            {g.docs.map((d, i) => {
              const st = docStatus(d, deadline);
              return (
                <span key={d.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: 340, border: '1px solid var(--border)', borderRadius: 100, background: 'var(--bg)', fontSize: 12 }}>
                  <button type="button" title={d.file_name || d.label} onClick={() => setViewing({ files: g.docs, start: i })}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 4px 3px 10px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--primary)', minWidth: 0 }}>
                    <span className="material-icons-round" style={{ fontSize: 14 }}>attach_file</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.firm ? `${d.firm} · ` : ''}{d.label}</span>
                  </button>
                  {!inBidYears(d.kind, d.fiscal_years, years) && <span title="Outside the fiscal years chosen for this bid" style={{ color: 'var(--warning)', fontWeight: 700, fontSize: 11, whiteSpace: 'nowrap' }}>Outside years</span>}
                  {st && <StatusChip status={st} />}
                  <PrintMark doc={d} canWrite={canWrite} onChange={onPrintMode} />
                  {canWrite && <button type="button" aria-label={`Remove ${d.label}`} onClick={() => onRemoveDoc(d.id)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text3)', padding: '0 8px 0 2px', display: 'inline-flex' }}>
                    <span className="material-icons-round" style={{ fontSize: 14 }}>close</span></button>}
                </span>
              );
            })}
          </div>
        </div>
      ))}
      {picking && <AttachPicker tenderId={tenderId} token={token} req={{ id: 'bid', label: 'Firm documents' }} attached={own} onClose={() => setPicking(false)} onAttach={onAttach} years={years} />}
      {viewing && <FileViewer urlFor={urlFor} files={viewing.files.map(d => ({ ...d, file_name: d.file_name || d.label }))} start={viewing.start} token={token}
        onClose={() => setViewing(null)} onDownload={download} subtitle={() => ''} />}
    </section>
  );
}
