import { maskYear, yearProblem } from '../../utils/dateInput.js';
import { Fragment, useState, useMemo, useRef, useEffect } from 'react';
import { ErrorBanner } from '../ui/Modal.jsx';
import { Btn } from '../../md.jsx';
import { GENERAL_LEVELS, VOCATIONAL_LEVELS, levelOfQualification,
         labelOfGeneral } from '../../constants/education.js';
import { PERSON_TYPES, TRAINING_KINDS, FLUENCY, BLANK_PERSON, emptyGeneral, emptyVocational,
         emptyTraining, emptyExp, emptyLang, sectionOf, DEFAULT_LANGUAGES, TOT_TITLE, TOT_PROVIDERS, totProviderOf, totHasDates, maxEvents,
         isBasicEducation, COMMON_BOARDS, CITIZENSHIP_DISTRICTS, canonicalDistrict, maskBsDate, maskAdDate, normaliseAdDate, isRealAdDate, isBsDate, bsDaysBetween, adDaysBetween, adToBsDate, bsToAdDate } from './common.js';
import Select from '../ui/Select.jsx';
import NstbLookup from './NstbLookup.jsx';
import NewTradeForm from './NewTradeForm.jsx';
import SuggestInput from '../ui/SuggestInput.jsx';
import { useInstitutions, withTyped } from './useInstitutions.js';
import { getSession } from '../../utils/auth.js';
import NepaliInput from '../ui/NepaliInput.jsx';

/**
 * Adding or editing someone in the pool, as one page.
 *
 * Everything is on one scroll rather than behind five tabs: a record is typed
 * from a stack of certificates in one sitting, and tabs hid whether a section
 * had been done at all. The rail jumps between sections and says what each
 * holds. Each certificate is one compact row, and the education toggle means a
 * degree asks only what a degree needs and an NSTB certificate only what that
 * needs.
 */
