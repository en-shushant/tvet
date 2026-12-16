import { useState, useEffect, useMemo } from 'react';
import { usePagination } from '../utils/hooks.js';
import Pagination from './ui/Pagination.jsx';
import Modal from './ui/Modal.jsx';
import { ErrorBanner } from './ui/Modal.jsx';
import { Btn, MdTextField, MdSelect, MdOption } from '../md.jsx';
import LocationsEditor from './LocationsEditor.jsx';
import { CLIENT_TYPES, TRAINING_TYPES, TRAINING_TYPES_DEFAULT, SECTORS, NSTB_LEVELS, INSTITUTE_TYPES, INSTITUTE_STATUSES, AFFILIATION_TYPES, LOCAL_LEVEL_TYPES, FISCAL_YEARS, OCCUPATIONS, getTrainingTypes, saveTrainingTypes, setTrainingTypesVar, getFiscalYears, saveFiscalYears, setFiscalYearsVar, getCurrentFY, saveCurrentFY, notifyMasterData } from '../constants/data.js';
import { api, clientToAPI, normClient, GON_LOGO, clientLogoOf } from '../utils/api.js';
import { getSession } from '../utils/auth.js';
import { uid } from '../utils/format.js';
import { confirmDialog, toast } from './ui/Feedback.jsx';
import OfficeSetup from './OfficeSetup.jsx';
import { PageHeader, PillTabs } from './ui/primitives.jsx';
import { useOccupations } from '../utils/useMasterData.js';
import Select from './ui/Select.jsx';
import NepaliInput from './ui/NepaliInput.jsx';


/**
 * The three modal forms live here, at module scope, not inside MasterData.
 *
 * Defined inside the component they were a new function identity on every
 * render, so React saw a different component type each time, unmounted the
 * open modal and mounted a fresh one — taking the half-typed form state with
 * it. Any parent re-render while a modal was open (a finishing fetch, an error
 * banner, a tool list arriving) silently reset the fields.
 *
 * They close over nothing but imported constants, so hoisting is enough.
 */
const ClientForm = ({client, onSave, onClose}) => {
  const [form, setForm] = useState(client || {fullName:'', shortName:'', type:'Government', address:'', remarks:'', phone:'', email:'', website:'', signatoryName:'', signatoryPosition:'', letterhead:null, logo:null, useGonLogo:false, nameNp:'', addressNp:'', includesOjt:false});
  const set = (k,v) => { setForm(f=>({...f,[k]:v})); setFieldErr(e=>({...e,[k]:''})); };
  const [fieldErr, setFieldErr] = useState({});
  const [logoUrl, setLogoUrl] = useState('');
  const [fetchingLogo, setFetchingLogo] = useState(false);
  const [logoErr, setLogoErr] = useState('');
  const fetchLogo = async () => {
    if (!logoUrl.trim()) return;
    setFetchingLogo(true); setLogoErr('');
    try {
      const r = await api('POST', '/clients/logo-from-url', { url: logoUrl.trim() }, getSession()?.token);
      set('logo', r.logo); setLogoUrl('');
    } catch (e) { setLogoErr(e.message || 'Could not fetch that image.'); }
    finally { setFetchingLogo(false); }
  };
  const submit = () => {
    const e = {};
    if (!String(form.fullName || '').trim()) e.fullName = 'Enter the client’s official full name.';
    if (!String(form.shortName || '').trim()) e.shortName = 'Enter a short name, e.g. FEB. It is what lists and reports show.';
    setFieldErr(e);
    if (!Object.keys(e).length) onSave(form);
  };
  return (
    <Modal title={client ? 'Edit client' : 'Add new client'} onClose={onClose}
      footer={<>
        <Btn className="btn btn-secondary" onClick={onClose}>Cancel</Btn>
        <Btn className="btn btn-primary" onClick={submit}>Save client</Btn>
      </>}>
      {!client && <p className="tw-hint" style={{marginTop:0}}>Only the full name and short name are required.</p>}
      <div className="form-section-head">Identity</div>
      <div className="form-group">
        <MdTextField label="Full name *" value={form.fullName} error={!!fieldErr.fullName} error-text={fieldErr.fullName || ''}
          onChange={e=>set('fullName',e.target.value)} placeholder="Official full name"/>
      </div>
      <div className="form-row form-row-2">
        <div className="form-group">
          <MdTextField label="Short name / acronym *" value={form.shortName} error={!!fieldErr.shortName} error-text={fieldErr.shortName || ''} onChange={e=>set('shortName',e.target.value)} placeholder="e.g. PCTVET, FEB"/>
        </div>
        <div className="form-group">
          <MdSelect label="Client type" value={form.type} onChange={e=>set('type',e.target.value)}>
            {CLIENT_TYPES.map(t=><MdOption key={t} value={t}>{t}</MdOption>)}
          </MdSelect>
        </div>
      </div>
      <div className="form-section-head">Contact</div>
      <div className="form-group">
        <MdTextField label="Address" value={form.address||''} onChange={e=>set('address',e.target.value)}/>
      </div>
      <div className="form-row form-row-3">
        <div className="form-group">
          <MdTextField label="Phone" value={form.phone||''} onChange={e=>set('phone',e.target.value)} placeholder="Office phone number"/>
        </div>
        <div className="form-group">
          <MdTextField type="email" label="Email" value={form.email||''} onChange={e=>set('email',e.target.value)} placeholder="Office email"/>
        </div>
        <div className="form-group">
          <MdTextField label="Fax (optional)" value={form.fax||''} onChange={e=>set('fax',e.target.value)} placeholder="Printed on EOI letters of application"/>
        </div>
      </div>
      <div className="form-group">
        <MdTextField label="Website (optional)" value={form.website||''} onChange={e=>set('website',e.target.value)} placeholder="https://"/>
      </div>

      {/* Letter generation fields */}
      <div className="form-section-head">Letters and reports</div>
      <div style={{margin:'0 0 10px'}}>
        <div style={{fontSize:12, color:'var(--text3)', marginBottom:12}}>
          Used in the recipient and signature blocks when generating shortlisting letters for this organization.
        </div>
        <div className="form-row form-row-2">
          <div className="form-group">
            <label>Name in Nepali (नाम)</label>
            <NepaliInput className="tw-in" value={form.nameNp||''} onChange={e=>set('nameNp',e.target.value)} placeholder="e.g. nagarjun nagarpalika → नागार्जुन नगरपालिका"/>
          </div>
          <div className="form-group">
            <label>Address in Nepali (ठेगाना)</label>
            <NepaliInput className="tw-in" value={form.addressNp||''} onChange={e=>set('addressNp',e.target.value)} placeholder="e.g. kathmandu → काठमाडौँ"/>
          </div>
        </div>
        <div style={{fontSize:12, color:'var(--text3)', marginTop:-4, marginBottom:12}}>
          Shown in the letter's श्री … block. Falls back to the English name and address when blank.
        </div>
        <div className="form-row form-row-2">
          <div className="form-group">
            <MdTextField label="Authorized Signatory Name" value={form.signatoryName||''} onChange={e=>set('signatoryName',e.target.value)} placeholder="e.g. Ram Prasad Sharma"/>
          </div>
          <div className="form-group">
            <MdTextField label="Signatory Position / Designation" value={form.signatoryPosition||''} onChange={e=>set('signatoryPosition',e.target.value)} placeholder="e.g. Project Director"/>
          </div>
        </div>
        <label style={{display:'flex', alignItems:'flex-start', gap:10, padding:'10px 12px',
          border:'1px solid var(--border)', borderRadius:8, marginBottom:14, cursor:'pointer'}}>
          <input type="checkbox" style={{marginTop:2, flex:'none', width:16, height:16}} checked={!!form.includesOjt}
            onChange={e=>set('includesOjt', e.target.checked)}/>
          <span style={{flex:1, minWidth:0}}>
            <span style={{fontWeight:600, fontSize:13}}>Assignments include on-the-job training</span>
            <span style={{display:'block', fontSize:12, color:'var(--text3)', marginTop:2}}>
              Tick for projects that run an OJT phase — EVENT, RERP/SAMRIDDHI and ENSSURE.
              The 3(B) services templates then include the OJT step for this client's assignments.
            </span>
          </span>
        </label>
        <div className="form-group">
          <label>Client logo <span style={{fontWeight:400,color:'var(--text3)'}}>(optional — shown beside the client’s name)</span></label>
          <label style={{display:'flex', alignItems:'center', gap:10, margin:'6px 0 10px', cursor:'pointer', fontSize:13}}>
            <input type="checkbox" checked={!!form.useGonLogo} onChange={e=>set('useGonLogo', e.target.checked)}/>
            <span><strong>Use the Government of Nepal logo (GoN)</strong>
              <span style={{display:'block', fontSize:12, color:'var(--text3)'}}>For ministries, boards and offices of the government. Assigned automatically; no upload needed.</span></span>
          </label>
          {form.useGonLogo ? (
            <div style={{display:'flex', alignItems:'center', gap:10}}>
              <img src={GON_LOGO} alt="Government of Nepal emblem" style={{height:48, width:48, objectFit:'contain'}} onError={e=>{ e.currentTarget.style.display='none'; }}/>
              <span style={{fontSize:12, color:'var(--text3)'}}>Government of Nepal emblem</span>
            </div>
          ) : (
            <div style={{display:'flex', alignItems:'center', gap:12}}>
              {form.logo && <img src={form.logo} alt="client logo" style={{height:48, maxWidth:120, objectFit:'contain', border:'1px solid var(--border)', borderRadius:6, background:'#fff', padding:4}}/>}
              <label style={{cursor:'pointer'}}>
                <input type="file" accept="image/*" style={{display:'none'}} onChange={e=>{
                  const file=e.target.files[0]; e.target.value=''; if(!file) return;
                  const reader=new FileReader();
                  reader.onload=ev=>set('logo',ev.target.result);
                  reader.readAsDataURL(file);
                }}/>
                <span className="btn btn-secondary btn-sm">{form.logo ? <><span className="material-icons-round" style={{fontSize:14,verticalAlign:'middle',marginRight:4}}>sync</span>Change logo</> : <><span className="material-icons-round" style={{fontSize:14,verticalAlign:'middle',marginRight:4}}>photo_camera</span>Upload logo</>}</span>
              </label>
              {form.logo && <button type="button" className="btn btn-ghost btn-sm" onClick={()=>set('logo',null)}><span className="material-icons-round" style={{fontSize:14,verticalAlign:'middle',marginRight:4}}>close</span>Remove</button>}
            </div>
          )}
          {!form.useGonLogo && (
            <div style={{display:'flex', gap:8, alignItems:'center', marginTop:10}}>
              <input className="tw-in" style={{flex:1}} value={logoUrl} placeholder="…or paste the logo’s web address, e.g. https://example.gov.np/logo.png"
                aria-label="Logo web address" onChange={e=>{ setLogoUrl(e.target.value); setLogoErr(''); }}
                onKeyDown={e=>{ if (e.key === 'Enter') { e.preventDefault(); fetchLogo(); } }}/>
              <Btn className="btn btn-secondary btn-sm" disabled={!logoUrl.trim() || fetchingLogo} onClick={fetchLogo}>
                {fetchingLogo ? 'Fetching…' : 'Fetch from address'}</Btn>
            </div>
          )}
          {logoErr && <div role="alert" style={{fontSize:12, color:'#c0391e', marginTop:4}}>{logoErr}</div>}
          <div className="input-hint">Square or wide PNG/JPG with a clear background works best. Max ~500 KB.</div>
        </div>
      </div>

      <div className="form-group">
        <MdTextField type="textarea" label="Remarks" value={form.remarks||''} onChange={e=>set('remarks',e.target.value)} rows={2}/>
      </div>
    </Modal>
  );
};

