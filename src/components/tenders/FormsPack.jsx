import { FORM_LABELS, FORM_STATUSES, packFigures } from './pack.js';
import Select from '../ui/Select.jsx';

/**
 * The forms this notice asks for, one row each: switched on or off, how far it
 * is, and who approved it. Building a form is still done per bidder below.
 */
const LETTER_KEYS = ['attorney', 'declaration', 'conduct'];
export default function FormsPack({ forms, canWrite, onChange }) {
  if (!forms.length) return null;
  // The power of attorney, declarations and code of conduct are letters, written and approved one by one in the
  // Letters list below; here they are only switched on or off, so no letter is listed twice.
  const letterForms = forms.filter(x => LETTER_KEYS.includes(x.form_key));
  forms = forms.filter(x => !LETTER_KEYS.includes(x.form_key));
  const f = packFigures(forms, []);
  const when = (t) => t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return (
    <section className="tw-pack" aria-label="Forms for this notice">
      <ul className="tw-pack-list">
        {forms.map(x => {
          const meta = FORM_LABELS[x.form_key] || { name: x.form_key, hint: '' };
          const off = x.enabled === false;
          return (
            <li key={x.form_key} className={`tw-pack-row${off ? ' is-off' : ''}${x.status === 'Approved' ? ' is-done' : ''}`}>
              <label className="tw-pack-on">
                <input type="checkbox" checked={!off} disabled={!canWrite}
                  onChange={e => onChange(x.form_key, { enabled: e.target.checked })}
                  aria-label={`Include ${meta.name}`} />
              </label>
              <div className="tw-pack-name">
                <span>{meta.name}</span>
                <span className="tw-hint">
                  {off ? 'Not asked for in this notice'
                    : x.status === 'Approved' ? `Approved${x.approved_by_name ? ` by ${x.approved_by_name}` : ''} · ${when(x.approved_at)}`
                    : ''}
                </span>
              </div>
              <Select className="tw-in" style={{ width: 'auto', minWidth: 130 }} aria-label={`Status of ${meta.name}`}
                value={x.status} disabled={!canWrite || off}
                onChange={e => onChange(x.form_key, { status: e.target.value })}>
                {FORM_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </Select>
            </li>
          );
        })}
      </ul>
      {letterForms.length > 0 && (
        <div className="tw-hint" role="group" aria-label="Letters this notice asks for" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', padding: '8px 4px' }}>
          <span style={{ fontWeight: 600 }}>Letters asked for</span>
          {letterForms.map(x => (
            <label key={x.form_key} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={x.enabled !== false} disabled={!canWrite}
                onChange={e => onChange(x.form_key, { enabled: e.target.checked })} aria-label={`Include ${FORM_LABELS[x.form_key]?.name || x.form_key}`} />
              {FORM_LABELS[x.form_key]?.name || x.form_key}
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