export default function PersonEditor({ person, newType, rules, occupations, onSave, onCancel, onDirtyChange }) {
  const isNew = !person?.id;
  const institutions = useInstitutions(getSession()?.token);
  const [form, setForm] = useState(() => ({
    ...BLANK_PERSON, ...(person || {}),
    citizenship_district: canonicalDistrict(person?.citizenship_district),
    // "Add trainer" / "Add support staff" arrive with the role already chosen.
    ...(!person && PERSON_TYPES.includes(newType) ? { person_type: newType } : {}),
    // A person loaded from the server may predate these, and every section maps
    // over them unconditionally.
    // Nepali and English are on every CV here; anything else is added.
    languages: person?.languages?.length ? person.languages : DEFAULT_LANGUAGES(),
    qualifications: person?.qualifications || [],
    experience: person?.experience || [],
    occupation_overrides: person?.occupation_overrides || [],
  }));
  const [err, setErr] = useState('');
  // Whether the form holds changes that are not saved: the pool asks before leaving it, and before the tab closes.
  const baseline = useRef(null);
  if (baseline.current === null) baseline.current = JSON.stringify(form);
  useEffect(() => { onDirtyChange?.(JSON.stringify(form) !== baseline.current); }, [form]);
  useEffect(() => () => onDirtyChange?.(false), []);
  const [saving, setSaving] = useState(false);
  const [occQuery, setOccQuery] = useState('');
  const [newTradeAt, setNewTradeAt] = useState(null);   // qualification index adding a trade
  // Usually the same as permanent; ticked only when it is not.
  const [tempDifferent, setTempDifferent] = useState(() => !!person?.temporary_address
    && String(person.temporary_address).trim() !== String(person.permanent_address || '').trim());
  const refs = { personal: useRef(null), education: useRef(null), training: useRef(null),
                 experience: useRef(null), cv: useRef(null), trades: useRef(null) };

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setRow = (key, i, k, v) =>
    setForm(f => ({ ...f, [key]: f[key].map((r, idx) => idx === i ? { ...r, [k]: v } : r) }));
  const addRow = (key, row) => setForm(f => ({ ...f, [key]: [...f[key], row] }));
  // The rules arrive a few seconds after the pool opens, so a TOT added before then has no rule yet. Link the
  // "Training of Trainers" rule as soon as it is here, for any TOT still on its default title and without a rule.
  useEffect(() => {
    const rule = ruleNamed('TOT', TOT_TITLE);
    if (!rule) return;
    setForm(f => f.qualifications.some(q => q.kind === 'TOT' && !q.rule_id && String(q.title || '').trim() === TOT_TITLE)
      ? { ...f, qualifications: f.qualifications.map(q => (q.kind === 'TOT' && !q.rule_id && String(q.title || '').trim() === TOT_TITLE ? { ...q, rule_id: rule.id } : q)) }
      : f);
  }, [rules]);
  // A TOT is nearly always TITI or NAVT: one click adds it with the giver chosen, and the cursor lands on its start date.
  const addTot = (given) => {
    const at = form.qualifications.length;
    // The "Training of Trainers" rule already exists once anyone has had a TOT saved: link it, rather than saying it is new.
    addRow('qualifications', { ...emptyTraining('TOT'), rule_id: ruleNamed('TOT', TOT_TITLE)?.id || '', ...given });
    setTimeout(() => document.getElementById(`tot-start-${at}`)?.focus(), 0);
  };
  const delRow = (key, i) => setForm(f => ({ ...f, [key]: f[key].filter((_, idx) => idx !== i) }));
  // Degrees and trainings are named after qualification rules: typing a name
  // that matches one links it; a new name becomes a rule when the person is saved.
  const ruleKind = (q) => (q.kind === 'TOT' ? 'TOT' : q.kind === 'Training' ? 'Training' : 'Academic');
  const rulesOfKind = (kind) => rules.filter(r => r.kind === kind);
  const ruleNamed = (kind, name) => {
    const n = String(name || '').trim().toLowerCase();
    return n ? rulesOfKind(kind).find(r => r.name.trim().toLowerCase() === n) : null;
  };
  // Only degree rules at this row's level: a Diploma row never suggests a Bachelor.
  const degreeNames = (level) => (level ? rulesOfKind('Academic').filter(r => r.qual_level === level).map(r => r.name) : []);
  const setTitle = (i, v) => setForm(f => ({ ...f, qualifications: f.qualifications.map((q, idx) => {
    if (idx !== i) return q;
    const kind = ruleKind(q);
    const linked = rules.find(r => String(r.id) === String(q.rule_id));
    // Follow the title only while the rule was chosen by the title (or not at all).
    const follows = !q.rule_id || (linked && ruleNamed(kind, q.title)?.id === linked.id);
    return { ...q, title: v, ...(follows ? { rule_id: ruleNamed(kind, v)?.id || '' } : {}) };
  }) }));
  const ruleHint = (q, fallback) => (String(q.title || '').trim() && !q.rule_id
    ? `“${q.title.trim()}” is new — it will be added to Qualification rules when saved, to choose its trades there.`
    : fallback);

  // A TOT date typed in one calendar fills the other.
  const setTotDate = (i, which, cal, v) => setForm(f => ({ ...f, qualifications: f.qualifications.map((q, idx) => {
    if (idx !== i) return q;
    // The other calendar is recomputed on every change, and blank while the
    // typed one is incomplete — so the two never disagree.
    return cal === 'ad'
      ? { ...q, [`${which}_date_ad`]: v, [`${which}_date`]: isRealAdDate(v) ? adToBsDate(v) : '' }
      : { ...q, [`${which}_date`]: v, [`${which}_date_ad`]: bsToAdDate(v) };
  }) }));

  // Indices kept alongside, so a row in one list still writes to its real place
  // in the single array the server saves.
  const quals = form.qualifications.map((q, i) => ({ q, i }));
  const general = quals.filter(({ q }) => sectionOf(q) === 'general');
  const vocational = quals.filter(({ q }) => sectionOf(q) === 'vocational');
  const trainings = quals.filter(({ q }) => sectionOf(q) === 'training');

  const overrideFor = (id) => form.occupation_overrides.find(o => String(o.occupation_id) === String(id));
  const setOverride = (id, mode) => setForm(f => {
    const rest = f.occupation_overrides.filter(o => String(o.occupation_id) !== String(id));
    return { ...f, occupation_overrides: mode ? [...rest, { occupation_id: id, mode }] : rest };
  });
  const shownOccupations = useMemo(() => {
    const needle = occQuery.trim().toLowerCase();
    // The ones already set float to the top, so an exception is never lost in a list of hundreds.
    const list = needle
      ? occupations.filter(o => o.name.toLowerCase().includes(needle) || (o.sector || '').toLowerCase().includes(needle))
      : occupations;
    return [...list].sort((a, b) => (overrideFor(b.id) ? 1 : 0) - (overrideFor(a.id) ? 1 : 0));
  }, [occupations, occQuery, form.occupation_overrides]);

  /** Anything that would print wrong on a CV, said before saving rather than after. */
  const problems = () => {
    const out = [];
    if (!form.full_name.trim()) out.push({ at: 'personal', msg: 'A full name is required.' });
    const badYear = form.qualifications.find(q => q.passed_year && !/^\d{4}$/.test(String(q.passed_year).trim()));
    if (badYear) out.push({ at: sectionOf(badYear) === 'training' ? 'training' : 'education',
      msg: `“${badYear.passed_year}” is not a year — write it as four digits, e.g. 2072.` });
    if (form.date_of_birth && !isBsDate(form.date_of_birth)) {
      out.push({ at: 'personal', msg: `Date of birth “${form.date_of_birth}” is not complete — write it as 2058/09/11.` });
    }
    const badTot = form.qualifications.find(q => q.kind === 'TOT'
      && ((q.start_date && !isBsDate(q.start_date)) || (q.end_date && !isBsDate(q.end_date))
        || (q.start_date_ad && !isRealAdDate(q.start_date_ad)) || (q.end_date_ad && !isRealAdDate(q.end_date_ad))
        || (isBsDate(q.start_date) && isBsDate(q.end_date) && q.end_date < q.start_date)
        || (isRealAdDate(q.start_date_ad) && isRealAdDate(q.end_date_ad) && q.end_date_ad < q.start_date_ad)));
    if (badTot) out.push({ at: 'training', msg: 'A TOT’s dates need to be complete (write them as 2024-02-05), and it cannot end before it starts.' });
    if (form.person_type === 'Trainer' && form.qualifications.length && form.qualifications.every(isBasicEducation)) {
      out.push({ at: 'education', msg: 'SLC and +2 alone cannot qualify someone to train. Make them support staff, or add a qualification that does.' });
    }
    const noGiver = form.qualifications.find(q => q.kind === 'TOT' && totHasDates(q) && !String(q.institution || '').trim());
    if (noGiver) out.push({ at: 'training', msg: 'A TOT with dates needs who gave it — choose TITI, NAVT or Other.' });
    const tooMany = form.experience.find(e => { const cap = maxEvents(e); return cap != null && parseInt(e.events_count, 10) > cap; });
    if (tooMany) out.push({ at: 'experience', msg: `${tooMany.organisation || 'A job'}: at most ${maxEvents(tooMany)} events for those dates — four a year.` });
    const noLevel = form.qualifications.find(q => sectionOf(q) === 'vocational' && !q.level);
    if (noLevel) out.push({ at: 'education', msg: 'A vocational certificate needs its level.' });
    const noTrade = form.qualifications.find(q => sectionOf(q) === 'vocational' && !q.occupation_id);
    if (noTrade) out.push({ at: 'education', msg: 'A vocational certificate needs its trade — choose the occupation, or add it as a new trade.' });
    const gen = form.qualifications.filter(q => sectionOf(q) === 'general');
    if (gen.some(q => !String(q.title || '').trim())) out.push({ at: 'education', msg: 'Each general qualification needs its course / faculty.' });
    if (gen.some(q => !String(q.institution || '').trim())) out.push({ at: 'education', msg: 'Each general qualification needs its college / institute.' });
    return out;
  };

  const save = async (andAnother = false) => {
    const found = problems();
    if (found.length) {
      setErr(found[0].msg);
      refs[found[0].at]?.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    setErr(''); setSaving(true);
    try {
      await onSave({ ...form,
        temporary_address: tempDifferent ? form.temporary_address : form.permanent_address }, { andAnother });
      if (andAnother) {
        // Keep the role, since a batch is usually one kind of person.
        setForm({ ...BLANK_PERSON, person_type: form.person_type, languages: DEFAULT_LANGUAGES() });
        setTempDifferent(false);
        refs.personal.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch (e) { setErr(e.message || 'Could not save.'); }
    finally { setSaving(false); }
  };

  const jump = (key) => refs[key]?.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const rail = [
    { key: 'personal', label: 'Personal', sum: form.full_name.trim() || 'Name and identity' },
    { key: 'education', label: 'Education',
      sum: general.length || vocational.length
        ? [general.length && `${general.length} general`, vocational.length && `${vocational.length} vocational`].filter(Boolean).join(' · ')
        : 'Degrees and NSTB certificates' },
    { key: 'training', label: 'Training & TOT',
      sum: trainings.length ? `${trainings.length} recorded` : 'Short courses and TOT' },
    { key: 'experience', label: 'Experience',
      sum: form.experience.length ? `${form.experience.length} position${form.experience.length === 1 ? '' : 's'}` : 'Where they have worked' },
    { key: 'cv', label: 'For the CV', sum: 'Profession, languages' },
    { key: 'trades', label: 'Exceptions',
      sum: form.occupation_overrides.length ? `${form.occupation_overrides.length} set` : 'Only when the rules are wrong' },
  ];

  // Institutes already on other records, plus any typed on this form's other rows (not the row being typed in,
  // or what is being typed would count as already entered).
  const isTrainingRow = (q) => q.stream === 'Vocational' || ['Skill Test', 'Training', 'TOT'].includes(q.kind);
  const trainingNames = (self) => withTyped(institutions.training,
    form.qualifications.filter((q, k) => k !== self && isTrainingRow(q)).map(q => q.institution));
  // Boards and universities: the usual ones, what other records hold, and what other rows of this form have.
  const boardNames = (self) => withTyped(withTyped(COMMON_BOARDS, institutions.board),
    form.qualifications.filter((q, k) => k !== self && !isTrainingRow(q)).map(q => q.board));
  const collegeNames = (self) => withTyped(institutions.college,
    form.qualifications.filter((q, k) => k !== self && !isTrainingRow(q)).map(q => q.institution));

  return (
    <div className="fade-in">
      <div className="tw-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <button type="button" className="tw-back" onClick={onCancel}>← {isNew ? 'Human Resources' : person.full_name}</button>
          <h1 className="tw-title">{isNew ? 'Add to the pool' : `Edit ${person.full_name}`}</h1>
          <div className="tw-meta">Type it off the certificates. Only the name is required — the rest can follow.</div>
        </div>
      </div>

      <div className="tw">
        <ol className="tw-rail" aria-label="Sections">
          {rail.map((s, i) => (
            <li key={s.key}>
              <button type="button" className="tw-step" onClick={() => jump(s.key)}
                aria-label={`${s.label}: ${s.sum}`}>
                <span className="tw-step-n">{i + 1}</span>
                <span className="tw-step-label">{s.label}</span>
                <span className="tw-step-sum">{s.sum}</span>
              </button>
            </li>
          ))}
        </ol>

        <div className="tw-panel">
          <ErrorBanner msg={err} onDismiss={() => setErr('')} />

          {/* ── Personal ── */}
          <section ref={refs.personal} className="pf-section">
            <h2 className="tw-panel-title">Personal details</h2>
            <div className="pf-role">
              <Field label="Role in the pool" group>
                <div className="tw-seg" role="group" aria-label="Role in the pool">
                  {PERSON_TYPES.map(t => (
                    <button key={t} type="button" aria-pressed={form.person_type === t}
                      onClick={() => set('person_type', t)}>{t}</button>
                  ))}
                </div>
              </Field>
            </div>

            <h3 className="pf-sub">Name</h3>
            <div className="pf-grid pf-grid-3">
              <Field label="Full name *">
                <input className="tw-in" value={form.full_name} autoFocus={isNew}
                  onChange={e => set('full_name', e.target.value)} placeholder="As on the citizenship" />
              </Field>
              <Field label="Name in Nepali">
                <NepaliInput className="tw-in" value={form.full_name_np || ''} onChange={e => set('full_name_np', e.target.value)} />
              </Field>
              <Field label="Father's name">
                <input className="tw-in" value={form.father_name || ''} onChange={e => set('father_name', e.target.value)} />
              </Field>
            </div>

            <h3 className="pf-sub">Birth and citizenship</h3>
            <div className="pf-grid pf-grid-4">
              <Field label="Gender">
                <Select className="tw-in" value={form.gender || ''} onChange={e => set('gender', e.target.value)}>
                  <option value="">Not recorded</option>
                  <option>Female</option><option>Male</option><option>Other</option>
                </Select>
              </Field>
              <Field label="Date of birth (BS)">
                <input className="tw-in" value={form.date_of_birth || ''} placeholder="2058/09/11" inputMode="numeric"
                  maxLength={10} onChange={e => set('date_of_birth', maskBsDate(e.target.value))} />
              </Field>
              <Field label="Citizenship number">
                <input className="tw-in" value={form.citizenship_no || ''} onChange={e => set('citizenship_no', e.target.value)} />
              </Field>
              <Field label="Issued in district">
                {/* The 79 places on a citizenship certificate; type the first letters to jump. A value an old
                    record holds that is not in the list stays selectable, so nothing is lost on save. */}
                <Select className="tw-in" value={form.citizenship_district || ''} onChange={e => set('citizenship_district', e.target.value)}>
                  <option value="">Choose…</option>
                  {form.citizenship_district && !CITIZENSHIP_DISTRICTS.includes(form.citizenship_district)
                    && <option value={form.citizenship_district}>{form.citizenship_district} (not in the list)</option>}
                  {CITIZENSHIP_DISTRICTS.map(d => <option key={d} value={d}>{d}</option>)}
                </Select>
              </Field>
            </div>

            <h3 className="pf-sub">Contact</h3>
            <div className="pf-grid pf-grid-2">
              <Field label="Phone">
                <input className="tw-in" type="tel" value={form.phone || ''} onChange={e => set('phone', e.target.value)} />
              </Field>
              <Field label="Email">
                <input className="tw-in" type="email" value={form.email || ''} onChange={e => set('email', e.target.value)} />
              </Field>
            </div>

            <h3 className="pf-sub">Address</h3>
            <div className="pf-grid pf-grid-2">
              <Field label="Permanent address">
                <input className="tw-in" value={form.permanent_address || ''} onChange={e => set('permanent_address', e.target.value)} />
              </Field>
              {tempDifferent ? (
                <Field label="Temporary address">
                  <input className="tw-in" value={form.temporary_address || ''} autoFocus
                    onChange={e => set('temporary_address', e.target.value)} />
                </Field>
              ) : (
                <Field label="Temporary address" group>
                  <div className="tw-in pf-mirror" aria-live="polite">
                    {form.permanent_address?.trim() || <span className="pf-hint">Same as permanent</span>}
                  </div>
                </Field>
              )}
            </div>
            <label className="pf-check" style={{ marginBottom: 8 }}>
              <input type="checkbox" checked={tempDifferent}
                onChange={e => { setTempDifferent(e.target.checked);
                  // Start from the permanent address, since a temporary one is often a variation of it.
                  if (e.target.checked && !form.temporary_address) set('temporary_address', form.permanent_address || ''); }} />
              Temporary address is different from permanent
            </label>
            <details className="tw-more" open={(form.remarks || form.is_active === false) ? true : undefined}>
              <summary>More — remarks and availability{form.is_active === false ? ' · not available' : ''}</summary>
              <Field label="Remarks">
                <input className="tw-in" value={form.remarks || ''} onChange={e => set('remarks', e.target.value)} />
              </Field>
              <label className="pf-check">
                <input type="checkbox" checked={form.is_active !== false} onChange={e => set('is_active', e.target.checked)} />
                Available to propose — untick for someone who has left, without deleting their record
              </label>
            </details>
          </section>

          {/* ── Education ── */}
          <section ref={refs.education} className="pf-section">
            <h2 className="tw-panel-title">Education</h2>
            <p className="tw-hint" style={{ margin: '0 0 12px' }}>
              Someone can have both: school or university, and National Skill Testing Board certificates. Add whichever they hold.
            </p>

            <div className="tw-section-head">
              <h3 className="tw-section-title">General — school and university</h3>
              <span className="tw-seg-n">{general.length}</span>
            </div>
              {general.length === 0 && <div className="tw-empty">No general education yet — pick the level below.</div>}
              {general.map(({ q, i }) => {
                const guessed = !q.education_level && levelOfQualification(q);
                return (
                  <div key={i} className="pf-row">
                    <div className="pf-line pf-line-gen1">
                      <Field label="Level">
                        <Select className="tw-in" value={q.education_level || ''}
                          onChange={e => setRow('qualifications', i, 'education_level', e.target.value)}>
                          <option value="">{guessed ? `${labelOfGeneral(guessed)} (from title)` : 'Choose…'}</option>
                          {GENERAL_LEVELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
                        </Select>
                      </Field>
                      <Field label="Course / faculty *">
                        <SuggestInput className="tw-in" value={q.title || ''} placeholder="e.g. Diploma in Civil Engineering"
                          suggestions={degreeNames(q.education_level)} onChange={v => setTitle(i, v)} />
                      </Field>
                      <Field label="Passed (BS)">
                        <input className="tw-in num" value={q.passed_year || ''} placeholder="2072" inputMode="numeric"
                          maxLength={4} aria-invalid={!!q.passed_year && !!yearProblem(q.passed_year) || undefined}
                          onChange={e => setRow('qualifications', i, 'passed_year', maskYear(e.target.value))} />
                      </Field>
                      <Field label="Division / %">
                        <input className="tw-in" value={q.division || ''} placeholder="First"
                          onChange={e => setRow('qualifications', i, 'division', e.target.value)} />
                      </Field>
                      <RemoveBtn label="this qualification" onClick={() => delRow('qualifications', i)} />
                    </div>
                    <div className="pf-line pf-line-gen2">
                      <Field label="College / institute *">
                        <SuggestInput className="tw-in" value={q.institution || ''} aria-invalid={!String(q.institution || '').trim()}
                          suggestions={collegeNames(i)} groupLabel="Already entered" limit={60} creatable
                          onChange={v => setRow('qualifications', i, 'institution', v)} />
                      </Field>
                      <Field label="Board / university">
                        <SuggestInput className="tw-in" value={q.board || ''} placeholder="e.g. TU, CTEVT, NEB"
                          suggestions={boardNames(i)} groupLabel="Already entered" limit={60} creatable
                          onChange={v => setRow('qualifications', i, 'board', v)} />
                      </Field>
                      {isBasicEducation(q) ? (
                        <Field label="Qualifies them to train" hint="SLC and +2 do not qualify anyone to train. With only these, they can be support staff.">
                          <input className="tw-in" value="Nothing" readOnly aria-readonly="true" />
                        </Field>
                      ) : (
                      <Field label="Qualifies them to train" hint={ruleHint(q, 'Picked from the course name when it matches a rule.')}>
                        <Select className="tw-in" value={q.rule_id || ''}
                          onChange={e => setRow('qualifications', i, 'rule_id', e.target.value)}>
                          <option value="">{String(q.title || '').trim() ? 'New rule from this course name' : 'Nothing on its own'}</option>
                          {rulesOfKind('Academic').filter(r => !q.education_level || !r.qual_level || r.qual_level === q.education_level || String(r.id) === String(q.rule_id))
                            .map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </Select>
                      </Field>
                      )}
                    </div>
                  </div>
                );
              })}
              <div className="tw-chips" style={{ marginTop: 8 }}>
                <span className="tw-hint">Add:</span>
                {GENERAL_LEVELS.map(l => (
                  <button key={l.value} type="button" className="tw-chip"
                    onClick={() => addRow('qualifications', emptyGeneral(l.value))}>+ {l.label}</button>
                ))}
              </div>

            <div className="tw-section-head" style={{ marginTop: 22 }}>
              <h3 className="tw-section-title">Vocational — NSTB skill tests</h3>
              <span className="tw-seg-n">{vocational.length}</span>
            </div>
            <details className="tw-more" style={{ borderTop: 'none', paddingTop: 0 }}>
              <summary>Fill from the published NSTB results (date of birth and symbol number)</summary>
              <NstbLookup
                  dob={form.date_of_birth} onDob={v => set('date_of_birth', v)}
                  occupations={occupations} personName={form.full_name}
                  existing={vocational.map(({ q }) => q)}
                  onAdd={row => addRow('qualifications', row)}
                  onFillPerson={({ full_name, father_name }) => setForm(f => ({ ...f,
                    full_name: f.full_name?.trim() ? f.full_name : (full_name || ''),
                    father_name: f.father_name?.trim() ? f.father_name : (father_name || '') }))}/>

            </details>
              {vocational.length === 0 && <div className="tw-empty">No NSTB certificates yet — pick the level below.</div>}
              {vocational.map(({ q, i }) => (
                <div key={i} className="pf-row">
                  <div className="pf-line pf-line-voc">
                    <Field label="Level">
                      <Select className="tw-in" value={q.level || ''}
                        onChange={e => setRow('qualifications', i, 'level', e.target.value)}>
                        <option value="">Choose…</option>
                        {VOCATIONAL_LEVELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
                      </Select>
                    </Field>
                    <Field label="Trade on the certificate *">
                      <Select className="tw-in" value={q.occupation_id || ''}
                        onChange={e => e.target.value === '__new'
                          ? setNewTradeAt(i)
                          : setRow('qualifications', i, 'occupation_id', e.target.value)}>
                        <option value="">Choose the occupation…</option>
                        {occupations.map(o => <option key={o.id} value={o.id}>{o.name}{o.level ? ` · ${o.level}` : ''}</option>)}
                        <option value="__new">+ Add a new trade…</option>
                      </Select>
                    </Field>
                    <Field label="Passed (BS)">
                      <input className="tw-in num" value={q.passed_year || ''} placeholder="2074" inputMode="numeric"
                        maxLength={4} aria-invalid={!!q.passed_year && !!yearProblem(q.passed_year) || undefined}
                          onChange={e => setRow('qualifications', i, 'passed_year', maskYear(e.target.value))} />
                    </Field>
                    <RemoveBtn label="this certificate" onClick={() => delRow('qualifications', i)} />
                  </div>
                  {newTradeAt === i && (
                    <NewTradeForm level={q.level} onCancel={() => setNewTradeAt(null)}
                      onDone={occ => { setRow('qualifications', i, 'occupation_id', occ.id); setNewTradeAt(null); }}/>
                  )}
                  <div className="pf-line pf-line-voc2">
                    <Field label="Certificate number">
                      <input className="tw-in" value={q.certificate_no || ''}
                        onChange={e => setRow('qualifications', i, 'certificate_no', e.target.value)} />
                    </Field>
                    <Field label="Tested by">
                      <input className="tw-in" value={q.board || ''} placeholder="NSTB"
                        onChange={e => setRow('qualifications', i, 'board', e.target.value)} />
                    </Field>
                    <Field label="Training institute">
                      <SuggestInput className="tw-in" value={q.institution || ''} placeholder="Where they trained, if known"
                        suggestions={trainingNames(i)} groupLabel="Already entered" limit={60} creatable
                        onChange={v => setRow('qualifications', i, 'institution', v)} />
                    </Field>
                  </div>
                </div>
              ))}
              <div className="tw-chips" style={{ marginTop: 8 }}>
                <span className="tw-hint">Add:</span>
                {VOCATIONAL_LEVELS.map(l => (
                  <button key={l.value} type="button" className="tw-chip"
                    onClick={() => addRow('qualifications', emptyVocational(l.value))}>+ {l.label}</button>
                ))}
              </div>
          </section>

          {/* ── Training & TOT ── */}
          <section ref={refs.training} className="pf-section">
            <h2 className="tw-panel-title">Training &amp; TOT</h2>
            <p className="tw-hint" style={{ margin: '0 0 12px' }}>
              Short courses and Training of Trainers. A tender asking for “computer training” is matched against these titles.
            </p>
            {trainings.length === 0 && <div className="tw-empty">None yet.</div>}
            {trainings.map(({ q, i }) => {
              // A TOT is mostly the same every time: who gave it and the two dates. Everything else is one line away.
              if (q.kind === 'TOT') {
                const auto = adDaysBetween(q.start_date_ad, q.end_date_ad) ?? bsDaysBetween(q.start_date, q.end_date);
                const choice = q.given_by_other ? 'Other' : totProviderOf(q.institution);
                const required = totHasDates(q);
                const missing = required && !String(q.institution || '').trim();
                const pickGiver = (v) => {
                  const known = TOT_PROVIDERS.find(p => p.id === v);
                  setRow('qualifications', i, 'given_by_other', v === 'Other');
                  setRow('qualifications', i, 'institution', known ? known.name
                    : v === 'Other' && totProviderOf(q.institution) === 'Other' ? q.institution : '');
                };
                const titleIsDefault = String(q.title || '').trim() === TOT_TITLE;
                return (
                  <div key={i} className="pf-row">
                    <div className="pf-line pf-line-tot">
                      <Field label={required ? 'Given by *' : 'Given by'} group hint={TOT_PROVIDERS.find(p => p.id === choice)?.name}>
                        <div className="tw-seg" role="group" aria-label="Given by" aria-invalid={missing || undefined}>
                          {[...TOT_PROVIDERS.map(p => p.id), 'Other'].map(v => (
                            <button key={v} type="button" aria-pressed={choice === v} onClick={() => pickGiver(v)}>{v}</button>
                          ))}
                        </div>
                      </Field>
                      {[['start', 'Start date'], ['end', 'End date']].map(([k, lbl]) => (
                        <Field key={k} label={lbl}>
                          {/* English only, as printed on the certificate; the Nepali date is worked out and saved with it. An
                              older TOT that has only a Nepali date shows its English equivalent. Typed as digits: 20240205
                              becomes 2024-02-05, and a finished start date moves on to the end date. */}
                          {(() => {
                            const val = q[`${k}_date_ad`] || bsToAdDate(q[`${k}_date`]) || '';
                            return (
                              <input id={`tot-${k}-${i}`} className="tw-in num" value={val} inputMode="numeric" autoComplete="off"
                                placeholder="YYYY-MM-DD" maxLength={10} aria-invalid={val.length >= 10 && !isRealAdDate(val)}
                                onChange={e => {
                                  const next = maskAdDate(e.target.value);
                                  setTotDate(i, k, 'ad', next);
                                  // Only when typing has just completed it, so correcting a finished date does not jump away.
                                  if (k === 'start' && isRealAdDate(next) && !isRealAdDate(val)) {
                                    document.getElementById(`tot-end-${i}`)?.focus();
                                  }
                                }}
                                onBlur={e => { const now = e.target.value; const n = normaliseAdDate(now); if (n !== now) setTotDate(i, k, 'ad', n); }} />
                            );
                          })()}
                        </Field>
                      ))}
                      <Field label="Days" hint={auto ? 'Counted from the dates' : undefined}>
                        <input className="tw-in num" value={auto ?? (q.duration_days || '')} readOnly={auto != null}
                          inputMode="numeric" placeholder="21"
                          onChange={e => setRow('qualifications', i, 'duration_days', e.target.value.replace(/\D/g, ''))} />
                      </Field>
                      <RemoveBtn label="this training" onClick={() => delRow('qualifications', i)} />
                    </div>
                    {choice === 'Other' && (
                      <Field label="Name of the institute">
                        <SuggestInput className="tw-in" value={q.institution || ''} autoFocus={!q.institution}
                          placeholder="Name of the institute" aria-invalid={missing}
                          suggestions={trainingNames(i)} groupLabel="Already entered" limit={60} creatable
                          onChange={v => setRow('qualifications', i, 'institution', v)} />
                      </Field>
                    )}
                    {/* Title, type and what it qualifies them to train are nearly always the defaults: shown only when they are not. */}
                    <details className="tw-more" open={!titleIsDefault || undefined}>
                      <summary>Title and what it qualifies · {q.title || TOT_TITLE}</summary>
                      <div className="pf-line pf-line-trn-more">
                        <Field label="Kind">
                          <Select className="tw-in" value={q.kind}
                            onChange={e => { const k = e.target.value;
                              setRow('qualifications', i, 'kind', k);
                              if (k === 'TOT' && !String(q.title || '').trim()) setRow('qualifications', i, 'title', TOT_TITLE); }}>
                            {TRAINING_KINDS.map(k => <option key={k}>{k}</option>)}
                          </Select>
                        </Field>
                        <Field label="Title">
                          <SuggestInput className="tw-in" value={q.title || ''} placeholder={TOT_TITLE}
                            suggestions={rulesOfKind(ruleKind(q)).map(r => r.name)} onChange={v => setTitle(i, v)} />
                        </Field>
                        {/* A short course qualifies nobody to train, so only a TOT picks a rule. */}
                        {q.kind !== 'Training' && (
                        <Field label="Qualifies them to train" hint={ruleHint(q)}>
                          <Select className="tw-in" value={q.rule_id || ''}
                            onChange={e => setRow('qualifications', i, 'rule_id', e.target.value)}>
                            <option value="">{String(q.title || '').trim() ? 'New rule from this title' : 'Nothing on its own'}</option>
                            {rulesOfKind(ruleKind(q)).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                          </Select>
                        </Field>
                        )}
                      </div>
                    </details>
                  </div>
                );
              }
              return (
              <div key={i} className="pf-row">
                <div className="pf-line pf-line-trn">
                  <Field label="Kind">
                    <Select className="tw-in" value={q.kind}
                      onChange={e => { const k = e.target.value;
                        setRow('qualifications', i, 'kind', k);
                        if (k === 'TOT' && !String(q.title || '').trim()) setRow('qualifications', i, 'title', TOT_TITLE); }}>
                      {TRAINING_KINDS.map(k => <option key={k}>{k}</option>)}
                    </Select>
                  </Field>
                  <Field label="Title">
                    <SuggestInput className="tw-in" value={q.title || ''} placeholder="e.g. Basic Computer Application"
                      suggestions={rulesOfKind(ruleKind(q)).map(r => r.name)} onChange={v => setTitle(i, v)} />
                  </Field>
                  <Field label="Duration">
                    <input className="tw-in" value={q.duration_text || ''} placeholder="e.g. 10 days"
                      onChange={e => setRow('qualifications', i, 'duration_text', e.target.value)} />
                  </Field>
                  <Field label="Year (BS)">
                    <input className="tw-in num" value={q.passed_year || ''} placeholder="2076" inputMode="numeric"
                      maxLength={4} aria-invalid={!!q.passed_year && !!yearProblem(q.passed_year) || undefined}
                          onChange={e => setRow('qualifications', i, 'passed_year', maskYear(e.target.value))} />
                  </Field>
                  <RemoveBtn label="this training" onClick={() => delRow('qualifications', i)} />
                </div>
                <div className="pf-line pf-line-gen2">
                  <Field label="Given by">
                    <SuggestInput className="tw-in" value={q.institution || ''}
                      suggestions={trainingNames(i)} groupLabel="Already entered" limit={60} creatable
                      onChange={v => setRow('qualifications', i, 'institution', v)} />
                  </Field>
                  <Field label="Certificate number">
                    <input className="tw-in" value={q.certificate_no || ''}
                      onChange={e => setRow('qualifications', i, 'certificate_no', e.target.value)} />
                  </Field>
                </div>
              </div>
              );
            })}
            <div className="tw-chips" style={{ marginTop: 8 }}>
              <button type="button" className="tw-chip" onClick={() => addRow('qualifications', emptyTraining('Training'))}>+ Training</button>
              {TOT_PROVIDERS.map(p => (
                <button key={p.id} type="button" className="tw-chip" onClick={() => addTot({ institution: p.name })}>+ TOT · {p.id}</button>
              ))}
              <button type="button" className="tw-chip" onClick={() => addTot({ given_by_other: true })}>+ TOT · other</button>
            </div>
          </section>

          {/* ── Experience ── */}
          <section ref={refs.experience} className="pf-section">
            <h2 className="tw-panel-title">Work experience</h2>
            <p className="tw-hint" style={{ margin: '0 0 12px' }}>
              Most recent first. Experience letters are attached from their profile once saved.
            </p>
            {form.experience.length === 0 && <div className="tw-empty">None yet.</div>}
            {form.experience.map((e, i) => (
              <div key={i} className="pf-row">
                <div className="pf-line pf-line-exp">
                  <Field label="Position">
                    <input className="tw-in" value={e.position || ''} placeholder="e.g. Main Trainer"
                      onChange={ev => setRow('experience', i, 'position', ev.target.value)} />
                  </Field>
                  <Field label="Organisation">
                    <input className="tw-in" value={e.organisation || ''}
                      onChange={ev => setRow('experience', i, 'organisation', ev.target.value)} />
                  </Field>
                  <RemoveBtn label="this position" onClick={() => delRow('experience', i)} />
                </div>
                <div className="pf-line pf-line-when">
                  <Field label="From (BS)">
                    <input className="tw-in" value={e.from_date || ''} placeholder="2073/01/01"
                      onChange={ev => setRow('experience', i, 'from_date', maskBsDate(ev.target.value))} />
                  </Field>
                  <Field label="To (BS)">
                    <input className="tw-in" value={e.is_current ? '' : (e.to_date || '')} disabled={!!e.is_current}
                      placeholder={e.is_current ? 'Present' : '2078/12/30'}
                      onChange={ev => setRow('experience', i, 'to_date', maskBsDate(ev.target.value))} />
                  </Field>
                  <label className="pf-check pf-still">
                    <input type="checkbox" checked={!!e.is_current}
                      onChange={ev => setRow('experience', i, 'is_current', ev.target.checked)} />
                    Still working here
                  </label>
                  <Field label="Employment">
                    <Select className="tw-in" value={e.employment_type || ''}
                      onChange={ev => setRow('experience', i, 'employment_type', ev.target.value)}>
                      <option value="">Not stated</option>
                      {['Full time', 'Part time', 'Contractual'].map(t => <option key={t}>{t}</option>)}
                    </Select>
                  </Field>
                </div>
                <div className="pf-line pf-line-two">
                  <Field label="Location">
                    <input className="tw-in" value={e.country || ''} placeholder="e.g. Bagmati, Kathmandu Metropolitan"
                      onChange={ev => setRow('experience', i, 'country', ev.target.value)} />
                  </Field>
                  <Field label="Project">
                    <input className="tw-in" value={e.project_name || ''}
                      onChange={ev => setRow('experience', i, 'project_name', ev.target.value)} />
                  </Field>
                </div>
                {(() => {
                  const cap = maxEvents(e);
                  const n = parseInt(e.events_count, 10);
                  return (
                    <div className="pf-line pf-line-two">
                      <Field label="Clients (short names)" hint="As the experience letter names them, e.g. CTEVT, HELVETAS">
                        <input className="tw-in" value={e.clients || ''} placeholder="CTEVT, HELVETAS"
                          onChange={ev => setRow('experience', i, 'clients', ev.target.value)} />
                      </Field>
                      <Field label="Events conducted"
                        hint={cap == null ? 'Enter the dates to see the most allowed' : `At most ${cap} for these dates (4 a year)`}>
                        <input className="tw-in num" inputMode="numeric" value={e.events_count ?? ''}
                          aria-invalid={cap != null && n > cap} placeholder={cap != null ? String(cap) : ''}
                          onChange={ev => setRow('experience', i, 'events_count', ev.target.value.replace(/\D/g, ''))} />
                      </Field>
                    </div>
                  );
                })()}
                <Field label="Reference">
                  <input className="tw-in" value={e.reference_text || ''} placeholder="Name, position and contact of someone who can vouch for this"
                    onChange={ev => setRow('experience', i, 'reference_text', ev.target.value)} />
                </Field>
              </div>
            ))}
            <div className="tw-chips" style={{ marginTop: 8 }}>
              <button type="button" className="tw-chip" onClick={() => addRow('experience', emptyExp())}>+ Position</button>
            </div>
          </section>

          {/* ── For the CV ── */}
          <section ref={refs.cv} className="pf-section">
            <details className="tw-more" style={{ borderTop: 'none', paddingTop: 0 }}>
              <summary>For the CV — profession and languages</summary>
              <div className="pf-grid pf-grid-2">
                <Field label="Profession">
                  <input className="tw-in" value={form.profession || ''} placeholder="e.g. Beautician"
                    onChange={e => set('profession', e.target.value)} />
                </Field>
              </div>
              <div className="tw-section-head" style={{ marginTop: 10 }}>
                <h3 className="tw-section-title">Languages</h3>
              </div>
              {form.languages.map((l, i) => (
                <div key={i} className="pf-line pf-line-lang">
                  <Field label="Language">
                    <input className="tw-in" value={l.language || ''} onChange={e => setRow('languages', i, 'language', e.target.value)} />
                  </Field>
                  {['speaking', 'reading', 'writing'].map(k => (
                    <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>
                      <Select className="tw-in" value={l[k] || ''} onChange={e => setRow('languages', i, k, e.target.value)}>
                        <option value="">—</option>
                        {FLUENCY.map(f => <option key={f}>{f}</option>)}
                      </Select>
                    </Field>
                  ))}
                  <RemoveBtn label="this language" onClick={() => delRow('languages', i)} />
                </div>
              ))}
              <div className="tw-chips" style={{ marginTop: 6 }}>
                {DEFAULT_LANGUAGES().filter(d => !form.languages.some(l => l.language === d.language)).map(d => (
                  <button key={d.language} type="button" className="tw-chip"
                    onClick={() => addRow('languages', d)}>+ {d.language}</button>
                ))}
                <button type="button" className="tw-chip" onClick={() => addRow('languages', emptyLang())}>+ Add language</button>
              </div>
            </details>
          </section>

          {/* ── Exceptions ── */}
          <section ref={refs.trades} className="pf-section">
            <details className="tw-more" style={{ borderTop: 'none', paddingTop: 0 }}
              open={form.occupation_overrides.length > 0 || undefined}>
              <summary>Exceptions to what they can train{form.occupation_overrides.length ? ` · ${form.occupation_overrides.length} set` : ''}</summary>
              <p className="tw-hint" style={{ marginTop: 0 }}>
                What they can train is worked out from their certificates and the qualification rules.
                Use these only for the exceptions — field experience that earns a trade the rules do not
                grant, or a trade they must not be put forward for.
              </p>
              <input className="tw-in" style={{ marginBottom: 8 }} value={occQuery} aria-label="Search occupations"
                placeholder="Search occupations…" onChange={e => setOccQuery(e.target.value)} />
              <div className="tw-picker-list" style={{ maxHeight: 280 }}>
                {shownOccupations.map(o => {
                  const ov = overrideFor(o.id);
                  return (
                    <div key={o.id} className="tw-cand" style={{ background: 'var(--bg)' }}>
                      <span className="tw-cand-main">{o.name}<span className="tw-cand-sub"> · {o.sector}</span></span>
                      <div className="tw-seg" role="group" aria-label={`Exception for ${o.name}`}>
                        {[['add', 'Always'], ['remove', 'Never']].map(([mode, label]) => (
                          <button key={mode} type="button" aria-pressed={ov?.mode === mode}
                            onClick={() => setOverride(o.id, ov?.mode === mode ? null : mode)}>{label}</button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
          </section>

          <div className="tw-foot">
            <Btn className="btn btn-ghost" onClick={onCancel}>Cancel</Btn>
            <span className="tw-foot-note" />
            {isNew && (
              <Btn className="btn btn-secondary" disabled={saving} onClick={() => save(true)}>
                Save and add another</Btn>
            )}
            <Btn className="btn btn-primary" disabled={saving} onClick={() => save(false)}>
              {saving ? 'Saving…' : isNew ? 'Save to the pool' : 'Save changes'}</Btn>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * A labelled input. A button group gets a plain container instead: a <label>
 * forwards clicks on its empty space to the first control inside it, so the
 * role toggle wrapped in one would flip back to its first choice.
 */
function Field({ label, hint, group, children }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className="pf-field">
      <span className="pf-label">{label}</span>
      {children}
      {hint && <span className="pf-hint">{hint}</span>}
    </Tag>
  );
}

function RemoveBtn({ label, onClick }) {
  return (
    <button type="button" className="tw-x pf-x" aria-label={`Remove ${label}`} onClick={onClick}>
      <span className="material-icons-round" style={{ fontSize: 17 }}>close</span>
    </button>
  );
}
