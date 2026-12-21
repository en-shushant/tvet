/**
 * Files: everything a firm can show, in one place (phase 1 of docs/system-plan.md).
 * Certificates, experience letters, tax clearance, audit reports and NSTB letters are all files of a type,
 * optionally covering fiscal years or linked to assignments or NSTB rows.
 */
import { useState, useEffect, useMemo, useCallback } from 'react';
import { api } from '../../utils/api.js';
import { toast, confirmDialog } from '../ui/Feedback.jsx';
import { FISCAL_YEARS } from '../../constants/data.js';
import { FileViewer, FilePreview, fetchFileBlob, KIND, sizeText } from '../ui/FileViewer.jsx';
import { yearsText } from './ExperienceLetters.jsx';
import { fileStatus, expiryText } from '../../utils/fileStatus.js';
import { Button, Panel, Toolbar, FileCard, FileRow, AddTile, MoreMenu, Dialog } from '../ui/kit.jsx';
import { EmptyState } from '../ui/primitives.jsx';
import { bsDateInput, firstDateError, rangeOrderError } from '../../utils/dateInput.js';
import DateProblem from '../ui/DateProblem.jsx';

const MAX_BYTES = 14 * 1024 * 1024;
const readBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(new Error('Could not read that file.'));
  r.readAsDataURL(file);
});
const urlFor = (f, download) => `/api/files/${f.id}/content${download ? '?download=1' : ''}`;
const GROUPS = ['Registration', 'Tax', 'CTEVT', 'Experience', 'Skill test', 'Other'];

async function saveFile(f, token) {
  const { saveAs } = await import('file-saver');
  saveAs(await fetchFileBlob(urlFor, f, token, true), f.file_name);
}

/** What a file covers, in words: its years, or the assignments / results it is linked to. */
const coverText = (f) => {
  const parts = [];
  if (f.fiscal_years?.length) parts.push(yearsText(f.fiscal_years));
  if (f.links?.length) parts.push(f.links.length === 1 ? f.links[0].name : `${f.links.length} linked`);
  return parts.join(' · ');
};
const dateText = (f) => [f.issue_date && `Issued ${f.issue_date}`, f.expiry_date && `Ends ${f.expiry_date}`].filter(Boolean).join(' · ');
const statusOf = (f) => fileStatus(f.expiry_date);

