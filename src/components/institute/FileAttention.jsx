import { useEffect, useState } from 'react';
import { api } from '../../utils/api.js';
import { fileStatus, expiryText } from '../../utils/fileStatus.js';
import { StatusChip, Button } from '../ui/kit.jsx';

/** The firm's files that have expired or end soon, on the Overview. Shows nothing when all is well. */
export default function FileAttention({ instituteId, token, onOpen }) {
  const [files, setFiles] = useState([]);
  useEffect(() => {
    let live = true;
    api('GET', `/files/attention?institute_id=${instituteId}`, null, token).then(r => live && setFiles(r.files || [])).catch(() => {});
    return () => { live = false; };
  }, [instituteId, token]);
  const due = files.map(f => ({ f, s: fileStatus(f.expiry_date) })).filter(x => x.s === 'expired' || x.s === 'expiring');
  if (!due.length) return null;
  return (
    <section className="k-panel" style={{ marginBottom: 16 }} aria-label="Needs attention">
      <header className="k-panel-head">
        <div className="k-panel-titles"><h2 className="k-panel-title">Needs attention</h2>
          <div className="k-panel-sub">{due.length} document{due.length === 1 ? '' : 's'} expired or ending soon</div></div>
        <Button size="sm" onClick={onOpen}>Open Files</Button>
      </header>
      <div className="k-panel-body" style={{ paddingTop: 8 }}>
        {due.slice(0, 6).map(({ f, s }) => (
          <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', fontSize: 13 }}>
            <StatusChip status={s} />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.file_name}</span>
            <span style={{ color: 'var(--text3)' }}>{expiryText(f.expiry_date)}</span>
          </div>))}
        {due.length > 6 && <div style={{ fontSize: 12.5, color: 'var(--text3)', paddingTop: 4 }}>and {due.length - 6} more in Files</div>}
      </div>
    </section>
  );
}
