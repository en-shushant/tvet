import { useState } from 'react';
import { ErrorBanner } from '../ui/Modal.jsx';
import { Btn } from '../../md.jsx';
import Select from '../ui/Select.jsx';
import { GENERAL_LEVELS, VOCATIONAL_LEVELS } from '../../constants/education.js';
import { BLANK_PERSON, PERSON_TYPES, DEFAULT_LANGUAGES, emptyGeneral, emptyVocational } from './common.js';

/**
 * Just enough to find someone for a bid: who they are, how to reach them and what they can
 * train. Everything else is added on their record when a bid first needs it.
 */
export function quickPerson({ person_type, full_name, phone, level, occupation_id, degree, course }) {
  const qualifications = [];
  if (level && occupation_id) qualifications.push({ ...emptyVocational(level), occupation_id });
  if (degree) qualifications.push({ ...emptyGeneral(degree), ...(course.trim() ? { title: course.trim() } : {}) });
  return { ...BLANK_PERSON, person_type, full_name: full_name.trim(), phone: phone.trim(),
    languages: DEFAULT_LANGUAGES(), qualifications, experience: [], occupation_overrides: [] };
}

const BLANK = { person_type: 'Trainer', full_name: '', phone: '', level: '', occupation_id: '', degree: '', course: '' };

export default function QuickAdd({ occupations = [], onSave, onCancel, onFullForm, onDirtyChange }) {
  const [form, setForm] = useState(BLANK);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => { const v = e.target.value; setForm(f => ({ ...f, [k]: v })); onDirtyChange?.(true); };

  const save = async (andAnother) => {
    if (!form.full_name.trim()) return setErr('A full name is required.');
    if (!!form.level !== !!form.occupation_id) return setErr('A skill-test certificate needs both its level and its trade.');
    if (form.degree && !form.course.trim() && form.degree !== 'SLC/SEE') return setErr('Write the course or faculty of that qualification.');
    setErr(''); setSaving(true);
    try {
      await onSave(quickPerson(form), { andAnother });
      if (andAnother) { setForm(f => ({ ...BLANK, person_type: f.person_type })); onDirtyChange?.(false); }
    } catch (e) { setErr(e.message || 'Could not save.'); }
    finally { setSaving(false); }
  };

  const field = (label, control) => <label className="pf-field"><span className="pf-label">{label}</span>{control}</label>;

  return (
    <div className="fade-in">
      <div className="tw-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <button type="button" className="tw-back" onClick={onCancel}>← Human Resources</button>
          <h1 className="tw-title">Quick add</h1>
          <div className="tw-meta">Only the name is required. Add certificates and experience when a bid needs them.</div>
        </div>
        <Btn className="btn btn-ghost btn-sm" onClick={onFullForm}>Use the full form</Btn>
      </div>
      <div className="tw-panel">
        <ErrorBanner msg={err} onDismiss={() => setErr('')} />
        <div className="tw-seg pf-jump" role="group" aria-label="Role in the pool">
          {PERSON_TYPES.map(t => (
            <button key={t} type="button" aria-pressed={form.person_type === t}
              onClick={() => setForm(f => ({ ...f, person_type: t }))}>{t}</button>
          ))}
        </div>
        <div className="pf-grid pf-grid-2">
          {field('Full name *', <input className="tw-in" autoFocus value={form.full_name} onChange={set('full_name')} />)}
          {field('Phone', <input className="tw-in" type="tel" value={form.phone} onChange={set('phone')} />)}
        </div>
        <div className="pf-grid pf-grid-2">
          {field('Skill-test level', (
            <Select className="tw-in" value={form.level} onChange={set('level')}>
              <option value="">None</option>
              {VOCATIONAL_LEVELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
            </Select>
          ))}
          {field('Trade', (
            <Select className="tw-in" value={form.occupation_id} onChange={set('occupation_id')}>
              <option value="">None</option>
              {occupations.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
          ))}
        </div>
        <div className="pf-grid pf-grid-2">
          {field('School or university', (
            <Select className="tw-in" value={form.degree} onChange={set('degree')}>
              <option value="">None</option>
              {GENERAL_LEVELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
            </Select>
          ))}
          {field('Course / faculty', <input className="tw-in" value={form.course} onChange={set('course')} />)}
        </div>
        <div className="tw-foot">
          <Btn className="btn btn-ghost" onClick={onCancel}>Cancel</Btn>
          <span className="tw-foot-note" />
          <Btn className="btn btn-secondary" disabled={saving} onClick={() => save(true)}>Save and add another</Btn>
          <Btn className="btn btn-primary" disabled={saving} onClick={() => save(false)}>{saving ? 'Saving…' : 'Save to the pool'}</Btn>
        </div>
      </div>
    </div>
  );
}