/** Upload (files given) or change details (file given). */
function DetailsDialog({ institute, types, files, file, startType, onClose, onSaved, token }) {
  const editing = !!file;
  const [type, setType] = useState(file?.type || startType || 'experience');
  const [years, setYears] = useState(() => new Set(file?.fiscal_years || []));
  const [links, setLinks] = useState(() => new Set((file?.links || []).map(l => l.id)));
  const [issue, setIssue] = useState(file?.issue_date || '');
  const [expiry, setExpiry] = useState(file?.expiry_date || '');
  const [name, setName] = useState(file?.file_name || '');
  const [busy, setBusy] = useState(false);
  const t = types.find(x => x.id === type) || {};
  const items = t.links === 'nstb' ? (institute.nstb || []).map(r => ({ id: r.id, label: `${r.occupation} · ${r.level}`, fy: r.fy }))
    : t.links === 'assignment' ? (institute.experience || []).map(e => ({ id: e.id, label: e.assignmentName, fy: e.fy })) : [];
  const knownYears = (institute.taxClearance || []).map(x => x.fy);
  const yearList = [...new Set([...FISCAL_YEARS, ...knownYears])].filter(Boolean).sort().reverse();
  const flip = (set, setter, v) => { const n = new Set(set); n.has(v) ? n.delete(v) : n.add(v); setter(n); };

  const save = async () => {
    const bad = firstDateError([['Issued date', issue], ['Valid until', expiry]]) || rangeOrderError('the issued date', issue, 'The valid-until date', expiry);
    if (bad) { toast(bad, 'error'); return; }
    setBusy(true);
    try {
      const body = { type, fiscal_years: [...years], links: [...links], issue_date: issue || null, expiry_date: expiry || null };
      if (editing) { await api('PUT', `/files/${file.id}`, { ...body, file_name: name }, token); }
      else {
        let n = 0;
        for (const f of files) {
          if (f.size > MAX_BYTES) { toast(`${f.name} is larger than 14 MB.`, 'error'); continue; }
          await api('POST', '/files', { ...body, institute_id: institute.id, file_name: f.name, file_data: await readBase64(f) }, token); n++;
        }
        if (n) toast(n === 1 ? 'File added' : `${n} files added`, 'success');
      }
      onSaved();
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const groups = GROUPS.map(g => ({ g, list: types.filter(x => x.group === g) })).filter(x => x.list.length);
  return (
    <Dialog title={editing ? 'Change details' : files.length === 1 ? `Add ${files[0].name}` : `Add ${files.length} files`} onClose={onClose}
      onSubmit={save} submitLabel={editing ? 'Save' : 'Add'} busy={busy} size="lg">
      <div style={{ display: 'grid', gap: 16 }}>
        {editing && <label className="form-group"><span className="form-label">Name</span><input className="form-input" value={name} onChange={e => setName(e.target.value)} /></label>}
        <label className="form-group"><span className="form-label">What is it?</span>
          <select className="form-input" value={type} onChange={e => setType(e.target.value)}>
            {groups.map(({ g, list }) => <optgroup key={g} label={g}>{list.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</optgroup>)}
          </select></label>
        {(t.links === 'years' || t.expires) && (
          <div><div className="form-label">Fiscal years it covers</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxHeight: 120, overflow: 'auto' }}>
              {yearList.map(y => <button key={y} type="button" aria-pressed={years.has(y)} className={`k-filter${years.has(y) ? ' is-on' : ''}`} onClick={() => flip(years, setYears, y)}>{y}</button>)}
            </div></div>)}
        {t.expires && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label className="form-group"><span className="form-label">Issued (BS, optional)</span><input className="form-input" {...bsDateInput(issue, setIssue)} /><DateProblem value={issue} /></label>
            <label className="form-group"><span className="form-label">Valid until (BS, optional)</span><input className="form-input" {...bsDateInput(expiry, setExpiry)} /><DateProblem value={expiry} /></label>
          </div>)}
        {items.length > 0 && (
          <div><div className="form-label">{t.links === 'nstb' ? 'Which skill test results' : 'Which assignments'} does it cover?</div>
            <div style={{ maxHeight: 220, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
              {items.map(it => (
                <label key={it.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid var(--border)', cursor: 'pointer', fontSize: 13 }}>
                  <input type="checkbox" checked={links.has(it.id)} onChange={() => flip(links, setLinks, it.id)} />
                  <span style={{ flex: 1, minWidth: 0 }}>{it.label}</span><span style={{ color: 'var(--text3)' }}>{it.fy}</span>
                </label>))}
            </div></div>)}
      </div>
    </Dialog>
  );
}

export default function FilesTab({ institute, token, canEdit }) {
  const [data, setData] = useState({ files: [], loaded: false, enabled: true });
  const [types, setTypes] = useState([]);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('all');
  const [layout, setLayout] = useState('grid');
  const [adding, setAdding] = useState(null);     // { files, type }
  const [editing, setEditing] = useState(null);
  const [view, setView] = useState(null);
  const [zipping, setZipping] = useState(false);

  const load = useCallback(async () => {
    try { const r = await api('GET', `/files?institute_id=${institute.id}`, null, token); setData({ files: r.files, enabled: r.enabled, loaded: true }); }
    catch (e) { toast(e.message, 'error'); setData(d => ({ ...d, loaded: true })); }
  }, [institute.id, token]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api('GET', '/files/types', null, token).then(r => setTypes(r.types)).catch(() => {}); }, [token]);

  const typeName = useMemo(() => Object.fromEntries(types.map(t => [t.id, t])), [types]);
  const shown = useMemo(() => data.files.filter(f =>
    (group === 'all' || (group === 'expired' || group === 'expiring' ? fileStatus(f.expiry_date) === group : typeName[f.type]?.group === group)) &&
    (!q || `${f.file_name} ${typeName[f.type]?.label || ''}`.toLowerCase().includes(q.toLowerCase()))), [data.files, group, q, typeName]);
  const counts = useMemo(() => { const m = {}; data.files.forEach(f => { const g = typeName[f.type]?.group || 'Other'; m[g] = (m[g] || 0) + 1; }); return m; }, [data.files, typeName]);
  const statusCount = useMemo(() => ({ expired: data.files.filter(f => fileStatus(f.expiry_date) === 'expired').length, expiring: data.files.filter(f => fileStatus(f.expiry_date) === 'expiring').length }), [data.files]);
  const have = new Set(data.files.map(f => f.type));
  const notAdded = types.filter(t => !have.has(t.id) && ['Registration', 'Tax', 'CTEVT'].includes(t.group));

  const remove = async (f) => {
    if (!(await confirmDialog({ title: 'Remove this file?', message: `${f.file_name} will be deleted. This cannot be undone.`, confirmLabel: 'Remove', danger: true }))) return;
    try { await api('DELETE', `/files/${f.id}`, null, token); toast('File removed', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };
  const zipAll = async () => {
    setZipping(true);
    try {
      const [{ default: JSZip }, { saveAs }] = await Promise.all([import('jszip'), import('file-saver')]);
      const zip = new JSZip(); const used = new Set();
      for (const f of shown) {
        const path = `${typeName[f.type]?.group || 'Other'}/${typeName[f.type]?.label || f.type}/`;
        let n = f.file_name, k = 2; while (used.has(path + n)) n = `${k++}-${f.file_name}`; used.add(path + n);
        zip.file(path + n, await fetchFileBlob(urlFor, f, token, true));
      }
      saveAs(await zip.generateAsync({ type: 'blob' }), `${institute.acronym || institute.name} files.zip`);
    } catch (e) { toast(e.message, 'error'); } finally { setZipping(false); }
  };
  const pick = (type) => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.pdf,.png,.jpg,.jpeg,.doc,.docx,.zip';
    i.onchange = () => i.files.length && setAdding({ files: [...i.files], type }); i.click(); };

  const actions = (f) => <MoreMenu items={[
    { label: 'Download', icon: 'download', onClick: () => saveFile(f, token).catch(e => toast(e.message, 'error')) },
    canEdit && { label: 'Change details', icon: 'edit', onClick: () => setEditing(f) },
    canEdit && { label: 'Remove', icon: 'delete', danger: true, onClick: () => remove(f) },
  ]} />;
  const bySection = GROUPS.map(g => ({ g, list: shown.filter(f => (typeName[f.type]?.group || 'Other') === g) })).filter(s => s.list.length);
  const metaOf = (f) => [typeName[f.type]?.label, coverText(f), dateText(f), sizeText(f.file_size)].filter(Boolean).join(' · ');
  const cardMeta = (f) => [typeName[f.type]?.label, coverText(f) || sizeText(f.file_size), f.expiry_date && expiryText(f.expiry_date)].filter(Boolean).join(' · ');

  return (
    <Panel title="Files" sub="Certificates, letters, tax and audit papers and skill test letters, all in one place"
      actions={<>{shown.length > 0 && <Button size="sm" icon="folder_zip" onClick={zipAll} disabled={zipping}>{zipping ? 'Preparing…' : 'Download all'}</Button>}
        {canEdit && data.enabled && <Button size="sm" kind="primary" icon="upload" onClick={() => pick(group === 'all' ? undefined : types.find(t => t.group === group)?.id)}>Add files</Button>}</>}>
      {!data.enabled && data.loaded && <div className="info-banner" style={{ marginBottom: 12 }}>File storage is not set up on this server yet, so new files cannot be added. Existing files still open.</div>}
      <Toolbar search={q} onSearch={setQ} placeholder="Search files" filter={group} onFilter={setGroup} layout={layout} onLayout={setLayout}
        filters={[{ id: 'all', label: 'All', count: data.files.length }, ...GROUPS.filter(g => counts[g]).map(g => ({ id: g, label: g, count: counts[g] })),
          ...(statusCount.expired ? [{ id: 'expired', label: 'Expired', count: statusCount.expired }] : []), ...(statusCount.expiring ? [{ id: 'expiring', label: 'Expiring', count: statusCount.expiring }] : [])]} />
      {!data.loaded ? <div style={{ color: 'var(--text3)', padding: 24 }}>Loading…</div>
        : !data.files.length ? <EmptyState icon="folder_open" title="No files yet" body="Add the firm’s certificates, experience letters, tax clearance and audit reports here." action={canEdit && data.enabled && <Button kind="primary" icon="upload" onClick={() => pick()}>Add files</Button>} />
        : !shown.length ? <EmptyState icon="search_off" title="No files match" body="Clear the search or pick another group." />
        : bySection.map(({ g, list }) => (
          <section key={g} style={{ marginBottom: 22 }}>
            <h3 style={{ margin: '0 0 10px', fontSize: 12, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text3)' }}>{g} <span style={{ fontWeight: 500 }}>{list.length}</span></h3>
            {layout === 'grid'
              ? <div className="k-filegrid">{list.map(f => (
                <FileCard key={f.id} file={f} name={f.file_name} meta={cardMeta(f)} status={statusOf(f)} actions={actions(f)} onOpen={() => setView(shown.indexOf(f))}
                  thumb={undefined} />))}</div>
              : <div className="k-filelist">{list.map(f => <FileRow key={f.id} file={f} name={f.file_name} meta={metaOf(f)} status={statusOf(f)} actions={actions(f)} onOpen={() => setView(shown.indexOf(f))} />)}</div>}
          </section>))}
      {canEdit && data.enabled && notAdded.length > 0 && data.files.length > 0 && (
        <div style={{ marginTop: 8, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text3)', marginBottom: 8 }}>Not added yet</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{notAdded.map(t => <button key={t.id} type="button" className="k-filter" onClick={() => pick(t.id)}>+ {t.label}</button>)}</div>
        </div>)}
      {adding && <DetailsDialog institute={institute} types={types} files={adding.files} startType={adding.type} token={token} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); load(); }} />}
      {editing && <DetailsDialog institute={institute} types={types} file={editing} token={token} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {view != null && <FileViewer urlFor={urlFor} files={shown} start={view} token={token} onClose={() => setView(null)} onDownload={(f) => saveFile(f, token).catch(e => toast(e.message, 'error'))}
        subtitle={(f) => [typeName[f.type]?.label, coverText(f)].filter(Boolean).join(' · ')} />}
    </Panel>
  );
}
