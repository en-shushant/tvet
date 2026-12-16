import RequirementsChecklist from './RequirementsChecklist.jsx';

/** What the notice asks for and which document answers each line. */
export default function DocumentsStep({ footer, ...checklistProps }) {
  return (
    <>
      <h2 className="tw-panel-title">Documents</h2>
      <p className="tw-panel-lede">Each line of the notice and the document that answers it. Attach from the firm’s Files, tick lines that need nothing attached, and watch for anything expired or ending before the deadline.</p>
      <RequirementsChecklist {...checklistProps} />
      {footer}
    </>
  );
}
