import RequirementsChecklist from './RequirementsChecklist.jsx';
import BidDocuments from './BidDocuments.jsx';
import PrintPack from './PrintPack.jsx';
import { checklistFigures } from './checklistStatus.js';

/** What the notice asks for and which document answers each line. */
export default function DocumentsStep({ footer, onAttachBid, years, onYears, ...checklistProps }) {
  const f = checklistFigures(checklistProps.reqs, checklistProps.docs, checklistProps.deadline);
  return (
    <>
      <h2 className="tw-panel-title sr-only">Documents</h2>
      <p role="status" style={{ margin: '0 0 14px', fontWeight: 600, fontSize: 14, color: f.missing ? 'var(--error)' : f.expiring ? 'var(--warning)' : 'var(--text)' }}>{f.text}</p>
      <BidDocuments tenderId={checklistProps.tenderId} token={checklistProps.token} canWrite={checklistProps.canWrite} docs={checklistProps.docs}
        deadline={checklistProps.deadline} onAttach={onAttachBid} years={years} onYears={onYears} onRemoveDoc={checklistProps.onRemoveDoc} onPrintMode={checklistProps.onPrintMode} />
      <RequirementsChecklist {...checklistProps} />
      <PrintPack docs={checklistProps.docs} />
      {footer}
    </>
  );
}
