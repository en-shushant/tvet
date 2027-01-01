import { useState } from 'react';
import { Btn } from '../../md.jsx';
import { api } from '../../utils/api.js';
import { toast } from '../ui/Feedback.jsx';
import { adDateInput, firstDateError } from '../../utils/dateInput.js';
import DateProblem from '../ui/DateProblem.jsx';

/**
 * One firm's own settings for this bid, kept with the bidder: who signs for it, the date it
 * submits, the date on its letters, its own reference and a note. The letters on the Documents
 * tab start from these, so they are entered once, here, instead of on every download.
 */
export default function BidderSettings({ tender, bidder, token, canWrite, footer }) {
  const saved = bidder.settings || {};
  const [form, setForm] = useState({
    signatory: saved.signatory || '', designation: saved.designation || '',
    bidDate: saved.bidDate || '', letterDate: saved.letterDate || '',
    refNo: saved.refNo || '', remarks: saved.remarks || '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));
  const dirty = JSON.stringify(form) !== JSON.stringify({ signatory: '', designation: '', bidDate: '', letterDate: '', refNo: '', remarks: '', ...saved });

  const setDate = (k) => (v) => setForm(f => ({ ...f, [k]: v }));
  const saveSettings = async () => {
    const bad = firstDateError([['Bid date', form.bidDate, 'ad'], ['Letter date', form.letterDate, 'ad']]);
    if (bad) { setErr(bad); return; }
    setBusy(true); setErr('');
    try {
      const r = await api('PUT', `/tenders/${tender.id}/bidders/${bidder.id}/settings`, form, token);
      Object.assign(bidder, { settings: r.settings });   // still there when the tab is reopened
      toast('Bid settings saved.');
    } catch (e) { setErr(e.message || 'Could not save the settings.'); } finally { setBusy(false); }
  };

  const field = (label, key, props = {}, hint) => (
    <label className="tw-field" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text2)' }}>{label}</span>
      <input className="tw-in" value={form[key]} onChange={set(key)} disabled={!canWrite} {...props} />
      {hint && <span className="tw-hint" style={{ margin: 0 }}>{hint}</span>}
    </label>
  );

  return (
    <div className="tw-panel jx">
      <h2 className="tw-panel-title sr-only">Bid settings</h2>
      {err && <div role="alert" style={{ color: 'var(--error)', fontSize: 13, marginBottom: 10 }}>{err}</div>}

      <p className="tw-hint" style={{ margin: '0 0 4px' }}>Leave the signatory blank to use the firm’s own.</p>
      <div className="tw-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, margin: '12px 0 20px' }}>
        {field('Signatory', 'signatory', { placeholder: bidder.firms?.[0]?.signatory || 'Set a contact person on the firm' })}
        {field('Designation', 'designation', { placeholder: bidder.firms?.[0]?.designation || 'e.g. Managing Director' })}
      </div>
      {(bidder.firms || []).length > 1 && (
        <p className="tw-hint" style={{ marginTop: -10 }}>This bidder is a joint venture, so each firm keeps its own signatory in its letters; these two apply to a single firm only.</p>
      )}

      <div className="tw-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, margin: '12px 0 20px' }}>
        {field('Bid date', 'bidDate', adDateInput(form.bidDate, setDate('bidDate')), <>{tender.submission_date ? `The notice’s deadline is ${tender.submission_date}` : 'The day this firm submits'}<DateProblem kind="ad" value={form.bidDate} /></>)}
        {field('Letter date', 'letterDate', adDateInput(form.letterDate, setDate('letterDate')), <>Printed on the POA, declaration and ethics letters<DateProblem kind="ad" value={form.letterDate} /></>)}
        {field('Our reference no.', 'refNo', { placeholder: 'This firm’s own letter number' })}
      </div>

      <label style={{ display: 'block', margin: '12px 0 20px' }}>
        <textarea className="tw-in" rows={3} style={{ width: '100%' }} value={form.remarks} onChange={set('remarks')} disabled={!canWrite}
          placeholder="Anything to remember about this firm’s bid" aria-label="Notes" />
      </label>

      {canWrite && (
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginBottom: 18 }}>
          <Btn className="btn btn-primary" disabled={busy || !dirty} onClick={saveSettings}>{busy ? 'Saving…' : 'Save settings'}</Btn>
        </div>
      )}
      {footer && footer()}
    </div>
  );
}
