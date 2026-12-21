import { useState } from 'react';
import Modal from './ui/Modal.jsx';
import { ErrorBanner } from './ui/Modal.jsx';
import { useUnsavedGuard } from './ui/UnsavedGuard.jsx';
import SearchableSelect from './ui/SearchableSelect.jsx';
import { FISCAL_YEARS } from '../constants/data.js';
import { Btn, MdTextField } from '../md.jsx';
import { fyToAD } from '../utils/format.js';
import { bsDateField, firstDateError } from '../utils/dateInput.js';


function TaxForm({record, onSave, onClose}) {
  const [form, setForm] = useState(record || {
    fy:'2081/82', turnover:'', taxableIncome:'', taxPaid:'',
    certDate:'', karChutaNo:'', patraNo:'', incomeStatementDate:'', remarks:''
  });
  const { handleClose, markDirty, markClean, UnsavedModal } = useUnsavedGuard(onClose);
  const set = (k,v) => { markDirty(); setForm(f=>({...f,[k]:v})); };
  const [err, setErr] = useState('');

  const save = async () => {
    const bad = firstDateError([['Certificate date', form.certDate, 'bs', true], ['Income statement date', form.incomeStatementDate]]);
    if (bad) { setErr(bad); return; }
    for (const [label, v] of [['Total turnover', form.turnover], ['Taxable income', form.taxableIncome], ['Tax paid', form.taxPaid]]) {
      if (v !== '' && v != null && !(Number(v) >= 0)) { setErr(`${label} cannot be negative.`); return; }
    }
    setErr('');
    try { markClean(); await onSave(form); } catch (e) { markDirty(); setErr(e.message || 'Failed to save'); }
  };

  return (
    <>{UnsavedModal}
    <Modal title={record ? 'Edit Tax Clearance' : 'Add Tax Clearance'} onClose={handleClose} guard={false}
      footer={<>
        <Btn className="btn btn-secondary" onClick={handleClose}>Cancel</Btn>
        <Btn className="btn btn-primary" onClick={save}>Save record</Btn>
      </>}>
      <ErrorBanner msg={err} onDismiss={()=>setErr('')}/>
      <div className="form-row form-row-2">
        <div className="form-group">
          <label>Fiscal year *</label>
          <SearchableSelect value={form.fy} onChange={v=>set('fy',v)} placeholder="— Select FY —"
            options={FISCAL_YEARS.slice().reverse().map(fy=>({value:fy,label:`${fy}  (${fyToAD(fy)})`}))}/>
        </div>
        <div className="form-group">
          <MdTextField label="Certificate date *" {...bsDateField(form.certDate, v=>set('certDate',v))}/>
        </div>
      </div>
      <div className="form-row form-row-3">
        <div className="form-group">
          <MdTextField type="number" min="0" step="0.01" label="Total turnover / Karobar (NPR) *"
            value={form.turnover} onChange={e=>set('turnover',parseFloat(e.target.value)||'')}/>
        </div>
        <div className="form-group">
          <MdTextField type="number" min="0" step="0.01" label="Taxable income / Kar Yogya Aay (NPR) *"
            value={form.taxableIncome} onChange={e=>set('taxableIncome',parseFloat(e.target.value)||'')}/>
        </div>
        <div className="form-group">
          <MdTextField type="number" min="0" step="0.01" label="Tax paid / Dakhila Gareko Kar (NPR) *"
            value={form.taxPaid} onChange={e=>set('taxPaid',parseFloat(e.target.value)||'')}/>
        </div>
      </div>
      <div className="form-row form-row-3">
        <div className="form-group">
          <MdTextField label="Kar Chukta No." value={form.karChutaNo}
            onChange={e=>set('karChutaNo',e.target.value)}/>
        </div>
        <div className="form-group">
          <MdTextField label="Patra Sankhya (Letter no.)" value={form.patraNo}
            onChange={e=>set('patraNo',e.target.value)}/>
        </div>
        <div className="form-group">
          <MdTextField label="Income statement date" {...bsDateField(form.incomeStatementDate, v=>set('incomeStatementDate',v))}/>
        </div>
      </div>
      <div className="form-group">
        <MdTextField type="textarea" label="Remarks" value={form.remarks}
          onChange={e=>set('remarks',e.target.value)} rows={2}/>
      </div>
    </Modal>
    </>
  );
}
export default TaxForm;