/**
 * Reconcile one typed-in client name.
 *
 * Two different jobs behind one button, and the modal has to make clear which
 * one is happening. When the name already matches a client in master data
 * there is nothing to fill in — the records just get pointed at it, and
 * offering a form here would invite a duplicate of the very thing being
 * matched. Only a genuinely missing client asks for details.
 *
 * Kept at module scope, like the other forms in this file: declared inside
 * MasterData it would be a new component type on every render, so React would
 * discard the DOM and every keystroke with it.
 */
const AdoptClientModal = ({ state, setState, busy, onConfirm }) => {
  const { row, form } = state;
  const set = (k, v) => setState(s => ({ ...s, form: { ...s.form, [k]: v } }));
  const existing = !!row.match_id;
  const canSave = existing || !!form.shortName.trim();

  return (
    <Modal title={existing ? 'Link to an existing client' : 'Add client to master data'}
      onClose={() => setState(null)}
      footer={<>
        <Btn className="btn btn-secondary" onClick={() => setState(null)}>Cancel</Btn>
        <Btn className="btn btn-primary" disabled={busy || !canSave} onClick={() => onConfirm(form)}>
          {busy ? 'Working…' : existing ? 'Link records' : 'Add and link'}
        </Btn>
      </>}>
      <p style={{fontSize:13, color:'var(--text2)', margin:'0 0 14px'}}>
        <strong>{row.name}</strong> was typed into {row.uses} record{row.uses === 1 ? '' : 's'}.
        {existing
          ? <> It already exists in master data as <strong>{row.match_short_name}</strong>, so those
              records will be pointed at it rather than a second copy being created.</>
          : <> Adding it here will also point those records at the new client, so the
              name stops being free text.</>}
      </p>
      {!existing && (
        <>
          <div className="form-group">
            <MdTextField label="Full name *" value={form.fullName}
              onChange={e => set('fullName', e.target.value)}/>
          </div>
          <div className="form-row form-row-2">
            <div className="form-group">
              <MdTextField label="Short name / acronym *" value={form.shortName}
                onChange={e => set('shortName', e.target.value)} placeholder="e.g. PCTVET"/>
            </div>
            <div className="form-group">
              <MdSelect label="Client type" value={form.type} onChange={e => set('type', e.target.value)}>
                {CLIENT_TYPES.map(t => <MdOption key={t} value={t}>{t}</MdOption>)}
              </MdSelect>
            </div>
          </div>
          <div className="form-group">
            <MdTextField label="Address" value={form.address}
              onChange={e => set('address', e.target.value)}/>
          </div>
        </>
      )}
    </Modal>
  );
};

const OccupationForm = ({occ, onSave, onClose}) => {
  const [form, setForm] = useState(occ || {name:'', sector: SECTORS[0]||'', duration:'', level:''});
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  return (
    <Modal title={occ ? 'Edit occupation' : 'Add occupation'} onClose={onClose}
      footer={<>
        <Btn className="btn btn-secondary" onClick={onClose}>Cancel</Btn>
        <Btn className="btn btn-primary" onClick={()=>onSave(form)}>Save</Btn>
      </>}>
      <div className="form-group">
        <MdTextField label="Occupation name *" value={form.name} onChange={e=>set('name',e.target.value)} placeholder="Full occupation name"/>
      </div>
      <div className="form-row form-row-2">
        <div className="form-group">
          <MdSelect label="Sector *" value={form.sector} onChange={e=>set('sector',e.target.value)}>
            {SECTORS.map(s=><MdOption key={s} value={s}>{s}</MdOption>)}
          </MdSelect>
        </div>
        <div className="form-group">
          <MdSelect label="Level (optional)" value={form.level||''} onChange={e=>set('level',e.target.value)}>
            <MdOption value="">— Not specified —</MdOption>
            <MdOption value="N/A">N/A</MdOption>
            <MdOption value="Level 1">Level 1</MdOption>
            <MdOption value="Level 2">Level 2</MdOption>
            <MdOption value="Level 3">Level 3</MdOption>
            <MdOption value="Professional">Professional</MdOption>
          </MdSelect>
        </div>
      </div>
      <div className="form-group">
        <MdTextField type="number" label="Duration (hrs) (optional)" value={form.duration||''} onChange={e=>set('duration',e.target.value)} placeholder="e.g. 390"/>
      </div>
    </Modal>
  );
};

const ToolForm = ({tool, onSave, onClose}) => {
  const [form, setForm] = useState(tool || {name:'', description:'', unit:'', quantity:'', ownership:'Own', type:'Tool', remarks:''});
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  return (
    <Modal title={tool ? 'Edit item' : 'Add tool / consumable'} onClose={onClose}
      footer={<>
        <Btn className="btn btn-secondary" onClick={onClose}>Cancel</Btn>
        <Btn className="btn btn-primary" onClick={()=>onSave(form)}>Save</Btn>
      </>}>
      <div className="form-row form-row-2">
        <div className="form-group">
          <MdTextField label="Name *" value={form.name||''} onChange={e=>set('name',e.target.value)} placeholder="e.g. Wire Stripper"/>
        </div>
        <div className="form-group">
          <MdTextField label="Description" value={form.description||''} onChange={e=>set('description',e.target.value)} placeholder="e.g. 6 inch insulated handle"/>
        </div>
      </div>
      <div className="form-row form-row-2">
        <div className="form-group">
          <MdTextField label="Unit" value={form.unit||''} onChange={e=>set('unit',e.target.value)} placeholder="e.g. Piece, Meter, Set"/>
        </div>
        <div className="form-group">
          <MdTextField type="number" label="Quantity" value={form.quantity||''} onChange={e=>set('quantity',e.target.value)} placeholder="e.g. 10"/>
        </div>
      </div>
      <div className="form-row form-row-2">
        <div className="form-group">
          <MdSelect label="Ownership" value={form.ownership||'Own'} onChange={e=>set('ownership',e.target.value)}>
            <MdOption value="Own">Own</MdOption>
            <MdOption value="Rented">Rented</MdOption>
          </MdSelect>
        </div>
        <div className="form-group">
          <MdSelect label="Type" value={form.type||'Tool'} onChange={e=>set('type',e.target.value)}>
            <MdOption value="Tool">Tool</MdOption>
            <MdOption value="Consumable">Consumable</MdOption>
            <MdOption value="Safety Tool">Safety Tool</MdOption>
            <MdOption value="Stationery">Stationery</MdOption>
          </MdSelect>
        </div>
      </div>
      <div className="form-group">
        <MdTextField label="Remarks" value={form.remarks||''} onChange={e=>set('remarks',e.target.value)}/>
      </div>
    </Modal>
  );
};


