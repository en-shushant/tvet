import { useState } from 'react';
import { useUnsavedGuard } from './ui/UnsavedGuard.jsx';
import Modal from './ui/Modal.jsx';
import { ErrorBanner } from './ui/Modal.jsx';
import SearchableSelect from './ui/SearchableSelect.jsx';
import { FISCAL_YEARS, NSTB_LEVELS, OCCUPATIONS } from '../constants/data.js';
import { Btn, MdTextField, MdSelect, MdOption } from '../md.jsx';
import { fyToAD } from '../utils/format.js';
import Select from './ui/Select.jsx';
import { bsDateField, firstDateError, countProblem } from '../utils/dateInput.js';


// ─── NSTB FORM ───────────────────────────────────────────────────────────────

const EMPTY_OCC_ROW = () => ({ _id: Date.now() + Math.random(), occupation:'', level:'Level 1', applied:'', appeared:'', pass:'' });

/** The counts of one row make sense: whole numbers, and pass <= appeared <= applied. */
function countsProblem(r, who) {
  const pre = who ? `${who}: ` : '';
  const bad = countProblem('Applied', r.applied) || countProblem('Appeared', r.appeared) || countProblem('Passed', r.pass);
  if (bad) return pre + bad;
  const a = Number(r.applied), p = Number(r.appeared), q = Number(r.pass);
  if (r.appeared !== '' && r.applied !== '' && p > a) return `${pre}more candidates appeared (${p}) than applied (${a}).`;
  if (r.pass !== '' && r.appeared !== '' && q > p) return `${pre}more candidates passed (${q}) than appeared (${p}).`;
  return '';
}

// Edit modal — single record, keep as modal
function NSTBEditModal({record, onSave, onClose}) {
  const [shared, setShared] = useState({ fy: record.fy, letterNo: record.letterNo||'', letterDate: record.letterDate||'', letterType: record.letterType||'Annual', remarks: record.remarks||'' });
  const [row, setRow] = useState({ occupation: record.occupation, level: record.level, applied: record.applied, appeared: record.appeared, pass: record.pass });
  const [err, setErr] = useState('');
  const { handleClose, markDirty, markClean, UnsavedModal } = useUnsavedGuard(onClose);
  const setS = (k,v) => { markDirty(); setShared(s=>({...s,[k]:v})); };
  const setR = (k,v) => { markDirty(); setRow(r=>({...r,[k]:v})); };
  const handleSave = async () => {
    if (!row.occupation.trim()) { setErr('Occupation is required.'); return; }
    const bad = firstDateError([['Letter date', shared.letterDate]]) || countsProblem(row);
    if (bad) { setErr(bad); return; }
    setErr('');
    try { markClean(); await onSave({ ...record, ...shared, ...row }); }
    catch(e) { markDirty(); setErr(e.message || 'Failed to save'); }
  };
  return (
    <>{UnsavedModal}
    <Modal title="Edit NSTB Record" onClose={handleClose} guard={false}
      footer={<><Btn className="btn btn-secondary" onClick={handleClose}>Cancel</Btn><Btn className="btn btn-primary" onClick={handleSave}>Save</Btn></>}>
      <ErrorBanner msg={err} onDismiss={()=>setErr('')}/>
      <div className="form-row form-row-3" style={{marginBottom:12}}>
        <div className="form-group"><label>Fiscal year *</label>
          <SearchableSelect value={shared.fy} onChange={v=>setS('fy',v)} options={FISCAL_YEARS.slice().reverse().map(fy=>({value:fy,label:`${fy} (${fyToAD(fy)})`}))}/>
        </div>
        <div className="form-group">
          <MdTextField label="Letter no." value={shared.letterNo} onChange={e=>setS('letterNo',e.target.value)}/>
        </div>
        <div className="form-group">
          <MdTextField label="Letter date" {...bsDateField(shared.letterDate, v=>setS('letterDate',v))}/>
        </div>
      </div>
      <div className="form-row form-row-2" style={{marginBottom:16}}>
        <div className="form-group">
          <MdSelect label="Letter type" value={shared.letterType} onChange={e=>setS('letterType',e.target.value)}>
            <MdOption value="Annual">Annual</MdOption>
            <MdOption value="Consolidated">Consolidated</MdOption>
          </MdSelect>
        </div>
        <div className="form-group">
          <MdTextField label="Remarks" value={shared.remarks} onChange={e=>setS('remarks',e.target.value)}/>
        </div>
      </div>
      <div className="form-group"><label>Occupation *</label>
        <SearchableSelect value={row.occupation} onChange={v=>setR('occupation',v)} placeholder="— Select occupation —"
          options={OCCUPATIONS.map(o=>({value:o.name, label:o.name}))}/>
      </div>
      <div className="form-row" style={{gridTemplateColumns:'2fr 1fr 1fr 1fr', gap:8}}>
        <div className="form-group" style={{marginBottom:0}}>
          <MdSelect label="Level" value={row.level} onChange={e=>setR('level',e.target.value)}>
            {NSTB_LEVELS.map(l=><MdOption key={l} value={l}>{l}</MdOption>)}
          </MdSelect>
        </div>
        <div className="form-group" style={{marginBottom:0}}>
          <MdTextField type="number" min="0" step="1" label="Applied" value={row.applied}
            onChange={e=>setR('applied',e.target.value===''?'':parseInt(e.target.value))}/>
        </div>
        <div className="form-group" style={{marginBottom:0}}>
          <MdTextField type="number" min="0" step="1" label="Appeared" value={row.appeared}
            onChange={e=>setR('appeared',e.target.value===''?'':parseInt(e.target.value))}/>
        </div>
        <div className="form-group" style={{marginBottom:0}}>
          <MdTextField type="number" min="0" step="1" label="Pass" value={row.pass}
            onChange={e=>setR('pass',e.target.value===''?'':parseInt(e.target.value))}/>
        </div>
      </div>
    </Modal>
    </>
  );
}

