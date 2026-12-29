import { useState } from 'react';
import { ANSWERED_BY, STANDARD_REQUIREMENTS, packFigures } from './pack.js';
import Select from '../ui/Select.jsx';
import AttachPicker from './AttachPicker.jsx';
import { FileViewer } from '../ui/FileViewer.jsx';
import { fileStatus, endsBeforeDeadline, expiryText } from '../../utils/fileStatus.js';
import { StatusChip } from '../ui/kit.jsx';
import { lineStatus } from './checklistStatus.js';
import PrintMark from './PrintMark.jsx';

/** A warning for an attached document that has ended, or ends before the notice's deadline. */
const expiryWarning = (d, deadline) => {
  const st = fileStatus(d.expiry_date);
  if (st === 'expired') return { text: 'Expired', tone: 'var(--error)', title: `${d.label} ${expiryText(d.expiry_date)}` };
  if (endsBeforeDeadline(d.expiry_date, deadline)) return { text: 'Ends before deadline', tone: 'var(--warning)', title: `${d.label} ${expiryText(d.expiry_date)}, before the submission deadline` };
  if (st === 'expiring') return { text: 'Ending soon', tone: 'var(--warning)', title: `${d.label} ${expiryText(d.expiry_date)}` };
  return null;
};

/**
 * What the notice requires, one line each, and what answers it. A mandatory
 * line that is not met shows on the tender's summary.
 */