function MasterData({institutes = [], clients, onUpdateClients, token, isAdmin, isEditor, isSuperAdmin, onGoToClients, initialTab, onTabChange, onViewHandled}) {
  // Deep-linked from the command palette (#master/tools and friends), so
  // "go to tools" lands on the tab rather than on Clients.
  // 'newclient' (from search) is the Clients tab with the add form already open.
  const routeTab = initialTab === 'newclient' ? 'clients' : initialTab;
  const [tab, setTab] = useState(routeTab || 'clients');
  // Follow the address (sidebar, back button, reload) as well as the pills.
  useEffect(() => { setTab(routeTab || 'clients'); }, [routeTab]);
  const [clientModal, setClientModal] = useState(null);
  useEffect(() => { if (initialTab === 'newclient') { setClientModal({ type: 'add' }); onViewHandled?.(); } }, [initialTab]);
  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState('');
  const [occModal, setOccModal] = useState(null);
  /**
   * Occupations picked for merging, and how much each is used.
   *
   * The list carries near-duplicates — "Commis III" beside "General Cook
   * (Commis III)", two spellings of "House Keeping Cleaner" — and choosing
   * which one survives is only safe when you can see which one the assignments
   * are actually attached to.
   */
  const [selectedOccIds, setSelectedOccIds] = useState(() => new Set());
  const [occUsage, setOccUsage] = useState({});
  const [merging, setMerging] = useState(false);
  /**
   * The same problem the occupation list has, for clients: the registry holds
   * "PCTVET", "P-CTVET" and "Province CTVET" as three clients because each was
   * typed on a different day. Merging needs the usage counts for the same
   * reason — which one the records are actually attached to decides which one
   * should survive.
   */
  const [selectedClientIds, setSelectedClientIds] = useState(() => new Set());
  const [clientUsage, setClientUsage] = useState({});
  // Client names typed into assignments instead of picked from this list.
  const [unlinked, setUnlinked] = useState([]);
  const [showUnlinked, setShowUnlinked] = useState(false);
  const [adoptModal, setAdoptModal] = useState(null);
  const [adopting, setAdopting] = useState(false);
  const [trainingTypes, setTrainingTypes] = useState(getTrainingTypes());
  const [ttInput, setTtInput] = useState('');
  const [editTt, setEditTt] = useState(null);
  const [fiscalYears, setFiscalYears] = useState(getFiscalYears());
  const [currentFY, setCurrentFY] = useState(getCurrentFY);
  const [fyInput, setFyInput] = useState('');
  const [editFy, setEditFy] = useState(null);

  const canManageOccs = !!(isAdmin || isEditor);

  // Tools/Consumables tab state
  const [toolsOccId, setToolsOccId] = useState('');
  const [toolsOccSearch, setToolsOccSearch] = useState(null);
  const [toolsOccDropdown, setToolsOccDropdown] = useState(false);
  const [toolsLevel, setToolsLevel] = useState('');
  const [toolsList, setToolsList] = useState([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [toolModal, setToolModal] = useState(null);
  const [toolsBulkMode, setToolsBulkMode] = useState(false);
  const [bulkRows, setBulkRows] = useState([]);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [toolsSelected, setToolsSelected] = useState([]);
  const [toolCounts, setToolCounts] = useState([]);
  const [toolsSearch, setToolsSearch] = useState('');

  const loadToolCounts = async () => {
    try {
      const data = await api('GET', '/occupation-tools/counts', null, token);
      setToolCounts(data || []);
    } catch { setToolCounts([]); }
  };

  useEffect(() => { if (tab === 'tools') loadToolCounts(); }, [tab]);

  const loadClientMeta = () => {
    api('GET', '/clients/usage', null, token)
      .then(rows => setClientUsage(Object.fromEntries(rows.map(r => [r.id, r]))))
      .catch(() => setClientUsage({}));
    api('GET', '/clients/unlinked', null, token)
      .then(rows => setUnlinked(rows || []))
      .catch(() => setUnlinked([]));
  };
  useEffect(() => { if (tab === 'clients') loadClientMeta(); }, [tab, token]);

  // Usage counts drive the merge dialog's "which one should survive" hint.
  useEffect(() => {
    if (tab !== 'occupations') return;
    api('GET', '/occupations/usage', null, token)
      .then(rows => setOccUsage(Object.fromEntries(rows.map(r => [r.id, r]))))
      .catch(() => setOccUsage({}));
  }, [tab, token]);

  const getToolCount = (occId, level) => {
    const c = toolCounts.find(r => r.occupation_id === occId && r.level === level);
    return c ? c.count : 0;
  };
  const getOccTotalCount = (occId) => toolCounts.filter(r => r.occupation_id === occId).reduce((s, r) => s + r.count, 0);
  const getOccLevelsWithTools = (occId) => toolCounts.filter(r => r.occupation_id === occId).map(r => ({ level: r.level, count: r.count }));

  const selectOccTool = (occId, level) => {
    setToolsOccId(String(occId));
    setToolsLevel(level);
    loadTools(String(occId), level);
  };

  const [bulkType, setBulkType] = useState('Tool');
  const emptyRow = (type='Tool') => ({_key: uid(), name:'', description:'', unit:'', quantity:'', ownership:'Own', type, remarks:''});
  const addBulkRows = (n) => setBulkRows(prev => [...prev, ...Array.from({length:n}, () => emptyRow(bulkType))]);
  const enterBulkMode = (type) => { setBulkType(type); setBulkRows(Array.from({length:5}, () => emptyRow(type))); setToolsBulkMode(true); };

  const loadTools = async (occId, level) => {
    if (!occId || !level) { setToolsList([]); return; }
    setToolsLoading(true);
    try {
      const data = await api('GET', `/occupation-tools/${occId}/${encodeURIComponent(level)}`, null, token);
      setToolsList(data);
    } catch { setToolsList([]); }
    setToolsLoading(false);
  };

  const saveTool = async (form) => {
    try {
      if (form.id) {
        const updated = await api('PUT', `/occupation-tools/${form.id}`, form, token);
        setToolsList(prev => prev.map(t => t.id === updated.id ? updated : t));
      } else {
        const created = await api('POST', '/occupation-tools', { ...form, occupation_id: parseInt(toolsOccId), level: toolsLevel }, token);
        setToolsList(prev => [...prev, created]);
      }
      setToolModal(null);
    } catch (err) { setMasterErr('Failed to save tool: ' + err.message); }
  };

  const saveBulkRows = async () => {
    const valid = bulkRows.filter(r => r.name.trim());
    if (!valid.length) { setMasterErr('Add at least one row with a name.'); return; }
    setBulkSaving(true);
    let created = 0;
    for (const row of valid) {
      try {
        const item = await api('POST', '/occupation-tools', { ...row, occupation_id: parseInt(toolsOccId), level: toolsLevel }, token);
        setToolsList(prev => [...prev, item]);
        created++;
      } catch (err) { setMasterErr(`Failed to save row "${row.name}": ${err.message}`); }
    }
    setBulkSaving(false);
    if (created > 0) { setToolsBulkMode(false); setBulkRows([]); loadToolCounts(); }
  };

  const deleteTool = async (id) => {
    if (!await confirmDialog({ title:'Delete item', message:'This item will be permanently deleted.', confirmLabel:'Delete', danger:true })) return;
    try {
      await api('DELETE', `/occupation-tools/${id}`, null, token);
      setToolsList(prev => prev.filter(t => t.id !== id));
      setToolsSelected(prev => prev.filter(x => x !== id));
      loadToolCounts();
    } catch (err) { setMasterErr('Failed to delete: ' + err.message); }
  };

  const deleteSelectedTools = async () => {
    if (!toolsSelected.length) return;
    if (!await confirmDialog({ title:'Delete selected items', message:`${toolsSelected.length} item${toolsSelected.length!==1?'s':''} will be permanently deleted.`, confirmLabel:'Delete', danger:true })) return;
    for (const id of toolsSelected) {
      try {
        await api('DELETE', `/occupation-tools/${id}`, null, token);
        setToolsList(prev => prev.filter(t => t.id !== id));
      } catch (err) { setMasterErr('Failed to delete: ' + err.message); }
    }
    setToolsSelected([]);
    loadToolCounts();
  };

  const toggleToolSelect = (id) => setToolsSelected(prev => prev.includes(id) ? prev.filter(x=>x!==id) : [...prev, id]);
  const toggleAllTools = () => setToolsSelected(prev => prev.length === toolsList.length ? [] : toolsList.map(t=>t.id));

  useEffect(() => {
    window.__masterOpenOccForm = () => { setTab('occupations'); setOccModal({}); };
    return () => { delete window.__masterOpenOccForm; };
  }, []);

  const saveTT = (list) => { saveTrainingTypes(list); setTrainingTypesVar(list); setTrainingTypes(list); };
  const addTT = () => { const v = ttInput.trim(); if (!v) return; saveTT([...trainingTypes, v]); setTtInput(''); };
  const removeTT = (i) => saveTT(trainingTypes.filter((_,idx)=>idx!==i));
  const updateTT = (i, v) => { const l = [...trainingTypes]; l[i]=v; saveTT(l); setEditTt(null); };

  const saveFY = (list) => { saveFiscalYears(list); setFiscalYearsVar(list); setFiscalYears(list); };
  const addFY = () => {
    const v = fyInput.trim();
    if (!v) return;
    if (!/^\d{4}\/\d{2}$/.test(v)) { toast.error('Fiscal year must look like 2083/84.'); return; }
    if (fiscalYears.includes(v)) return;
    const sorted = [...fiscalYears, v].sort();
    saveFY(sorted); setFyInput('');
  };
  const removeFY = (i) => saveFY(fiscalYears.filter((_,idx)=>idx!==i));
  const updateFY = (i, v) => { if (!/^\d{4}\/\d{2}$/.test(v)) return; const l=[...fiscalYears]; l[i]=v; saveFY(l.sort()); setEditFy(null); };


  const [masterErr, setMasterErr] = useState('');
  const saveClient = async (form) => {
    setMasterErr('');
    try {
      if(form.id) {
        await api('PUT', `/clients/${form.id}`, clientToAPI(form), token);
        onUpdateClients(clients.map(c=>c.id===form.id ? {...c,...form} : c));
      } else {
        const created = await api('POST', '/clients', clientToAPI(form), token);
        onUpdateClients([...clients, normClient(created)]);
      }
      setClientModal(null);
    } catch(err) {
      setMasterErr('Failed to save client: ' + err.message);
    }
  };

  const toggleClientSelect = (id) => setSelectedClientIds(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const mergeClients = async (targetId) => {
    const sourceIds = [...selectedClientIds].filter(id => id !== targetId);
    const target = clients.find(c => c.id === targetId);
    const names = sourceIds.map(id => clients.find(c => c.id === id)?.shortName).filter(Boolean);
    const totals = sourceIds.reduce((n, id) => n + (clientUsage[id]?.records || 0), 0);

    const ok = await confirmDialog({
      title: `Merge into “${target?.shortName}”?`,
      message:
        `${names.join(', ')} will be folded into ${target?.shortName}. ` +
        `${totals} record${totals === 1 ? '' : 's'} will be repointed across assignments, ` +
        `shortlists, standing lists, contracts and documents. ` +
        `The merged clients are deactivated, not deleted.`,
      confirmLabel: 'Merge', danger: true,
    });
    if (!ok) return;

    setMasterErr(''); setMerging(true);
    try {
      const res = await api('POST', '/clients/merge', { targetId, sourceIds }, token);
      const gone = new Set(res.merged.map(m => m.id));
      onUpdateClients(clients.filter(c => !gone.has(c.id)));
      setSelectedClientIds(new Set());
      setClientModal(null);
      loadClientMeta();
      toast(`Merged into ${res.target.short_name} — ${res.movedTotal} record${res.movedTotal === 1 ? '' : 's'} repointed.`);
    } catch (err) {
      setMasterErr('Merge failed: ' + err.message);
    } finally { setMerging(false); }
  };

  /**
   * Take a typed-in name into master data, or onto the client it already
   * matches. `row.matchId` present means master data already has it and the
   * name was simply typed rather than picked — linking is right, a second copy
   * is not.
   */
  const adoptClient = async (row, form) => {
    setMasterErr(''); setAdopting(true);
    try {
      const body = row.match_id
        ? { name: row.name, clientId: row.match_id }
        : { name: row.name, full_name: form.fullName, short_name: form.shortName,
            type: form.type, address: form.address };
      const res = await api('POST', '/clients/adopt', body, token);
      if (res.created && !clients.some(c => c.id === res.client.id)) {
        onUpdateClients([...clients, normClient(res.client)]);
      }
      setAdoptModal(null);
      loadClientMeta();
      toast(res.created
        ? `${res.client.short_name} added — ${res.linked} record${res.linked === 1 ? '' : 's'} linked to it.`
        : `${res.linked} record${res.linked === 1 ? '' : 's'} linked to ${res.client.short_name}.`);
    } catch (err) {
      setMasterErr('Could not add the client: ' + err.message);
    } finally { setAdopting(false); }
  };



  const saveOccupation = async (form) => {
    try {
      const body = { name: form.name, sector: form.sector, duration: form.duration || null, level: form.level || null };
      if (form.id) {
        const updated = await api('PUT', `/occupations/${form.id}`, body, token);
        const idx = OCCUPATIONS.findIndex(o => o.id === updated.id);
        if (idx >= 0) OCCUPATIONS[idx] = updated;
      } else {
        const created = await api('POST', '/occupations', body, token);
        OCCUPATIONS.push(created);
      }
      notifyMasterData();
      setOccModal(null);
    } catch(err) { setMasterErr('Failed to save: ' + err.message); }
  };

  const toggleOccSelect = (id) => setSelectedOccIds(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const mergeOccupations = async (targetId) => {
    const sourceIds = [...selectedOccIds].filter(id => id !== targetId);
    const target = OCCUPATIONS.find(o => o.id === targetId);
    const names = sourceIds.map(id => OCCUPATIONS.find(o => o.id === id)?.name).filter(Boolean);
    const totals = sourceIds.reduce((n, id) => n + (occUsage[id]?.assignments || 0), 0);

    const ok = await confirmDialog({
      title: `Merge into “${target?.name}”?`,
      message:
        `${names.join(', ')} will be folded into ${target?.name}. ` +
        `${totals} assignment row${totals === 1 ? '' : 's'} will be repointed, and their tools moved across. ` +
        `The merged occupations are deactivated, not deleted.`,
      confirmLabel: 'Merge', danger: true,
    });
    if (!ok) return;

    setMasterErr(''); setMerging(true);
    try {
      const res = await api('POST', '/occupations/merge', { targetId, sourceIds }, token);
      // Drop the merged ones from the in-memory list and tell every subscriber.
      for (const m of res.merged) {
        const i = OCCUPATIONS.findIndex(o => o.id === m.id);
        if (i >= 0) OCCUPATIONS.splice(i, 1);
      }
      notifyMasterData();
      setSelectedOccIds(new Set());
      setOccModal(null);
      const rows = await api('GET', '/occupations/usage', null, token).catch(() => []);
      setOccUsage(Object.fromEntries(rows.map(r => [r.id, r])));
      toast(`Merged into ${res.target.name} — ${res.movedAssignments} assignment rows and ${res.movedTools} tools moved.`);
    } catch (err) {
      setMasterErr('Merge failed: ' + err.message);
    } finally { setMerging(false); }
  };

  const deleteOccupation = async (occ) => {
    if (!await confirmDialog({ title:'Delete occupation', message:`“${occ.name}” will be permanently deleted.`, confirmLabel:'Delete', danger:true })) return;
    setMasterErr('');
    try {
      await api('DELETE', `/occupations/${occ.id}`, null, token);
      const idx = OCCUPATIONS.findIndex(o => o.id === occ.id);
      if (idx >= 0) OCCUPATIONS.splice(idx, 1);
      notifyMasterData();
      setOccModal(null);
    } catch(err) { setMasterErr('Failed to delete: ' + err.message); }
  };

  // Was OCCUPATIONS read directly: the list refreshed only because saving also
  // closed the modal, so a mutation with no accompanying state change was
  // invisible.
  const occupations = useOccupations();
  const allDisplayOccs = occupations.filter(o => {
    const matchSearch = !search || o.name.toLowerCase().includes(search.toLowerCase());
    const matchSector = !sectorFilter || o.sector === sectorFilter;
    return matchSearch && matchSector;
  });
  const filteredOccs = allDisplayOccs;

  const [clientSearch, setClientSearch] = useState('');
  const filteredClients = clients.filter(c =>
    !clientSearch ||
    c.fullName.toLowerCase().includes(clientSearch.toLowerCase()) ||
    c.shortName.toLowerCase().includes(clientSearch.toLowerCase()) ||
    c.type.toLowerCase().includes(clientSearch.toLowerCase())
  );

  const occPagination = usePagination(filteredOccs, 25);
  const clientPagination = usePagination(filteredClients, 20);

  return (
    <div className="fade-in">
      {masterErr && <ErrorBanner msg={masterErr} onDismiss={()=>setMasterErr('')}/>}

      <PageHeader title="Master data"
        sub="Reference records the rest of the registry is built from"/>

      {/* Was the app's last screen on the old .tab markup, while every other
          screen had moved to pill tabs. Same component now, so the counts and
          the active state look the same everywhere. Locations and fiscal years
          stay superadmin-only — the tab list is filtered, not just hidden. */}
      <PillTabs
        tabs={[
          { id:'clients',        label:'Clients',            badge:clients.length },
          { id:'occupations',    label:'Occupations',        badge:occupations.length },
          { id:'tools',          label:'Tools / consumables' },
          { id:'office',         label:'Office setup' },
          { id:'training_types', label:'Training types',     badge:trainingTypes.length },
          ...(isAdmin ? [{ id:'users', label:'Users' }] : []),
          ...(isSuperAdmin ? [
            { id:'fiscal_years', label:'Fiscal years',       badge:fiscalYears.length },
            { id:'locations',    label:'Locations' },
          ] : []),
        ]}
        value={tab} onChange={(t) => { if (t !== 'users') setTab(t); onTabChange?.(t); }} ariaLabel="Settings sections"/>

      {tab==='clients' && (
        <>
          <div style={{display:'flex', gap:12, marginBottom:16}}>
            <div className="search-wrap" style={{flex:1}}>
              <span className="search-icon material-icons-round" style={{fontSize:16}}>search</span>
              <input aria-label="Search clients by name, acronym or type..." value={clientSearch} onChange={e=>setClientSearch(e.target.value)} placeholder="Search clients by name, acronym or type..."/>
            </div>
            {onGoToClients && (
              // Editing lives here; engagement history lives on the Clients
              // screen. Linking beats rebuilding it in a second place.
              <Btn className="btn btn-secondary btn-sm" onClick={onGoToClients}>View engagement</Btn>
            )}
            <Btn className="btn btn-primary btn-sm" onClick={()=>setClientModal({type:'add'})}><span className="material-icons-round">add</span>Add client</Btn>
          </div>

          {/* Names typed into records instead of picked from this list. Shown
              as a prompt rather than a warning: a typed name is not a fault,
              it just has not been reconciled yet. */}
          {unlinked.length > 0 && (
            <div className="card" style={{padding:'12px 14px', marginBottom:16}}>
              <button type="button" onClick={()=>setShowUnlinked(v=>!v)}
                style={{display:'flex', alignItems:'center', gap:8, width:'100%', background:'none',
                  border:'none', padding:0, cursor:'pointer', font:'inherit', color:'var(--text)', textAlign:'left'}}>
                <span className="material-icons-round" style={{fontSize:18, color:'var(--text3)'}}>
                  {showUnlinked ? 'expand_more' : 'chevron_right'}</span>
                <span style={{fontWeight:600, fontSize:13}}>
                  {unlinked.length} client name{unlinked.length===1?'':'s'} not in this list
                </span>
                <span style={{fontSize:12, color:'var(--text3)'}}>
                  · typed into records instead of picked
                </span>
                {unlinked.some(u => u.match_id) && (
                  <span className="badge badge-info" style={{marginLeft:'auto', fontSize:12}}>
                    {unlinked.filter(u => u.match_id).length} already exist
                  </span>
                )}
              </button>
              {showUnlinked && (
                <table className="data-table" style={{marginTop:12}}>
                  <thead><tr><th scope="col">Typed name</th><th scope="col">Used by</th><th scope="col">Status</th><th scope="col"></th></tr></thead>
                  <tbody>
                    {unlinked.map(u => (
                      <tr key={u.key}>
                        <td style={{fontSize:13, fontWeight:500}}>{u.name}</td>
                        <td className="mono" style={{fontSize:12, color:'var(--text3)'}}>
                          {u.uses} record{u.uses===1?'':'s'}
                          {u.assignments > 0 && u.assignments !== u.uses && ` · ${u.assignments} assignment${u.assignments===1?'':'s'}`}
                        </td>
                        <td>
                          {u.match_id
                            ? <span className="badge badge-info" style={{fontSize:12}}>Already in list as {u.match_short_name}</span>
                            : <span className="badge badge-gray" style={{fontSize:12}}>Missing</span>}
                        </td>
                        <td style={{textAlign:'right'}}>
                          <Btn className="btn btn-secondary btn-sm" disabled={adopting}
                            onClick={()=>setAdoptModal({
                              row: u,
                              form: { fullName: u.name, shortName: '', type: 'Government', address: '' },
                            })}>
                            {u.match_id ? 'Link' : 'Add to list'}
                          </Btn>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {isAdmin && selectedClientIds.size > 0 && (
            <div className="bulk-bar">
              <span className="bulk-count">
                {selectedClientIds.size} selected
                {selectedClientIds.size < 2 && <span className="bulk-note"> · pick at least two to merge</span>}
              </span>
              <Btn className="btn btn-secondary btn-sm" disabled={selectedClientIds.size < 2 || merging}
                onClick={() => { if (selectedClientIds.size >= 2 && !merging) setClientModal({ type:'merge' }); }}>
                {merging ? 'Merging…' : 'Merge…'}
              </Btn>
              <Btn className="btn btn-ghost btn-sm" onClick={() => setSelectedClientIds(new Set())}>Clear</Btn>
            </div>
          )}
          <div className="card" style={{padding:0, overflow:'hidden'}}>
            <table className="data-table">
              <thead><tr>
                {isAdmin && <th scope="col" style={{width:34}}></th>}
                <th scope="col">Short name</th><th scope="col">Full name</th><th scope="col">Type</th><th scope="col">Address</th>
                <th scope="col" style={{textAlign:'right'}}>Used by</th><th scope="col"></th>
              </tr></thead>
              <tbody>
                {clientPagination.paged.map(c=>(
                  <tr key={c.id}>
                    {isAdmin && (
                      <td>
                        <input type="checkbox" style={{width:'auto', margin:0}}
                          checked={selectedClientIds.has(c.id)}
                          onChange={() => toggleClientSelect(c.id)}
                          aria-label={`Select ${c.shortName} for merging`}/>
                      </td>
                    )}
                    <td>
                      <span style={{display:'inline-flex', alignItems:'center', gap:8}}>
                        {clientLogoOf(c) && <img loading="lazy" src={clientLogoOf(c)} alt="" style={{height:22, width:22, objectFit:'contain'}} onError={e=>{ e.currentTarget.style.display='none'; }}/>}
                        <strong className="mono">{c.shortName}</strong>
                      </span>
                    </td>
                    <td style={{fontSize:12}}>{c.fullName}</td>
                    <td><span className="badge badge-info">{c.type}</span></td>
                    <td style={{fontSize:12, color:'var(--text3)'}}>{c.address}</td>
                    <td className="mono" style={{textAlign:'right', fontSize:12, color:'var(--text3)'}}>
                      {clientUsage[c.id]
                        ? `${clientUsage[c.id].records} record${clientUsage[c.id].records === 1 ? '' : 's'}`
                        : '—'}
                    </td>
                    <td><Btn className="btn btn-ghost btn-sm" onClick={()=>setClientModal({type:'edit', data:c})}><span className="material-icons-round" style={{fontSize:14}}>edit</span></Btn></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination {...clientPagination} label="clients"/>
          {clientModal?.type === 'merge' && (
            <Modal title="Merge clients" onClose={()=>setClientModal(null)}
              footer={<Btn className="btn btn-secondary" onClick={()=>setClientModal(null)}>Cancel</Btn>}>
              <p style={{fontSize:13, color:'var(--text2)', margin:'0 0 14px'}}>
                Choose the one to keep. The others are folded into it: their assignments,
                shortlists, standing lists, contracts and documents are repointed, then
                they are deactivated.
              </p>
              <div className="merge-options">
                {[...selectedClientIds].map(id => {
                  const c = clients.find(x => x.id === id);
                  if (!c) return null;
                  const use = clientUsage[id] || { records: 0, assignments: 0 };
                  return (
                    <button key={id} type="button" className="merge-option"
                      disabled={merging} onClick={() => mergeClients(id)}>
                      <span className="merge-option-name">{c.shortName}</span>
                      <span className="merge-option-meta">
                        {c.fullName} · {c.type} · {use.records} record{use.records === 1 ? '' : 's'}
                        {use.assignments ? ` (${use.assignments} assignment${use.assignments === 1 ? '' : 's'})` : ''}
                      </span>
                      <span className="merge-option-cta">Keep this one</span>
                    </button>
                  );
                })}
              </div>
            </Modal>
          )}
          {adoptModal && (
            <AdoptClientModal state={adoptModal} setState={setAdoptModal} busy={adopting}
              onConfirm={(form) => adoptClient(adoptModal.row, form)}/>
          )}
          {clientModal?.type === 'add' && <ClientForm onSave={saveClient} onClose={()=>setClientModal(null)}/>}
          {clientModal?.type === 'edit' && <ClientForm client={clientModal.data} onSave={saveClient} onClose={()=>setClientModal(null)}/>}
        </>
      )}

      {tab==='occupations' && (
        <>
          <div style={{display:'flex', gap:12, marginBottom:16}}>
            <div className="search-wrap" style={{flex:1}}>
              <span className="search-icon material-icons-round" style={{fontSize:16}}>search</span>
              <input aria-label="Search occupations..." value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search occupations..."/>
            </div>
            <Select value={sectorFilter} onChange={e=>setSectorFilter(e.target.value)} style={{width:220}}>
              <option value="">All sectors ({SECTORS.length})</option>
              {SECTORS.map(s=><option key={s}>{s}</option>)}
            </Select>
            {canManageOccs && <Btn className="btn btn-primary btn-sm" onClick={()=>setOccModal({type:'add'})}><span className="material-icons-round">add</span>Add occupation</Btn>}
          </div>
          <div style={{fontSize:12, color:'var(--text3)', marginBottom:8}}>
            {filteredOccs.length} occupation{filteredOccs.length!==1?'s':''} {sectorFilter ? `in ${sectorFilter}` : 'across all sectors'}

          </div>
          {isAdmin && selectedOccIds.size > 0 && (
            <div className="bulk-bar">
              <span className="bulk-count">
                {selectedOccIds.size} selected
                {selectedOccIds.size < 2 && <span className="bulk-note"> · pick at least two to merge</span>}
              </span>
              <Btn className="btn btn-secondary btn-sm" disabled={selectedOccIds.size < 2 || merging}
                onClick={() => { if (selectedOccIds.size >= 2 && !merging) setOccModal({ type:'merge' }); }}>
                {merging ? 'Merging…' : 'Merge…'}
              </Btn>
              <Btn className="btn btn-ghost btn-sm" onClick={() => setSelectedOccIds(new Set())}>Clear</Btn>
            </div>
          )}
          <div className="card" style={{padding:0, overflow:'hidden'}}>
            <table className="data-table">
              <thead><tr>
                {isAdmin && <th scope="col" style={{width:34}}></th>}
                <th scope="col">#</th><th scope="col">Occupation name</th><th scope="col">Sector</th><th scope="col">Level</th><th scope="col">Duration</th>
                <th scope="col" style={{textAlign:'right'}}>Used by</th><th scope="col"></th>
              </tr></thead>
              <tbody>
                {occPagination.paged.map((o, idx)=>(
                  <tr key={o.id}>
                    {isAdmin && (
                      <td>
                        <input type="checkbox" style={{width:'auto', margin:0}}
                          checked={selectedOccIds.has(o.id)}
                          onChange={() => toggleOccSelect(o.id)}
                          aria-label={`Select ${o.name} for merging`}/>
                      </td>
                    )}
                    <td className="mono text-muted" style={{fontSize:12}}>{occPagination.start + idx + 1}</td>
                    <td style={{fontWeight:500, fontSize:13}}>{o.name}</td>
                    <td><span className="badge badge-gray" style={{fontSize:12}}>{o.sector}</span></td>
                    <td>{o.level ? <span className="badge badge-info" style={{fontSize:12}}>{o.level}</span> : <span className="text-muted">—</span>}</td>
                    <td className="mono">{o.duration ? o.duration+' hrs' : '—'}</td>
                    <td className="mono" style={{textAlign:'right', fontSize:12, color:'var(--text3)'}}>
                      {occUsage[o.id]
                        ? `${occUsage[o.id].assignments} assignment${occUsage[o.id].assignments === 1 ? '' : 's'}`
                        : '—'}
                    </td>
                    <td style={{display:'flex', gap:4}}>
                      {canManageOccs && <Btn className="btn btn-ghost btn-sm" onClick={()=>setOccModal({type:'edit', data:o})}><span className="material-icons-round" style={{fontSize:14}}>edit</span></Btn>}
                      {isAdmin && <Btn className="btn btn-danger btn-sm" onClick={()=>deleteOccupation(o)}><span className="material-icons-round" style={{fontSize:14}}>delete</span></Btn>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination {...occPagination} label="occupations"/>
          {occModal?.type === 'merge' && (
            <Modal title="Merge occupations" onClose={()=>setOccModal(null)}
              footer={<Btn className="btn btn-secondary" onClick={()=>setOccModal(null)}>Cancel</Btn>}>
              <p style={{fontSize:13, color:'var(--text2)', margin:'0 0 14px'}}>
                Choose the one to keep. The others are folded into it: their assignments
                are repointed and their tools moved across, then they are deactivated.
              </p>
              <div className="merge-options">
                {[...selectedOccIds].map(id => {
                  const o = OCCUPATIONS.find(x => x.id === id);
                  if (!o) return null;
                  const use = occUsage[id] || { assignments: 0, tools: 0 };
                  return (
                    <button key={id} type="button" className="merge-option"
                      disabled={merging} onClick={() => mergeOccupations(id)}>
                      <span className="merge-option-name">{o.name}</span>
                      <span className="merge-option-meta">
                        {o.sector}{o.level ? ` · ${o.level}` : ''} · {use.assignments} assignment
                        {use.assignments === 1 ? '' : 's'} · {use.tools} tool{use.tools === 1 ? '' : 's'}
                      </span>
                      <span className="merge-option-cta">Keep this one</span>
                    </button>
                  );
                })}
              </div>
            </Modal>
          )}
          {occModal?.type === 'add' && <OccupationForm onSave={saveOccupation} onClose={()=>setOccModal(null)}/>}
          {occModal?.type === 'edit' && <OccupationForm occ={occModal.data} onSave={saveOccupation} onClose={()=>setOccModal(null)}/>}
        </>
      )}

      {tab==='office' && <OfficeSetup embedded institutes={institutes} token={token}/>}

      {tab==='tools' && (
        <>
          {/* ── Occupation list with tool counts ── */}
          <div style={{display:'flex', gap:12, marginBottom:12}}>
            <div className="search-wrap" style={{flex:1}}>
              <span className="search-icon material-icons-round" style={{fontSize:16}}>search</span>
              <input aria-label="Search occupations..." value={toolsSearch} onChange={e=>setToolsSearch(e.target.value)} placeholder="Search occupations..."/>
            </div>
          </div>
          <div className="card" style={{padding:0, overflow:'hidden', marginBottom:16}}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col" style={{width:40}}>#</th>
                  <th scope="col">Occupation</th>
                  <th scope="col">Sector</th>
                  <th scope="col" style={{width:80}}>Level 1</th>
                  <th scope="col" style={{width:80}}>Level 2</th>
                  <th scope="col" style={{width:80}}>Level 3</th>
                  <th scope="col" style={{width:90}}>Professional</th>
                  {/* Not a grade, but a real bucket: tools that are not
                      level-specific are filed here, and two occupations keep
                      their entire list this way. Without a column they were
                      counted in Total and reachable nowhere. */}
                  <th scope="col" style={{width:70}}>N/A</th>
                  <th scope="col" style={{width:60}}>Total</th>
                </tr>
              </thead>
              <tbody>
                {OCCUPATIONS.filter(o => {
                  if (toolsSearch) return o.name.toLowerCase().includes(toolsSearch.toLowerCase());
                  return getOccTotalCount(o.id) > 0;
                }).map((o, idx) => {
                  const total = getOccTotalCount(o.id);
                  const isActive = String(o.id) === String(toolsOccId);
                  return (
                    <tr key={o.id} style={{background: isActive ? 'var(--primary-light,#eff6ff)' : undefined}}>
                      <td className="mono text-muted" style={{fontSize:12}}>{idx+1}</td>
                      <td>
                        <span style={{fontWeight:500, fontSize:13, cursor:'pointer', color:'var(--primary)'}}
                          onClick={()=>{
                            // Open a level this occupation actually has, rather
                            // than always Level 1 — the ones whose whole list is
                            // filed under N/A otherwise open on an empty panel.
                            const lv = (getOccLevelsWithTools(o.id).find(x => x.count > 0) || {}).level || 'Level 1';
                            setToolsOccId(String(o.id)); setToolsLevel(lv); loadTools(String(o.id), lv);
                          }}>
                          {o.name}
                        </span>
                      </td>
                      <td><span className="badge badge-gray" style={{fontSize:12}}>{o.sector}</span></td>
                      {['Level 1','Level 2','Level 3','Professional','N/A'].map(lv => {
                        const cnt = getToolCount(o.id, lv);
                        return (
                          <td key={lv} style={{textAlign:'center'}}>
                            {cnt > 0 ? (
                              <span style={{cursor:'pointer', color:'var(--primary)', fontWeight:600, fontSize:12}}
                                onClick={()=>selectOccTool(o.id, lv)}>{cnt}</span>
                            ) : (
                              <span className="text-muted" style={{fontSize:12, cursor:'pointer'}}
                                onClick={()=>selectOccTool(o.id, lv)}>—</span>
                            )}
                          </td>
                        );
                      })}
                      <td style={{textAlign:'center', fontWeight: total > 0 ? 600 : 400, fontSize:12}}>
                        {total > 0 ? total : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* ── Selected occupation detail ── */}
          {toolsOccId && toolsLevel && (
            <div className="card" style={{padding:0, overflow:'hidden'}}>
              <div style={{padding:'12px 16px', borderBottom:'1px solid var(--border)', display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:8}}>
                <div>
                  <span style={{fontWeight:600, fontSize:14}}>
                    {OCCUPATIONS.find(o=>String(o.id)===String(toolsOccId))?.name || ''}
                  </span>
                  <span style={{margin:'0 8px', color:'var(--text3)'}}>—</span>
                  <Select value={toolsLevel} onChange={e=>{ setToolsLevel(e.target.value); loadTools(toolsOccId, e.target.value); setToolsSelected([]); }} style={{fontSize:13, padding:'3px 8px', borderRadius:4, border:'1px solid var(--border)'}}>
                    <option>N/A</option>
                    <option>Level 1</option>
                    <option>Level 2</option>
                    <option>Level 3</option>
                    <option>Professional</option>
                  </Select>
                </div>
                <div style={{display:'flex', gap:8, alignItems:'center'}}>
                  {canManageOccs && toolsSelected.length > 0 && (
                    <Btn className="btn btn-danger btn-sm" onClick={deleteSelectedTools}>Delete {toolsSelected.length} selected</Btn>
                  )}
                  {canManageOccs && !toolsBulkMode && (
                    <div style={{display:'flex', gap:6, flexWrap:'wrap'}}>
                      {[['Tool','#0c5460','#d1ecf1'],['Consumable','#856404','#fef3cd'],['Safety Tool','#155724','#d4edda'],['Stationery','#4a1d96','#e2d9f3']].map(([t,color,bg])=>(
                        <button key={t} className="btn btn-sm" style={{background:bg, color, border:`1px solid ${color}40`, fontWeight:600}} onClick={()=>enterBulkMode(t)}>+ Add {t}s</button>
                      ))}
                    </div>
                  )}
                  <Btn className="btn btn-ghost btn-sm" onClick={()=>{ setToolsOccId(''); setToolsLevel(''); setToolsList([]); setToolsSelected([]); setToolsBulkMode(false); }}><span className="material-icons-round" style={{fontSize:14, verticalAlign:'middle', marginRight:4}}>close</span>Close</Btn>
                </div>
              </div>

              {/* Bulk entry form */}
              {toolsBulkMode && (
                <div style={{padding:16, borderBottom:'1px solid var(--border)', background:'var(--surface-raised,#fafbfc)'}}>
                  <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10}}>
                    <div style={{fontWeight:600, fontSize:13}}>Add {bulkType}s</div>
                    <div style={{display:'flex', gap:6, alignItems:'center'}}>
                      <span style={{fontSize:12, color:'var(--text3)'}}>Add rows:</span>
                      {[1,2,3,5,10,20].map(n=>(
                        <Btn key={n} className="btn btn-ghost btn-sm" style={{padding:'2px 8px', fontSize:12}} onClick={()=>addBulkRows(n)}>+{n}</Btn>
                      ))}
                    </div>
                  </div>
                  <div style={{overflowX:'auto'}}>
                    <table className="data-table" style={{width:'100%', borderCollapse:'collapse'}}>
                      <thead>
                        <tr>
                          <th scope="col" style={{width:30, padding:'6px 4px', fontSize:12}}></th>
                          <th scope="col" style={{padding:'6px 8px', fontSize:12, width:32}}>#</th>
                          <th scope="col" style={{padding:'6px 8px', fontSize:12, width:160}}>Name *</th>
                          <th scope="col" style={{padding:'6px 8px', fontSize:12}}>Description</th>
                          <th scope="col" style={{padding:'6px 8px', fontSize:12, width:60}}>QTY</th>
                          <th scope="col" style={{padding:'6px 8px', fontSize:12, width:80}}>Unit</th>
                          <th scope="col" style={{padding:'6px 8px', fontSize:12, width:100}}>Ownership</th>
                          <th scope="col" style={{padding:'6px 8px', fontSize:12}}>Remarks</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bulkRows.map((row, i) => (
                          <tr key={row._key}>
                            <td style={{padding:'3px 4px', textAlign:'center'}}>
                              <Btn className="btn btn-ghost btn-sm" style={{padding:'1px 4px', fontSize:12, color:'var(--danger,#ef4444)'}}
                                onClick={()=>setBulkRows(prev=>prev.filter((_,idx)=>idx!==i))}><span className="material-icons-round" style={{fontSize:16}}>close</span></Btn>
                            </td>
                            <td style={{padding:'3px 4px', fontSize:12, textAlign:'center', color:'var(--text3)'}}>{i+1}</td>
                            <td style={{padding:'3px 4px'}}><input aria-label="Name" tabIndex={1} value={row.name} onChange={e=>setBulkRows(prev=>{const n=[...prev];n[i]={...n[i],name:e.target.value};return n;})} placeholder="Name" style={{fontSize:12, padding:'4px 6px'}}/></td>
                            <td style={{padding:'3px 4px'}}><input aria-label="Description" tabIndex={1} value={row.description} onChange={e=>setBulkRows(prev=>{const n=[...prev];n[i]={...n[i],description:e.target.value};return n;})} placeholder="Description" style={{fontSize:12, padding:'4px 6px'}}/></td>
                            <td style={{padding:'3px 4px'}}><input aria-label="Quantity" tabIndex={1} type="number" value={row.quantity} onChange={e=>setBulkRows(prev=>{const n=[...prev];n[i]={...n[i],quantity:e.target.value};return n;})} style={{fontSize:12, padding:'4px 6px'}}/></td>
                            <td style={{padding:'3px 4px'}}><input aria-label="Unit" tabIndex={1} value={row.unit} onChange={e=>setBulkRows(prev=>{const n=[...prev];n[i]={...n[i],unit:e.target.value};return n;})} placeholder="Unit" style={{fontSize:12, padding:'4px 6px'}}/></td>
                            <td style={{padding:'3px 4px'}}>
                              <Select tabIndex={-1} value={row.ownership} onChange={e=>setBulkRows(prev=>{const n=[...prev];n[i]={...n[i],ownership:e.target.value};return n;})} style={{fontSize:12, padding:'4px 6px'}}>
                                <option>Own</option><option>Rented</option><option>Borrowed</option><option>Government</option>
                              </Select>
                            </td>
                            <td style={{padding:'3px 4px'}}><input aria-label="Remarks" tabIndex={-1} value={row.remarks} onChange={e=>setBulkRows(prev=>{const n=[...prev];n[i]={...n[i],remarks:e.target.value};return n;})} placeholder="Remarks" style={{fontSize:12, padding:'4px 6px'}}/></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginTop:10}}>
                    <span style={{fontSize:12, color:'var(--text3)'}}>{bulkRows.length} row{bulkRows.length!==1?'s':''} · {bulkRows.filter(r=>r.name.trim()).length} with data</span>
                    <div style={{display:'flex', gap:8}}>
                      <Btn className="btn btn-secondary btn-sm" onClick={()=>{setToolsBulkMode(false);setBulkRows([]);}}>Cancel</Btn>
                      <Btn className="btn btn-primary btn-sm" onClick={saveBulkRows} disabled={bulkSaving || !bulkRows.some(r=>r.name.trim())}>
                        {bulkSaving ? 'Saving...' : `Save ${bulkRows.filter(r=>r.name.trim()).length} item${bulkRows.filter(r=>r.name.trim()).length!==1?'s':''}`}
                      </Btn>
                    </div>
                  </div>
                </div>
              )}

              {/* Existing items table */}
              {toolsLoading ? (
                <div style={{padding:24, textAlign:'center', color:'var(--text3)'}}>Loading...</div>
              ) : (
                <div style={{overflowX:'auto'}}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        {canManageOccs && <th scope="col" style={{width:30}}><input type="checkbox" checked={toolsList.length>0 && toolsSelected.length===toolsList.length} onChange={toggleAllTools}/></th>}
                        <th scope="col" style={{width:40, textAlign:'center'}}>S.N.</th>
                        <th scope="col">Name</th>
                        <th scope="col">Description</th>
                        <th scope="col">Unit</th>
                        <th scope="col">Qty</th>
                        <th scope="col">Ownership</th>
                        <th scope="col">Type</th>
                        <th scope="col">Remarks</th>
                        {canManageOccs && <th scope="col"></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {toolsList.length === 0 && (
                        <tr><td colSpan={canManageOccs ? 10 : 8} style={{textAlign:'center', color:'var(--text3)', padding:20}}>No items yet. Click "+ Add items" above.</td></tr>
                      )}
                      {toolsList.map((t, i) => (
                        <tr key={t.id} style={{background: toolsSelected.includes(t.id) ? 'var(--primary-light,#eff6ff)' : undefined}}>
                          {canManageOccs && <td style={{textAlign:'center'}}><input type="checkbox" checked={toolsSelected.includes(t.id)} onChange={()=>toggleToolSelect(t.id)}/></td>}
                          <td className="mono" style={{textAlign:'center'}}>{i+1}</td>
                          <td style={{fontSize:13, fontWeight:500}}>{t.name || '—'}</td>
                          <td style={{fontSize:13}}>{t.description}</td>
                          <td>{t.unit || '—'}</td>
                          <td className="mono" style={{textAlign:'right'}}>{t.quantity ?? '—'}</td>
                          <td>{t.ownership || '—'}</td>
                          <td><span className="badge" style={{fontSize:12,
                            background:{Tool:'#d1ecf1',Consumable:'#fef3cd','Safety Tool':'#d4edda',Stationery:'#e2d9f3'}[t.type]||'#eee',
                            color:{Tool:'#0c5460',Consumable:'#856404','Safety Tool':'#155724',Stationery:'#4a1d96'}[t.type]||'#333',
                          }}>{t.type}</span></td>
                          <td style={{fontSize:12, color:'var(--text3)'}}>{t.remarks || ''}</td>
                          {canManageOccs && (
                            <td style={{display:'flex', gap:4}}>
                              <Btn className="btn btn-ghost btn-sm" onClick={()=>setToolModal(t)}><span className="material-icons-round" style={{fontSize:14}}>edit</span></Btn>
                              <Btn className="btn btn-danger btn-sm" onClick={()=>deleteTool(t.id)}><span className="material-icons-round" style={{fontSize:14}}>delete</span></Btn>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {toolModal !== null && (
            <ToolForm tool={toolModal.id ? toolModal : null} onSave={saveTool} onClose={()=>setToolModal(null)} />
          )}
        </>
      )}

      {tab==='training_types' && (
        <div style={{maxWidth:520}}>
          <div style={{marginBottom:16, fontSize:13, color:'var(--text3)'}}>
            Training types appear in the assignment form. Changes are saved locally in your browser.
          </div>
          <div style={{display:'flex', gap:8, marginBottom:20}}>
            <input aria-label="New training type name…" value={ttInput} onChange={e=>setTtInput(e.target.value)}
              onKeyDown={e=>e.key==='Enter'&&addTT()}
              placeholder="New training type name…" style={{flex:1}}/>
            <Btn className="btn btn-primary btn-sm" onClick={addTT}><span className="material-icons-round">add</span>Add</Btn>
          </div>
          <div className="card" style={{padding:0, overflow:'hidden'}}>
            <table className="data-table">
              <thead><tr><th scope="col">#</th><th scope="col">Training type</th><th scope="col"></th></tr></thead>
              <tbody>
                {trainingTypes.map((t, i) => (
                  <tr key={i}>
                    <td className="mono text-muted" style={{fontSize:12}}>{i+1}</td>
                    <td style={{fontSize:13}}>
                      {editTt?.idx === i
                        ? <input aria-label="Training type" autoFocus value={editTt.val} onChange={e=>setEditTt({idx:i, val:e.target.value})}
                            onKeyDown={e=>{if(e.key==='Enter') updateTT(i,editTt.val); if(e.key==='Escape') setEditTt(null);}}
                            style={{width:'100%'}}/>
                        : t
                      }
                    </td>
                    <td style={{display:'flex', gap:4}}>
                      {editTt?.idx === i
                        ? <>
                            <Btn className="btn btn-primary btn-sm" onClick={()=>updateTT(i,editTt.val)}>Save</Btn>
                            <Btn className="btn btn-ghost btn-sm" onClick={()=>setEditTt(null)}><span className="material-icons-round" style={{fontSize:16}}>close</span></Btn>
                          </>
                        : <>
                            <Btn className="btn btn-ghost btn-sm" onClick={()=>setEditTt({idx:i, val:t})}><span className="material-icons-round" style={{fontSize:14}}>edit</span></Btn>
                            <Btn className="btn btn-danger btn-sm" onClick={()=>removeTT(i)}><span className="material-icons-round" style={{fontSize:14}}>delete</span></Btn>
                          </>
                      }
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{marginTop:12}}>
            <Btn className="btn btn-ghost btn-sm" onClick={()=>saveTT([...TRAINING_TYPES_DEFAULT])}>
              <span className="material-icons-round" style={{fontSize:14, verticalAlign:'middle', marginRight:4}}>refresh</span>Reset to defaults
            </Btn>
          </div>
        </div>
      )}

      {tab==='fiscal_years' && isSuperAdmin && (
        <div style={{maxWidth:520}}>
          <div style={{marginBottom:16, fontSize:13, color:'var(--text3)'}}>
            Fiscal years available in dropdowns. Format: <span className="mono">YYYY/YY</span> (e.g. 2083/84). Changes are saved locally.
          </div>
          <div style={{display:'flex', gap:8, marginBottom:20}}>
            <input aria-label="Fiscal year" value={fyInput} onChange={e=>setFyInput(e.target.value)}
              onKeyDown={e=>e.key==='Enter'&&addFY()}
              placeholder="e.g. 2084/85" style={{flex:1}} maxLength={7}/>
            <Btn className="btn btn-primary btn-sm" onClick={addFY}><span className="material-icons-round">add</span>Add</Btn>
          </div>
          <div className="card" style={{padding:0, overflow:'hidden'}}>
            <table className="data-table">
              <thead><tr><th scope="col">#</th><th scope="col">Fiscal Year (BS)</th><th scope="col">AD</th><th scope="col"></th></tr></thead>
              <tbody>
                {fiscalYears.map((fy, i) => {
                  const y = parseInt(fy);
                  const ad = isNaN(y) ? '' : `${y-57}/${String(y-56).slice(-2)}`;
                  const isCurrent = fy === currentFY;
                  return (
                    <tr key={i} style={isCurrent ? {background:'var(--success-light)'} : {}}>
                      <td className="mono text-muted" style={{fontSize:12}}>{i+1}</td>
                      <td style={{fontSize:13}}>
                        <div style={{display:'flex', alignItems:'center', gap:8}}>
                          {editFy?.idx===i
                            ? <input aria-label="Fiscal year" autoFocus value={editFy.val} onChange={e=>setEditFy({idx:i,val:e.target.value})}
                                onKeyDown={e=>{if(e.key==='Enter')updateFY(i,editFy.val);if(e.key==='Escape')setEditFy(null);}}
                                style={{width:90}} maxLength={7}/>
                            : <span className="mono">{fy}</span>
                          }
                          {isCurrent && (
                            <span style={{fontSize:12, fontWeight:700, padding:'2px 8px', borderRadius:100, background:'var(--success)', color:'#fff'}}>
                              Current
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="mono text-muted" style={{fontSize:12}}>{ad}</td>
                      <td style={{display:'flex', gap:4, alignItems:'center'}}>
                        {editFy?.idx===i
                          ? <>
                              <Btn className="btn btn-primary btn-sm" onClick={()=>updateFY(i,editFy.val)}>Save</Btn>
                              <Btn className="btn btn-ghost btn-sm" onClick={()=>setEditFy(null)}><span className="material-icons-round" style={{fontSize:16}}>close</span></Btn>
                            </>
                          : <>
                              {!isCurrent && (
                                <Btn className="btn btn-ghost btn-sm" title="Set as current FY"
                                  onClick={() => { saveCurrentFY(fy); setCurrentFY(fy); }}
                                  style={{fontSize:12}}>
                                  Set current
                                </Btn>
                              )}
                              <Btn className="btn btn-ghost btn-sm" onClick={()=>setEditFy({idx:i,val:fy})}><span className="material-icons-round" style={{fontSize:14}}>edit</span></Btn>
                              <Btn className="btn btn-danger btn-sm" onClick={()=>removeFY(i)}><span className="material-icons-round" style={{fontSize:14}}>delete</span></Btn>
                            </>
                        }
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{marginTop:12, display:'flex', gap:8}}>
            <Btn className="btn btn-ghost btn-sm" onClick={()=>{
              const fys=[];
              for(let y=2065;y<=2083;y++) fys.push(`${y}/${String(y+1).slice(-2)}`);
              saveFY(fys);
            }}><span className="material-icons-round" style={{fontSize:14, verticalAlign:'middle', marginRight:4}}>refresh</span>Reset to defaults</Btn>
          </div>
        </div>
      )}

      {tab==='locations' && isSuperAdmin && <LocationsEditor token={token}/>}
    </div>
  );
}

export default MasterData;
