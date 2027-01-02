import { useState, useMemo } from 'react';
import { limitClientName } from '../../utils/clientName.js';
import { addressee } from '../../utils/eoiLetters.js';
import { tenderPath } from './addresses.js';
import { useProgress, ProgressNote } from './useProgress.jsx';
import Modal, { ErrorBanner } from '../ui/Modal.jsx';
import { Btn, MdTextField, MdSelect, MdOption } from '../../md.jsx';
import { FISCAL_YEARS, CLIENT_TYPES } from '../../constants/data.js';
import { BLANK_TENDER, METHODS, STAGES, WEIGHTS, noticeOf, fillFromClient } from './common.js';
import { CV_FORMATS } from '../../reports/cv.jsx';
import { getSession } from '../../utils/auth.js';
import { describeDate, normaliseDateText } from './kpis.js';
import { noticeDateField, noticeDateProblem, firstDateError } from '../../utils/dateInput.js';
import { timeProblem, problemProps } from '../../utils/fieldRules.js';

/** Under a date field: how the typed date was read, or that it could not be. */
function DateHint({ value }) {
  const d = describeDate(value);
  if (!d) return null;
  return d.ok
    ? <div className="tw-hint" style={{ margin: '2px 0 0' }}>{d.label}{d.bs ? ' (read as a BS date)' : ''}</div>
    : noticeDateProblem(value) ? null
      : <div role="alert" className="tw-hint" style={{ margin: '2px 0 0', color: 'var(--error)' }}>Could not read this date. Try 17-03-2026.</div>;
}

/** The shared date field, keeping its 24-character limit without the "0 / 24" counter under the box. */
const dateField = (value, setValue) => ({ ...noticeDateField(value, v => setValue(v.slice(0, 24))), maxLength: -1 });

/** What sits behind "More from the notice" — counted so a fold is never silent. */
const MORE_FIELDS = ['project_name', 'office_address', 'funding_agency', 'method', 'published_date',
  'document_deadline', 'submission_portal', 'client_website', 'weight_qualification',
  'weight_experience', 'weight_capacity', 'minimum_score', 'notes',
  'short_name', 'fy', 'client_address', 'client_phone', 'client_fax', 'client_email', 'letter_to_title', 'letter_to_office',
  'letter_top_1', 'letter_top_2', 'letter_bottom_1', 'letter_bottom_2', 'cv_format'];

/**
 * Step 1 — the notice.
 *
 * Only what identifies the bid and when it is due is asked up front. The rest
 * of what a notice prints (method, portal, weights, pass mark…) matters, but
 * not before anything else can happen, so it waits behind "More from the
 * notice" rather than making the first screen a wall of thirty fields.
 */
