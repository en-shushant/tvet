import { useEffect, useState } from 'react';
import { lazyChunk } from '../../utils/lazyChunk.js';
import { putTenderContext, buildReportContext } from '../../utils/tenderContext.js';
import { defaultFamilyFor } from '../../reports/catalog.js';
import { Button } from '../ui/kit.jsx';

const ReportsView = lazyChunk(() => import('../ReportsView.jsx'));

/**
 * The report builder, opened inside the tender instead of on the Reports page. It is set up for this bidder and
 * this notice the same way, and "Save to tender" files the document here and brings you back to the list.
 */
export default function InlineReport({ tender, bidder, kind, familyId, institutes, clients, onClose, onSaved }) {
  // Written before the builder mounts: it reads and clears the handoff once, on its first render with the firm list.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    putTenderContext(buildReportContext(tender, kind, bidder, familyId, defaultFamilyFor(kind)));
    setReady(true);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- once: a later run would leave a stale handoff for the Reports page
  return (
    <div>
      <div className="tw-section-head" style={{ marginBottom: 10 }}>
        <Button kind="quiet" size="sm" icon="arrow_back" onClick={onClose}>Back to the documents</Button>
        <span className="tw-hint">Building the {kind} for {bidder?.display_name}</span>
      </div>
      {ready && <ReportsView embedded institutes={institutes} clients={clients} onBackToTender={onSaved} />}
    </div>
  );
}