export default function RequirementsChecklist({ reqs, canWrite, onAdd, onUpdate, onRemove, templates = [], onSaveTemplate, onApplyTemplate, tenderId, token, docs = [], deadline, onAttach, onRemoveDoc, onPrintMode }) {
  const [picking, setPicking] = useState(null);   // the requirement being answered
  const [viewing, setViewing] = useState(null);   // { files, start }
  const docUrl = (d, download) => `/api/tenders/${tenderId}/requirement-docs/${d.id}/file${download ? '?download=1' : ''}`;
  const saveDoc = async (d) => {
    const res = await fetch(docUrl(d, true), { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return;
    const { saveAs } = await import('file-saver');
    saveAs(await res.blob(), d.file_name || d.label);
  };
  const [label, setLabel] = useState('');
  const [naming, setNaming] = useState(false);
  const [tplName, setTplName] = useState('');
  const f = packFigures([], reqs);
  const [show, setShow] = useState('all');
  const [editing, setEditing] = useState(null);   // the line whose settings are open
  const isTodo = (r) => { const st = lineStatus(r, docs, deadline); return st ? st !== 'ready' : !r.met; };
  const todo = reqs.filter(isTodo);
  const listed = show === 'todo' ? todo : show === 'done' ? reqs.filter(r => !isTodo(r)) : reqs;
  const add = async () => { const v = label.trim(); if (!v) return; await onAdd([{ label: v }]); setLabel(''); };
  return (
    <section className="tw-pack" aria-label="Notice requirements checklist">
      <div className="tw-section-head" style={{ marginBottom: 8 }}>
        <h3 className="tw-section-title" style={{ fontWeight: 600 }}>Requirements checklist</h3>
        <span className="tw-hint">{reqs.length ? `${f.mandatoryMet} of ${f.mandatoryMet + f.mandatoryOpen} mandatory met` : 'Nothing listed yet'}</span>
      </div>
      {canWrite && (templates.length > 0 || reqs.length > 0) && (
        <div className="tw-tpl">
          {templates.length > 0 && (
            <Select className="tw-in" style={{ width: 'auto', minWidth: 200 }} aria-label="Start from a template" value=""
              onChange={e => { if (e.target.value) onApplyTemplate(e.target.value); }}>
              <option value="">Start from a template…</option>
              {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          )}
          {reqs.length > 0 && !naming && <button type="button" className="tw-link" onClick={() => setNaming(true)}>Save this checklist as a template</button>}
          {naming && (
            <>
              <input className="tw-in" style={{ width: 220 }} placeholder="Template name" aria-label="Template name" value={tplName}
                onChange={e => setTplName(e.target.value)} />
              <button type="button" className="tw-link" disabled={!tplName.trim()}
                onClick={async () => { await onSaveTemplate(tplName.trim()); setNaming(false); setTplName(''); }}>Save</button>
              <button type="button" className="tw-link" onClick={() => { setNaming(false); setTplName(''); }}>Cancel</button>
            </>
          )}
        </div>
      )}
      {reqs.length === 0 && canWrite && (
        <p className="tw-hint" style={{ margin: '0 0 8px' }}>
          List what the notice asks for so nothing is missed at submission.{' '}
          <button type="button" className="tw-link" onClick={() => onAdd(STANDARD_REQUIREMENTS.map(l => ({ label: l })))}>
            Add the standard Bolpatra items</button>
        </p>
      )}
      {reqs.length > 3 && (
        <div className="tw-seg" role="group" aria-label="Show requirements" style={{ marginBottom: 8 }}>
          {[['all', 'All', reqs.length], ['todo', 'To do', todo.length], ['done', 'Done', reqs.length - todo.length]].map(([k, l, n]) => (
            <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)}>{l}<span className="tw-seg-n">{n}</span></button>))}
        </div>
      )}
      <ul className="tw-pack-list">
        {listed.map(r => (
          <li key={r.id} className={`tw-pack-row${r.met ? ' is-done' : ''}`} style={{ flexWrap: 'wrap' }}>
            <label className="tw-pack-on">
              <input type="checkbox" checked={!!r.met} disabled={!canWrite}
                onChange={e => onUpdate(r.id, { met: e.target.checked })} aria-label={`${r.label} is met`} />
            </label>
            <div className="tw-pack-name">
              <span>{r.label}</span>
              {(r.mandatory || r.answered_by) && <span className="tw-hint">{[r.mandatory && 'Mandatory', r.answered_by].filter(Boolean).join(' · ')}</span>}
            {(docs.filter(d => d.requirement_id === r.id)).length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {docs.filter(d => d.requirement_id === r.id).map((d, i, all) => (
                  <span key={d.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, maxWidth: 300, border: '1px solid var(--border)', borderRadius: 100, background: 'var(--bg)', fontSize: 12 }}>
                    <button type="button" title={d.file_name || d.label} onClick={() => setViewing({ files: all, start: i })}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 4px 3px 10px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--primary)', minWidth: 0 }}>
                      <span className="material-icons-round" style={{ fontSize: 14 }}>attach_file</span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.label}</span>
                      {(() => { const w = expiryWarning(d, deadline); return w ? <span title={w.title} style={{ color: w.tone, fontWeight: 700, fontSize: 11, whiteSpace: 'nowrap' }}>· {w.text}</span> : null; })()}
                    </button>
                    <PrintMark doc={d} canWrite={canWrite} onChange={onPrintMode} />
                    {canWrite && <button type="button" aria-label={`Detach ${d.label}`} onClick={() => onRemoveDoc(d.id)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text3)', padding: '0 8px 0 2px', display: 'inline-flex' }}>
                      <span className="material-icons-round" style={{ fontSize: 14 }}>close</span></button>}
                  </span>
                ))}
              </div>
            )}
            </div>
            {(() => { const st = lineStatus(r, docs, deadline); return st ? <StatusChip status={st} /> : null; })()}
            {canWrite && tenderId && <button type="button" className="tw-link" onClick={() => setPicking(r)}>Attach</button>}
            {canWrite && <button type="button" className="tw-x" aria-label={`Settings for ${r.label}`} aria-expanded={editing === r.id}
              onClick={() => setEditing(editing === r.id ? null : r.id)}><span className="material-icons-round" style={{ fontSize: 18 }}>more_horiz</span></button>}
            {editing === r.id && (
              <div style={{ flexBasis: '100%', gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', paddingLeft: 28, fontSize: 13 }}>
                <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={!!r.mandatory}
                  onChange={e => onUpdate(r.id, { mandatory: e.target.checked })} /> Mandatory</label>
                <Select className="tw-in" style={{ width: 'auto', minWidth: 160 }} aria-label={`Answered by for ${r.label}`}
                  value={r.answered_by || ''} onChange={e => onUpdate(r.id, { answered_by: e.target.value || null })}>
                  <option value="">Answered by…</option>
                  {ANSWERED_BY.map(a => <option key={a} value={a}>{a}</option>)}
                </Select>
                <button type="button" className="tw-link tw-link-danger" onClick={() => onRemove(r.id)}>Remove this line</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {canWrite && (
        <div className="tw-pack-add">
          <input className="tw-in" placeholder="Add a requirement from the notice" value={label} aria-label="New requirement"
            onChange={e => setLabel(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
          <button type="button" className="tw-link" onClick={add} disabled={!label.trim()}>Add</button>
        </div>
      )}
      {picking && <AttachPicker tenderId={tenderId} token={token} req={picking} attached={docs.filter(d => d.requirement_id === picking.id)} onClose={() => setPicking(null)}
        onAttach={(items) => onAttach(picking.id, items)} />}
      {viewing && <FileViewer urlFor={docUrl} files={viewing.files.map(d => ({ ...d, file_name: d.file_name || d.label }))} start={viewing.start} token={token}
        onClose={() => setViewing(null)} onDownload={saveDoc} subtitle={() => ''} />}
    </section>
  );
}