export default function NoticeStep({ tender, clients, onSave, onSaveProgress, onAddClient, footer }) {
  const [form, setForm] = useState(() => noticeOf(tender));
  const progress = useProgress({ key: 'notice-' + (tender.id || 'new'), value: form, restore: setForm, persist: onSaveProgress });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [newClient, setNewClient] = useState(null);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const isNew = !tender?.id;
  // One address serves the cover and the letters. A second box shows only for a tender saved with two different ones.
  const [twoAddresses] = useState(() => !!(tender.client_address && tender.office_address && tender.client_address !== tender.office_address));
  const setAddress = (v) => setForm(f => ({ ...f, client_address: v, ...(twoAddresses ? {} : { office_address: v }) }));

  // Only checked once at least one weight is entered — a blank notice section
  // is not a notice that scores everything at zero.
  const weightTotal = useMemo(() => {
    const vals = WEIGHTS.map(([k]) => form[k]).filter(v => v !== '' && v != null);
    if (!vals.length) return null;
    return vals.reduce((n, v) => n + (parseFloat(v) || 0), 0);
  }, [form.weight_qualification, form.weight_experience, form.weight_capacity]);

  const moreFilled = MORE_FIELDS.filter(k => {
    const v = form[k];
    return v !== '' && v != null && v !== BLANK_TENDER[k];
  }).length;

  const save = async () => {
    if (!form.title.trim()) return setErr('Give the tender a title — it is how the bid is found later.');
    const bad = firstDateError([['Submission deadline', form.submission_date, 'notice'], ['Notice date', form.published_date, 'notice'], ['Documents obtainable until', form.document_deadline, 'notice']])
      || (timeProblem(form.submission_time) && `Deadline time: ${timeProblem(form.submission_time)}`);
    if (bad) return setErr(bad);
    setErr(''); setSaving(true);
    try { await onSave(form); }
    catch (e) { setErr(`${e.message || 'Could not save the notice.'} Your changes are kept on this page. Check your connection and press Save again.`); }
    finally { setSaving(false); }
  };

  return (
    <>
      <h2 className="tw-panel-title sr-only">The basics</h2>
      <ErrorBanner msg={err} onDismiss={() => setErr('')} />

      <div className="form-group">
        <MdTextField label="Title of the assignment *" value={form.title}
          onChange={e => set('title', e.target.value)}
          placeholder="e.g. Skill Development Training in Assistant Tailor Occupation" />
      </div>

      <div className="tw-grid-2">
        <div className="form-group">
          <MdSelect label="Employer / office" value={form.client_id || ''}
            onChange={e => {
              const id = e.target.value;
              setForm(f => fillFromClient(f, clients.find(c => String(c.id) === String(id)) || (id ? { id } : null),
                clients.find(c => String(c.id) === String(f.client_id))));
            }}>
            <MdOption value="">— Not in the client list —</MdOption>
            {clients.map(c => <MdOption key={c.id} value={c.id}>{c.fullName || c.shortName}</MdOption>)}
          </MdSelect>
        </div>
        <div className="form-group">
          <MdTextField label="Reference number" value={form.reference_no || ''}
            onChange={e => set('reference_no', e.target.value)} placeholder="e.g. BNP-2082/083-CS-VST-1.7" />
        </div>
      </div>

      {!form.client_id && (
        <div className="form-group">
          <MdTextField label="Employer / office (typed)" value={form.client_name_manual || ''}
            onChange={e => set('client_name_manual', e.target.value)}
            placeholder="e.g. Budhanilkantha Municipality Office" />
          <div className="tw-hint" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
            <span>Typing it is fine, or add it to the list.</span>
            <Btn className="btn btn-secondary btn-sm" disabled={!form.client_name_manual?.trim()}
              onClick={() => setNewClient(form.client_name_manual.trim())}><span className="material-icons-round">add</span>Add to client list</Btn>
          </div>
        </div>
      )}

      <div className="form-group">
        <label className="tw-hint" htmlFor="tw-client-lines">Client’s name as printed on the cover and letters (1 to 4 lines)</label>
        <textarea id="tw-client-lines" className="tw-in" rows={4} style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical' }}
          value={form.client_name_lines || ''}
          placeholder={'Empty = the client’s name, on one line\ne.g. Ministry of Youth and Sports\nNational Youth Council'}
          onChange={e => set('client_name_lines', limitClientName(e.target.value))} />
      </div>

      <div className="tw-grid-3">
        <div className="form-group">
          <MdTextField label="Submission deadline" {...dateField(form.submission_date, v => set('submission_date', v))}
            onBlur={e => set('submission_date', normaliseDateText(e.target.value))} placeholder="e.g. 17-03-2026" />
          <DateHint value={form.submission_date} />
          <div className="tw-hint">As the notice prints it; nothing is converted.</div>
        </div>
        <div className="form-group">
          <MdTextField label="Deadline time" value={form.submission_time || ''} {...problemProps(timeProblem(form.submission_time))}
            onChange={e => set('submission_time', e.target.value)} placeholder="e.g. 12:00" />
        </div>
      </div>

      <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span className="tw-hint">This notice is</span>
        <div className="tw-seg" role="group" aria-label="Stage of this notice">
          {STAGES.map(st => (
            <button key={st} type="button" aria-pressed={form.stage === st}
              onClick={() => set('stage', st)}>
              {st === 'EOI' ? 'an EOI' : 'an RFP'}
            </button>
          ))}
        </div>
        {form.stage === 'RFP' && <span className="tw-hint">{tender?.parent_tender_id
          ? 'Taken on from the EOI, with its trades, posts and teams.'
          : 'Invited without an EOI round of yours.'}</span>}
      </div>

      <details className="tw-more tw-more-main">
        {/* Folded to keep the first screen short, but never silently: saying
            how many are filled tells someone reopening a bid that there is
            something in here worth checking. */}
        <summary>
          <span className="material-icons-round" aria-hidden="true">tune</span>
          <span className="tw-more-text">
            <strong>More details{moreFilled ? ` · ${moreFilled} filled` : ''}</strong>
            <span>Letter address, dates, client contacts, scoring</span>
          </span>
          <span className="material-icons-round tw-more-chevron" aria-hidden="true">expand_more</span>
        </summary>
        <div className="tw-section-head"><h3 className="tw-section-title">Project</h3></div>
        <div className="tw-fields">
          <div>
            <MdTextField label="Funding agency" value={form.funding_agency || ''}
              onChange={e => set('funding_agency', e.target.value)}
              placeholder="e.g. Internal Resources" />
          </div>
          <div>
            <MdSelect label="Method of consulting service" value={form.method || 'National'}
              onChange={e => set('method', e.target.value)}>
              {METHODS.map(m => <MdOption key={m} value={m}>{m}</MdOption>)}
            </MdSelect>
          </div>
          <div>
            <MdSelect label="Your fiscal year" value={form.fy || ''} onChange={e => set('fy', e.target.value)}>
              <MdOption value="">— Not set —</MdOption>
              {FISCAL_YEARS.map(f => <MdOption key={f} value={f}>{f}</MdOption>)}
            </MdSelect>
          </div>
          <div>
            <MdSelect label="CV format asked for" value={form.cv_format || ''} onChange={e => set('cv_format', e.target.value)}>
              <MdOption value="">{form.stage === 'RFP' ? '— PPMO RFP (default for an RFP) —' : '— PPMO EOI Form 3 (default for an EOI) —'}</MdOption>
              {CV_FORMATS.map(f => <MdOption key={f.id} value={f.id}>{f.label}</MdOption>)}
            </MdSelect>
          </div>
        </div>
        <div className="tw-section-head"><h3 className="tw-section-title">Dates and submission</h3></div>
        <div className="tw-fields">
          <div>
            <MdTextField label="Notice date" {...dateField(form.published_date, v => set('published_date', v))}
              onBlur={e => set('published_date', normaliseDateText(e.target.value))} placeholder="e.g. 26-02-2026" />
            <DateHint value={form.published_date} />
          </div>
          <div>
            <MdTextField label="Documents obtainable until" {...dateField(form.document_deadline, v => set('document_deadline', v))}
              onBlur={e => set('document_deadline', normaliseDateText(e.target.value))} placeholder="e.g. 17-03-2026 12:00" />
            <DateHint value={form.document_deadline} />
          </div>
          <div>
            <MdTextField label="Submitted through" value={form.submission_portal || ''}
              onChange={e => set('submission_portal', e.target.value)} />
          </div>
        </div>
        <div className="tw-section-head"><h3 className="tw-section-title">Client’s address and contacts</h3></div>
        <div className="tw-fields">
          <div className={twoAddresses ? undefined : 'tw-span'}>
            <MdTextField label="Client’s address" value={form.client_address || form.office_address || ''}
              onChange={e => setAddress(e.target.value)} placeholder="e.g. Budhanilkantha, Kathmandu" />
          </div>
          {twoAddresses && (
            <div>
              <MdTextField label="Office address on letters" value={form.office_address || ''}
                onChange={e => set('office_address', e.target.value)} />
            </div>
          )}
          <div>
            <MdTextField label="Telephone no." value={form.client_phone || ''}
              onChange={e => set('client_phone', e.target.value)} />
          </div>
          <div>
            <MdTextField label="Fax no." value={form.client_fax || ''}
              onChange={e => set('client_fax', e.target.value)} />
          </div>
          <div>
            <MdTextField label="Email address" value={form.client_email || ''}
              onChange={e => set('client_email', e.target.value)} />
          </div>
          <div>
            <MdTextField label="Client website" value={form.client_website || ''}
              onChange={e => set('client_website', e.target.value)}
              placeholder="e.g. www.budhanilkanthamun.gov.np" />
          </div>
          <div className="tw-hint tw-span">Empty address and contacts are taken from the client’s record.</div>
        </div>
        <div className="tw-section-head"><h3 className="tw-section-title">Letters are addressed to</h3></div>
        <div className="tw-address">
          <div className="tw-address-fields">
            {[['letter_to_title', 'Position', 'The Project Director'],
              ['letter_top_1', 'Top line 1'],
              ['letter_top_2', 'Top line 2'],
              ['letter_to_office', 'Client name', 'Empty = the client’s name'],
              ['letter_bottom_1', 'Bottom line 1'],
              ['letter_bottom_2', 'Bottom line 2']].map(([key, label, ph]) => (
              <MdTextField key={key} label={label} value={form[key] || ''}
                onChange={e => set(key, e.target.value)} placeholder={ph} />
            ))}
            <div className="tw-hint">Used on the letters; the four extra lines also print on the cover. Empty lines are left out.</div>
          </div>
          <div className="tw-address-preview" role="group" aria-label="How letters will be addressed">
            <div className="tw-hint">Preview</div>
            <div>To,</div>
            {addressee({ ...form, client_full_name: clients.find(c => String(c.id) === String(form.client_id))?.fullName || form.client_full_name }, [])
              .map((line, i) => <div key={i}>{line}</div>)}
          </div>
        </div>
        <div className="tw-section-head"><h3 className="tw-section-title">How it will be scored</h3>
          <span className="tw-hint">Leave blank if the notice does not say.</span>
        </div>
        <div className="tw-fields">
          {WEIGHTS.map(([key, label]) => (
            <div key={key}>
              <MdTextField label={label} value={form[key] ?? ''}
                onChange={e => set(key, e.target.value)} placeholder="e.g. 40" />
            </div>
          ))}
          <div>
            <MdTextField label="Minimum score to pass" value={form.minimum_score ?? ''}
              onChange={e => set('minimum_score', e.target.value)} placeholder="e.g. 60" />
          </div>
        </div>
        {weightTotal !== null && weightTotal !== 100 && (
          <div className="tw-warn" style={{ marginTop: 10 }}>
            The three weights come to {weightTotal}%, not 100% — worth checking against the notice.
          </div>
        )}
        <div className="tw-section-head"><h3 className="tw-section-title">Other</h3></div>
        <div className="tw-fields">
          <div className="tw-span">
            <MdTextField label="Short name for the web address" value={form.short_name || ''}
              onChange={e => set('short_name', e.target.value.slice(0, 40))}
              placeholder="e.g. Assistant Tailor, Budhanilkantha" />
            <div className="tw-hint">
              Address: {tenderPath({ id: form.id || 'N', short_name: form.short_name, title: form.title })}/notice (empty = from the title)
            </div>
          </div>
          <div className="tw-span">
            <MdTextField label="Notes" value={form.notes || ''}
              onChange={e => set('notes', e.target.value)} />
          </div>
          <label className="tw-span tw-check">
            <input type="checkbox" checked={form.association_allowed !== false} onChange={e => set('association_allowed', e.target.checked)} />
            <span>Consultants may associate (joint ventures allowed)</span>
          </label>
          {getSession()?.role === 'superadmin' && (
          <label className="tw-span tw-check">
            <input type="checkbox" checked={!form.exclude_restricted} onChange={e => set('exclude_restricted', !e.target.checked)} />
            <span>Include superadmin-only assignments in this bid’s reports</span>
          </label>
          )}
        </div>
      </details>

      {footer({
        primary: (
          <Btn className="btn btn-primary" disabled={saving} onClick={save}>
            {saving ? 'Saving…' : isNew ? 'Create tender and continue →' : 'Save and continue →'}
          </Btn>
        ),
        note: <ProgressNote progress={progress} />,
      })}

      {newClient !== null && (
        <NewClientModal initialName={newClient} onClose={() => setNewClient(null)}
          onSave={async (c) => {
            const created = await onAddClient(c);
            // Selected straight away, and the typed copy dropped — leaving both
            // would show the bid as unlinked despite the client now existing.
            setForm(f => ({ ...fillFromClient(f, created, clients.find(c => String(c.id) === String(f.client_id))), client_name_manual: '' }));
            setNewClient(null);
          }} />
      )}
    </>
  );
}