// Add subpage — shared letter + compact table, one occupation per line
function NSTBBulkPage({instituteName, onSave, onBack}) {
  const [shared, setShared] = useState({ fy:'2081/82', letterNo:'', letterDate:'', letterType:'Annual', remarks:'' });
  const [rows, setRows] = useState([EMPTY_OCC_ROW()]);
  const setS = (k,v) => setShared(s=>({...s,[k]:v}));
  const setOcc = (id,k,v) => setRows(rs => rs.map(r => r._id===id ? {...r,[k]:v} : r));
  const addRow = () => setRows(rs => [...rs, EMPTY_OCC_ROW()]);
  const removeRow = (id) => setRows(rs => rs.filter(r => r._id !== id));

  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const handleSave = async () => {
    const valid = rows.filter(r => r.occupation.trim());
    if (!valid.length) { setErr('Fill at least one occupation name.'); return; }
    const bad = firstDateError([['Letter date', shared.letterDate]]) || valid.map(r => countsProblem(r, r.occupation)).find(Boolean);
    if (bad) { setErr(bad); return; }
    setSaving(true); setErr('');
    try { await onSave(valid.map(row => ({ ...shared, ...row }))); }
    catch(e) { setErr(e.message || 'Failed to save'); }
    finally { setSaving(false); }
  };

  const thS = {fontSize:12, fontWeight:600, color:'var(--text3)', padding:'6px 8px', background:'var(--bg2)', borderBottom:'1px solid var(--border)', whiteSpace:'nowrap'};
  const tdS = {padding:'5px 4px', verticalAlign:'middle'};

  return (
    <div style={{paddingBottom:40}}>
      <div style={{display:'flex', alignItems:'flex-start', justifyContent:'space-between', marginBottom:20, flexWrap:'wrap', gap:10}}>
        <div>
          <button onClick={onBack} style={{background:'none',border:'none',cursor:'pointer',color:'var(--accent)',fontSize:13,padding:0,marginBottom:4,display:'flex',alignItems:'center',gap:4}}>
            ← Back to {instituteName}
          </button>
          <h2 style={{margin:0, fontSize:18, fontWeight:700}}>Add NSTB Records</h2>
          <div style={{fontSize:12, color:'var(--text3)', marginTop:4}}>One occupation per row — all rows share the same letter details.</div>
        </div>
        <div style={{display:'flex', gap:8}}>
          <Btn className="btn btn-ghost" onClick={addRow}><span className="material-icons-round">add</span>Add row</Btn>
          <Btn className="btn btn-secondary" onClick={onBack}>Cancel</Btn>
          <Btn className="btn btn-primary" onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : `Save ${rows.length} record${rows.length>1?'s':''}`}</Btn>
        </div>
      </div>

      {/* Shared letter details */}
      <div style={{background:'var(--bg2)', border:'1px solid var(--border)', borderRadius:8, padding:'14px 16px', marginBottom:20}}>
        <div style={{fontSize:12, fontWeight:600, color:'var(--text3)', textTransform:'uppercase', letterSpacing:'0.8px', marginBottom:12}}>Letter details (shared for all rows)</div>
        <div className="form-row form-row-3" style={{marginBottom:8}}>
          <div className="form-group" style={{marginBottom:0}}><label>Fiscal year *</label>
            <SearchableSelect value={shared.fy} onChange={v=>setS('fy',v)} options={FISCAL_YEARS.slice().reverse().map(fy=>({value:fy,label:`${fy} (${fyToAD(fy)})`}))}/>
          </div>
          <div className="form-group" style={{marginBottom:0}}>
            <MdTextField label="Letter no." value={shared.letterNo} onChange={e=>setS('letterNo',e.target.value)} placeholder="Patra Sankhya"/>
          </div>
          <div className="form-group" style={{marginBottom:0}}>
            <MdTextField label="Letter date" {...bsDateField(shared.letterDate, v=>setS('letterDate',v))}/>
          </div>
        </div>
        <div className="form-row form-row-2">
          <div className="form-group" style={{marginBottom:0}}>
            <MdSelect label="Letter type" value={shared.letterType} onChange={e=>setS('letterType',e.target.value)}>
              <MdOption value="Annual">Annual</MdOption>
              <MdOption value="Consolidated">Consolidated</MdOption>
            </MdSelect>
          </div>
          <div className="form-group" style={{marginBottom:0}}>
            <MdTextField label="Remarks" value={shared.remarks} onChange={e=>setS('remarks',e.target.value)}/>
          </div>
        </div>
      </div>

      {/* Occupation table — native inputs/selects for compact table cells */}
      <div style={{overflowX:'auto'}}>
        <table className="data-table" style={{width:'100%', borderCollapse:'collapse', fontSize:12}}>
          <thead>
            <tr>
              <th scope="col" style={{...thS, width:28}}>#</th>
              <th scope="col" style={thS}>Occupation *</th>
              <th scope="col" style={{...thS, width:120}}>Level</th>
              <th scope="col" style={{...thS, width:90}}>Applied</th>
              <th scope="col" style={{...thS, width:90}}>Appeared</th>
              <th scope="col" style={{...thS, width:90}}>Pass</th>
              <th scope="col" style={{...thS, width:80}}>Pass %</th>
              <th scope="col" style={{...thS, width:32}}></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => {
              const passRate = (parseInt(row.appeared)>0 && parseInt(row.pass)>=0) ? ((parseInt(row.pass)/parseInt(row.appeared))*100).toFixed(1) : null;
              return (
                <tr key={row._id} style={{borderBottom:'1px solid var(--border)', background: idx%2===0?'var(--surface)':'var(--bg)'}}>
                  <td style={{...tdS, textAlign:'center', color:'var(--text3)', fontSize:12}}>{idx+1}</td>
                  <td style={tdS}>
                    <SearchableSelect value={row.occupation} onChange={v=>setOcc(row._id,'occupation',v)} placeholder="— Select occupation —"
                      options={OCCUPATIONS.map(o=>({value:o.name, label:o.name}))}/>
                  </td>
                  <td style={tdS}>
                    <Select value={row.level} onChange={e=>setOcc(row._id,'level',e.target.value)} style={{fontSize:12, width:'100%'}}>
                      {NSTB_LEVELS.map(l=><option key={l}>{l}</option>)}
                    </Select>
                  </td>
                  <td style={tdS}><input aria-label="Applied" type="number" min="0" step="1" value={row.applied} onChange={e=>setOcc(row._id,'applied',e.target.value===''?'':parseInt(e.target.value))} style={{fontSize:12, width:'100%'}}/></td>
                  <td style={tdS}><input aria-label="Appeared" type="number" min="0" step="1" value={row.appeared} onChange={e=>setOcc(row._id,'appeared',e.target.value===''?'':parseInt(e.target.value))} style={{fontSize:12, width:'100%'}}/></td>
                  <td style={tdS}><input aria-label="Passed" type="number" min="0" step="1" value={row.pass} onChange={e=>setOcc(row._id,'pass',e.target.value===''?'':parseInt(e.target.value))} style={{fontSize:12, width:'100%'}}/></td>
                  <td style={{...tdS, textAlign:'center', fontWeight:600, color: passRate>70?'var(--green)':passRate>50?'var(--accent)':'var(--red)'}}>
                    {passRate ? passRate+'%' : '—'}
                  </td>
                  <td style={{...tdS, textAlign:'center'}}>
                    {rows.length > 1 && <button onClick={()=>removeRow(row._id)} style={{background:'none',border:'none',color:'var(--text3)',cursor:'pointer',padding:4,borderRadius:6,display:'flex',alignItems:'center'}} title="Remove row"><span className="material-icons-round" style={{fontSize:16}}>delete</span></button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {err && <ErrorBanner msg={err} onDismiss={()=>setErr('')}/>}
      <div style={{position:'sticky', bottom:0, background:'var(--surface)', borderTop:'1px solid var(--border)', padding:'12px 0', marginTop:20, display:'flex', justifyContent:'flex-end', gap:8}}>
        <Btn className="btn btn-ghost" onClick={addRow}><span className="material-icons-round">add</span>Add row</Btn>
        <Btn className="btn btn-secondary" onClick={onBack}>Cancel</Btn>
        <Btn className="btn btn-primary" onClick={handleSave}>Save {rows.length} record{rows.length>1?'s':''}</Btn>
      </div>
    </div>
  );
}

// Keep old name as alias for backward compat with editNSTB modal
function NSTBForm({record, onSave, onClose}) {
  return <NSTBEditModal record={record} onSave={onSave} onClose={onClose}/>;
}

export { NSTBEditModal, NSTBBulkPage };
export default NSTBForm;