/**
 * Add the employer to master data without leaving the tender.
 *
 * A notice often comes from an office nobody has bid to before. Typing the name
 * alone works — it is kept as free text and the Clients screen can reconcile it
 * — but it would not be selectable next time, and the second typing is where
 * the spelling drifts.
 */
function NewClientModal({ initialName, onSave, onClose }) {
  const [form, setForm] = useState({
    fullName: initialName || '', shortName: '', type: 'Government', address: '',
  });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <Modal title="Add employer to the client list" onClose={onClose}
      footer={<>
        <Btn className="btn btn-secondary" onClick={onClose}>Cancel</Btn>
        <Btn className="btn btn-primary" disabled={saving || !form.fullName.trim() || !form.shortName.trim()}
          onClick={async () => {
            setErr(''); setSaving(true);
            try { await onSave(form); }
            catch (e) { setErr(e.message || 'Could not add the client'); }
            finally { setSaving(false); }
          }}>{saving ? 'Adding…' : 'Add and use'}</Btn>
      </>}>
      <ErrorBanner msg={err} onDismiss={() => setErr('')} />
      <div className="form-group">
        <MdTextField label="Full name *" value={form.fullName}
          onChange={e => set('fullName', e.target.value)} />
      </div>
      <div className="form-row form-row-2">
        <div className="form-group">
          <MdTextField label="Short name / acronym *" value={form.shortName}
            onChange={e => set('shortName', e.target.value)} placeholder="e.g. BNP" />
        </div>
        <div className="form-group">
          <MdSelect label="Type" value={form.type} onChange={e => set('type', e.target.value)}>
            {CLIENT_TYPES.map(t => <MdOption key={t} value={t}>{t}</MdOption>)}
          </MdSelect>
        </div>
      </div>
      <div className="form-group">
        <MdTextField label="Address" value={form.address} onChange={e => set('address', e.target.value)} />
      </div>
    </Modal>
  );
}
