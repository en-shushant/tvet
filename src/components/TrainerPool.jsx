import { useState, useEffect, useMemo, useCallback, useRef, useDeferredValue } from 'react';
import { heldPool, fetchPool } from '../utils/poolCache.js';
import Modal, { ErrorBanner } from './ui/Modal.jsx';
import Pagination from './ui/Pagination.jsx';
import { usePagination } from '../utils/hooks.js';
import { Btn, MdTextField, MdSelect, MdOption } from '../md.jsx';
import { PageHeader, PillTabs, EmptyState } from './ui/primitives.jsx';
import { confirmDialog, toast } from './ui/Feedback.jsx';
import { SECTORS, NSTB_LEVELS } from '../constants/data.js';
import { PERSON_TYPES, BLANK_PERSON, initials, normaliseQual, topGeneral, topVocational } from './pool/common.js';
import PersonEditor from './pool/PersonEditor.jsx';
import QuickAdd from './pool/QuickAdd.jsx';
import PersonProfile from './pool/PersonProfile.jsx';
import CanTrain from './pool/CanTrain.jsx';
import { experienceYears } from '../utils/hrFit.js';
import { BLANK_FILTERS, applyFilters, activeFilterCount, poolKpis, SORTS, isPending, enteredByOptions, sameReviewGroup, verificationStats } from './pool/filters.js';
import { GENERAL_LEVELS, VOCATIONAL_LEVELS, teachableLevels, teachableByRole, labelOfGeneral, labelOfVocational } from '../constants/education.js';
import { useOccupations } from '../utils/useMasterData.js';
import { api } from '../utils/api.js';
import { getSession } from '../utils/auth.js';
import { go, currentPath, onRoute, NAVIGATE } from '../utils/route.js';
import Select from './ui/Select.jsx';

/**
 * The human resource pool — trainers and support staff the organisation can
 * put forward against a tender.
 *
 * One pool for the whole system rather than a roster per institute: the same
 * trainer is proposed by whichever firm is bidding, and a copy per firm would
 * let their certificates drift apart.
 *
 * Unlike the older screens this one reads the API's snake_case straight through
 * rather than going via an adapter in utils/api.js. Those adapters exist to
 * reconcile field names that diverged over time; nothing here has diverged yet,
 * and six new entities' worth of translation would be a layer earning nothing.
 */

// The kind a qualification rule is filed under. A rule is a label on a group of
// certificates, so it keeps the old four names even though a person's record
// now files NSTB certificates as vocational education.
// 'Skill Test' is the stored name for vocational (NSTB) certificates.
const QUAL_KINDS = [
  { value: 'Academic', label: 'Academic' },
  { value: 'Skill Test', label: 'Vocational (NSTB)' },
  { value: 'Training', label: 'Training' },
  { value: 'TOT', label: 'TOT' },
];
const isVocationalKind = (k) => k === 'Skill Test';
// The ladder a rule's own level is picked from; training and TOT have none.
const levelOptions = (kind) => kind === 'Academic' ? GENERAL_LEVELS
  : kind === 'Skill Test' ? VOCATIONAL_LEVELS : [];
const LEVEL_ORDER = ['Level 1', 'Level 2', 'Level 3', 'Professional', 'Technician'];
const sortLevels = (ls) => [...ls].sort((a, b) => LEVEL_ORDER.indexOf(a) - LEVEL_ORDER.indexOf(b));
const describeLevels = (ls) => sortLevels(ls).map(l => l === 'Professional' ? 'Level 4' : l).join(', ') || 'no levels';
const GRANT_SCOPES = [
  { id: 'sector', label: 'A whole sector',
    hint: 'A Diploma in Civil Engineering covers plumber, mason, shuttering carpenter and building painter alike.' },
  { id: 'occupations', label: 'These occupations',
    hint: 'Name the trades explicitly, for a qualification where a whole sector is too wide.' },
  { id: 'certificate_occupation', label: 'Whatever the certificate says',
    hint: 'A Plumber Level 2 certificate qualifies for Plumber Level 2 and Level 1; a Level 3 for Levels 1–3; a Level 1 only for Level 1. One rule covers every trade.' },
];

/* ── Occupation multi-select ────────────────────────────────────────────── */

function OccupationPicker({ occupations, selected, onToggle, height = 240 }) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return occupations;
    return occupations.filter(o =>
      o.name.toLowerCase().includes(needle) || (o.sector || '').toLowerCase().includes(needle));
  }, [occupations, q]);
  return (
    <div>
      <div className="search-wrap" style={{ marginBottom: 8 }}>
        <span className="search-icon material-icons-round" style={{ fontSize: 16 }}>search</span>
        <input aria-label="Search occupations or sector…" value={q} onChange={e => setQ(e.target.value)} placeholder="Search occupations or sector…" />
      </div>
      <div className="multi-select-list" style={{ maxHeight: height, overflowY: 'auto' }}>
        {shown.length === 0 && (
          <div style={{ fontSize:13, color: 'var(--text3)', padding: '8px 2px' }}>No occupations match.</div>
        )}
        {shown.map(o => (
          <label key={o.id} className="multi-select-item">
            <input type="checkbox" checked={selected.includes(o.id)} onChange={() => onToggle(o.id)} />
            <span>{o.name}
              <span style={{ color: 'var(--text3)', fontSize:12 }}> · {o.sector}{o.level ? ` · ${o.level}` : ''}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

/* ── Qualification rules ────────────────────────────────────────────────── */

/** A training (TOT or other) is not a trade: it grants nothing to teach, a tender may simply require it. */
const isTrainingKind = (kind) => kind === 'TOT' || kind === 'Training';

function RuleForm({ rule, occupations, onSave, onClose }) {
  const [form, setForm] = useState(() => ({
    name: '', kind: 'Academic', grant_scope: 'occupations', sector: '', max_level: '', notes: '', qual_level: '',
    ...(rule || {}),
    // Flattened from the rule's joined occupation rows, which come back as
    // objects; the form and the API both want plain ids.
    occupation_ids: rule ? (rule.occupations || []).map(o => o.id) : [],
    occupation_levels: Object.fromEntries((rule?.occupations || []).map(o => [o.id, o.levels || []])),
    occupation_main_levels: Object.fromEntries((rule?.occupations || []).map(o => [o.id, o.main_levels || []])),
  }));
  const [err, setErr] = useState('');
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const scope = GRANT_SCOPES.find(s => s.id === form.grant_scope);
  // Choosing the level fills every ticked trade's levels, and the sector cap.
  const setQualLevel = (lv) => setForm(f => {
    const auto = teachableLevels(f.kind, lv);
    if (!auto.length) return { ...f, qual_level: lv };
    const { main } = teachableByRole(f.kind, lv);
    return { ...f, qual_level: lv, max_level: auto[auto.length - 1],
      occupation_levels: Object.fromEntries(f.occupation_ids.map(id => [id, auto])),
      occupation_main_levels: Object.fromEntries(f.occupation_ids.map(id => [id, main])) };
  });

  const save = async () => {
    if (!form.name.trim()) return setErr('Give the qualification a name.');
    if (!isTrainingKind(form.kind) && form.grant_scope === 'sector' && !form.sector) return setErr('Choose the sector this qualification covers.');
    if (!isTrainingKind(form.kind) && form.grant_scope === 'occupations' && !form.occupation_ids.length) {
      return setErr('Choose at least one occupation, or switch to a whole sector.');
    }
    try { await onSave(form); } catch (e) { setErr(e.message || 'Could not save'); }
  };

  return (
    <Modal title={rule ? 'Edit qualification rule' : 'Add qualification rule'} onClose={onClose} size="lg"
      footer={<>
        <Btn className="btn btn-secondary" onClick={onClose}>Cancel</Btn>
        <Btn className="btn btn-primary" onClick={save}>Save rule</Btn>
      </>}>
      <ErrorBanner msg={err} onDismiss={() => setErr('')} />
      <div className="form-row form-row-2">
        <div className="form-group">
          <MdTextField label="Qualification name *" value={form.name}
            onChange={e => set('name', e.target.value)} placeholder={isVocationalKind(form.kind) ? 'e.g. NSTB Skill Test' : 'e.g. Diploma in Civil Engineering'} />
        </div>
        <div className="form-group">
          <MdSelect label="Kind" value={form.kind} onChange={e => { set('kind', e.target.value);
            // Academic qualifications are named, not levelled.
            if (!isVocationalKind(e.target.value)) set('max_level', '');
            set('qual_level', ''); }}>
            {QUAL_KINDS.map(k => <MdOption key={k.value} value={k.value}>{k.label}</MdOption>)}
          </MdSelect>
        </div>
      </div>

      {levelOptions(form.kind).length > 0 && (
        <div className="form-group">
          <MdSelect label={isVocationalKind(form.kind) ? 'Skill test level' : 'Academic level'}
            value={form.qual_level || ''} onChange={e => setQualLevel(e.target.value)}>
            <MdOption value="">— Choose —</MdOption>
            {levelOptions(form.kind).map(l => <MdOption key={l.value} value={l.value}>{l.label}</MdOption>)}
          </MdSelect>
          {form.qual_level && (
            <div style={{ fontSize:12, color: 'var(--text3)', marginTop: 6 }}>
              Qualifies them to train {describeLevels(teachableLevels(form.kind, form.qual_level))} — filled in below, change any.
            </div>
          )}
        </div>
      )}

      {isTrainingKind(form.kind) ? (
        <div className="form-group" style={{ fontSize: 13, color: 'var(--text2)', background: 'var(--bg2)', borderRadius: 'var(--radius)', padding: '10px 12px' }}>
          <strong>A training, not a trade.</strong> Holding it does not qualify anyone to teach a trade; it is recorded on the person
          (for example, TOT) so it can be checked or required where a project asks for it.
        </div>
      ) : (<>
      <div className="form-group">
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text3)', marginBottom: 8 }}>
          HOLDING THIS QUALIFICATION QUALIFIES SOMEONE TO TRAIN
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {GRANT_SCOPES.map(s => (
            <button key={s.id} type="button" onClick={() => set('grant_scope', s.id)}
              style={{
                background: form.grant_scope === s.id ? 'var(--ink)' : 'transparent',
                color: form.grant_scope === s.id ? 'var(--on-ink)' : 'var(--text2)',
                border: form.grant_scope === s.id ? 'none' : '1px solid var(--border)',
                borderRadius: 'var(--radius-pill, 999px)', padding: '6px 14px', fontSize:13,
                fontWeight: form.grant_scope === s.id ? 700 : 500, cursor: 'pointer', fontFamily: 'var(--font)',
              }}>{s.label}</button>
          ))}
        </div>
        <div style={{ fontSize:12, color: 'var(--text3)', marginTop: 8 }}>{scope?.hint}</div>
      </div>

      {form.grant_scope === 'sector' && (
        <div className="form-row form-row-2">
          <div className="form-group">
            <MdSelect label="Sector *" value={form.sector} onChange={e => set('sector', e.target.value)}>
              <MdOption value="">— Choose —</MdOption>
              {SECTORS.map(s => <MdOption key={s} value={s}>{s}</MdOption>)}
            </MdSelect>
          </div>
          {isVocationalKind(form.kind) && (
            <div className="form-group">
              <MdSelect label="Up to level" value={form.max_level}
                onChange={e => set('max_level', e.target.value)}>
                <MdOption value="">Every level in the sector</MdOption>
                {NSTB_LEVELS.map(l => <MdOption key={l} value={l}>{l} and below</MdOption>)}
              </MdSelect>
            </div>
          )}
        </div>
      )}

      {form.grant_scope === 'occupations' && (
        <div className="form-group">
          <label>Occupations ({form.occupation_ids.length} selected)</label>
          <OccupationPicker occupations={occupations} selected={form.occupation_ids}
            onToggle={id => {
              const on = form.occupation_ids.includes(id);
              set('occupation_ids', on ? form.occupation_ids.filter(x => x !== id) : [...form.occupation_ids, id]);
              // A ticked trade starts at its own level; the others are marked below.
              if (!on) {
                const own = occupations.find(o => o.id === id)?.level;
                const { main, co } = teachableByRole(form.kind, form.qual_level);
                set('occupation_levels', { ...form.occupation_levels, [id]: co.length ? co : own ? [own] : [] });
                set('occupation_main_levels', { ...form.occupation_main_levels, [id]: main.length ? main : own ? [own] : [] });
              }
            }} />
          {form.occupation_ids.length > 0 && (
            <div className="rule-levels">
              <div style={{ fontSize:12, color: 'var(--text3)', margin: '10px 0 6px' }}>
                Levels this qualifies them to train, as main trainer and as co-trainer
              </div>
              {form.occupation_ids.map(id => {
                const o = occupations.find(x => x.id === id);
                if (!o) return null;
                const roles = [
                  ['occupation_main_levels', 'Main trainer', 'Leads the class'],
                  ['occupation_levels', 'Co-trainer', 'Assists; also counts as able to train'],
                ];
                return (
                  <div key={id} className="rule-level-block">
                    <div className="rule-level-name">{o.name}</div>
                    {roles.map(([key, label, hint]) => {
                      const held = form[key]?.[id] || [];
                      return (
                        <div key={key} className="rule-level-row">
                          <span className="rule-level-role" title={hint}>{label}</span>
                          <div className="seg" role="group" aria-label={`${o.name} — ${label} levels`}>
                            {NSTB_LEVELS.map(l => (
                              <button key={l} type="button" aria-pressed={held.includes(l)}
                                onClick={() => set(key, { ...form[key],
                                  [id]: held.includes(l) ? held.filter(x => x !== l) : [...held, l] })}>
                                {l === 'Professional' ? 'Level 4' : l}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      </>)}
      <div className="form-group">
        <MdTextField label="Notes" value={form.notes || ''} onChange={e => set('notes', e.target.value)} />
      </div>
    </Modal>
  );
}

function RulesTab({ rules, occupations, isAdmin, isSuperAdmin, onReload, token, setErr }) {
  const [modal, setModal] = useState(null);
  const [kindF, setKindF] = useState('all');
  const [levelF, setLevelF] = useState('');

  const save = async (form) => {
    const body = {
      name: form.name, kind: form.kind, grant_scope: form.grant_scope,
      sector: form.grant_scope === 'sector' ? form.sector : null,
      max_level: form.grant_scope === 'sector' ? form.max_level : null,
      notes: form.notes, qual_level: levelOptions(form.kind).length ? form.qual_level : null,
      occupation_ids: form.grant_scope === 'occupations' ? form.occupation_ids : [],
      occupation_levels: form.grant_scope === 'occupations' ? form.occupation_levels : {},
      occupation_main_levels: form.grant_scope === 'occupations' ? form.occupation_main_levels : {},
    };
    const saved = modal?.data?.id ? await api('PUT', `/hr/rules/${modal.data.id}`, body, token)
      : await api('POST', '/hr/rules', body, token);
    setModal(null);
    await onReload();
    toast(saved?.linked
      ? `Rule saved. Everyone holding this qualification is updated, including ${saved.linked} record${saved.linked === 1 ? '' : 's'} not linked to it before.`
      : 'Rule saved. Everyone holding this qualification is updated.');
  };

  const [rebuilding, setRebuilding] = useState(false);
  const rebuild = async () => {
    setRebuilding(true);
    try {
      const { linked } = await api('POST', '/hr/rules/rebuild', {}, token);
      await onReload();
      toast(linked ? `Rebuilt. ${linked} record${linked === 1 ? ' was' : 's were'} newly linked to a rule.` : 'Rebuilt. Everything was already up to date.');
    } catch (e) { setErr(e.message || 'Could not rebuild.'); }
    finally { setRebuilding(false); }
  };

  const remove = async (rule) => {
    const ok = await confirmDialog({
      title: `Deactivate “${rule.name}”?`,
      message: 'People who hold it keep the qualification on their record, but it stops granting '
        + 'them occupations. It is deactivated rather than deleted, so this can be undone.',
      confirmLabel: 'Deactivate', danger: true,
    });
    if (!ok) return;
    try { await api('DELETE', `/hr/rules/${rule.id}`, null, token); await onReload(); }
    catch (e) { setErr(e.message); }
  };

  // Plain text, for contexts (titles, CSV-ish uses) that cannot hold markup.
  const describe = (r) => {
    if (r.grant_scope === 'sector') {
      return `Every occupation in ${r.sector}${r.max_level ? ` up to ${r.max_level}` : ''}`;
    }
    if (r.grant_scope === 'certificate_occupation') return 'The occupation named on the certificate';
    const names = (r.occupations || []).map(o => {
      const parts = [o.main_levels?.length && `main trainer: ${describeLevels(o.main_levels)}`,
                     o.levels?.length && `co-trainer: ${describeLevels(o.levels)}`].filter(Boolean);
      return parts.length ? `${o.name} (${parts.join(' · ')})` : o.name;
    });
    return names.length ? names.join('; ') : 'No occupations chosen yet';
  };

  // The table cell: one line per trade, main/co levels as their own badges
  // rather than packed into one run of text — a trade with several levels on
  // both roles was unreadable ("Plumber (co Level 2, Level 3, Level 4, Level 1)").
  const renderQualifies = (r) => {
    if (isTrainingKind(r.kind)) return <span style={{ color: 'var(--text3)' }}>A training, not a trade — grants no trades</span>;
    if (r.grant_scope === 'sector') return describe(r);
    if (r.grant_scope === 'certificate_occupation') return describe(r);
    if (!(r.occupations || []).length) return 'No occupations chosen yet';
    return (
      <div className="rule-trade-list">
        {r.occupations.map(o => (
          <div key={o.id} className="rule-trade-line">
            <span className="rule-trade-name">{o.name}</span>
            {o.main_levels?.length > 0 && (
              <span className="rule-trade-badge is-main">Main: {describeLevels(o.main_levels)}</span>
            )}
            {o.levels?.length > 0 && (
              <span className="rule-trade-badge is-co">Co: {describeLevels(o.levels)}</span>
            )}
            {!o.main_levels?.length && !o.levels?.length && (
              <span className="rule-trade-badge">Whole trade</span>
            )}
          </div>
        ))}
      </div>
    );
  };

  const needsTrades = (r) => !isTrainingKind(r.kind) && r.grant_scope === 'occupations' && !(r.occupations || []).length;
  const needCount = rules.filter(needsTrades).length;
  const shown = rules.filter(r => (kindF === 'all' || (kindF === 'needs' ? needsTrades(r) : r.kind === kindF))
    && (!levelF || r.qual_level === levelF));
  const levelsHere = levelOptions(kindF).filter(l => rules.some(r => r.qual_level === l.value && r.kind === kindF));

  return (
    <>
      {rules.length > 0 && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <div className="seg" role="group" aria-label="Kind">
            {[{ value: 'all', label: 'All' }, ...QUAL_KINDS,
              ...(needCount ? [{ value: 'needs', label: `Needs trades · ${needCount}` }] : [])].map(k => (
              <button key={k.value} type="button" aria-pressed={kindF === k.value}
                onClick={() => { setKindF(k.value); setLevelF(''); }}>{k.label}</button>
            ))}
          </div>
          {levelsHere.length > 0 && (
            <div className="seg" role="group" aria-label="Level">
              <button type="button" aria-pressed={!levelF} onClick={() => setLevelF('')}>Any level</button>
              {levelsHere.map(l => (
                <button key={l.value} type="button" aria-pressed={levelF === l.value}
                  onClick={() => setLevelF(l.value)}>{l.label}</button>
              ))}
            </div>
          )}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
        <div style={{ flex: 1, fontSize:13, color: 'var(--text3)' }}>
          What each qualification qualifies someone to train. Written once here, then applied to
          everyone who holds it — correcting a rule corrects every person at once.
        </div>
        {isAdmin && <Btn className="btn btn-secondary btn-sm" disabled={rebuilding} onClick={rebuild}
          title="Link every record to its rule again and reload who may train what"><span className="material-icons-round">refresh</span>{rebuilding ? 'Rebuilding…' : 'Refresh'}</Btn>}
        {isAdmin && <Btn className="btn btn-primary btn-sm" onClick={() => setModal({ type: 'add' })}><span className="material-icons-round">add</span>Add rule</Btn>}
      </div>

      {rules.length === 0 ? (
        <EmptyState icon="rule" title="No qualification rules yet"
          body="Add one for each qualification your trainers hold — a diploma that covers a whole sector, or a skill certificate that covers only the trade named on it." />
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="rules-table">
            <thead><tr><th scope="col">Qualification</th><th scope="col">Kind</th><th scope="col">Level</th><th scope="col">Qualifies to train</th><th scope="col"></th></tr></thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={5} style={{ fontSize:13, color: 'var(--text3)' }}>No rules match these filters.</td></tr>
              )}
              {shown.map(r => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 500, fontSize: 13 }}>
                    {r.name}
                    <div style={{ fontSize: 12, color: 'var(--text3)', fontWeight: 400, marginTop: 2 }}>
                      {r.holders ? `Held by ${r.holders} ${r.holders === 1 ? 'person' : 'people'}` : 'Nobody holds it yet'}
                      {r.auto_created && ' · added from a person’s record'}
                    </div>
                  </td>
                  <td><span className="badge badge-gray" style={{ fontSize:12 }}>{r.kind}</span></td>
                  <td style={{ fontSize: 12 }}>{r.qual_level
                    ? (isVocationalKind(r.kind) ? labelOfVocational(r.qual_level) : labelOfGeneral(r.qual_level)) : '—'}</td>
                  <td style={{ fontSize: 12, color: 'var(--text2)' }}>
                    {needsTrades(r)
                      ? <span className="badge badge-amber" title="Holding this qualifies nobody for anything until its trades are chosen">
                          Needs trades — edit to choose</span>
                      : renderQualifies(r)}
                  </td>
                  <td style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                    {isAdmin && (
                      <Btn className="btn btn-ghost btn-sm" onClick={() => setModal({ type: 'edit', data: r })}>
                        <span className="material-icons-round" style={{ fontSize: 14 }}>edit</span></Btn>
                    )}
                    {isSuperAdmin && (
                      <Btn className="btn btn-danger btn-sm" onClick={() => remove(r)}>
                        <span className="material-icons-round" style={{ fontSize: 14 }}>delete</span></Btn>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal && <RuleForm rule={modal.data} occupations={occupations}
        onSave={save} onClose={() => setModal(null)} />}
    </>
  );
}


/* ── Screen ─────────────────────────────────────────────────────────────── */

/** One number about the pool. Clickable when there is a list of people behind it. */
function Kpi({ label, value, note, tone, title, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} className={`kp-tile${tone ? ` is-${tone}` : ''}${onClick ? ' is-link' : ''}`}
      onClick={onClick} title={title}>
      <span className="kp-label">{label}</span>
      <span className="kp-value">{value}</span>
      {note && <span className="kp-note">{note}</span>}
    </Tag>
  );
}

/**
 * The pool: a roster, one person's profile, or the editor — each as a page.
 *
 * Pages rather than modals for the same reason as tenders: a record is read
 * and typed at length, and a dialog over the roster made both feel like a
 * detour you were meant to leave quickly.
 */
function TrainerPool({ isAdmin, isSuperAdmin, initialView, onViewHandled }) {
  const token = getSession()?.token;
  const occupations = useOccupations();

  const [tab, setTab] = useState('people');
  const [people, setPeople] = useState([]);
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  // Every filter in one object, so "clear all" and the KPI shortcuts are one assignment.
  // #hr/review (the palette's "Verify trainers") opens straight on the people waiting for review.
  const reviewView = { ...BLANK_FILTERS, availability: 'all', pending: true };
  const [filters, setFilters] = useState(initialView === 'review' ? reviewView : BLANK_FILTERS);
  useEffect(() => {
    if (initialView === 'review') { setFilters(reviewView); setTab('people'); }
    // (/hr/rules is the rules tab and stays in the address; the route effect below opens it.)
    if (initialView === 'review') onViewHandled?.();
  }, [initialView]);
  const setF = (patch) => setFilters(f => ({ ...f, ...patch }));
  const [sort, setSort] = useState('name');
  const [showMatch, setShowMatch] = useState(false);
  const [showMore, setShowMore] = useState(false);

  // What is on screen: the roster, a profile, or the editor.
  const [profile, setProfile] = useState(null);
  const [editing, setEditing] = useState(null);

  /*
   * A person, and the form to add or change one, have addresses of their own, so the browser's Back button
   * goes from the form to where you came from instead of out of the pool, and a person can be bookmarked:
   *
   *   /hr                  the roster
   *   /hr/new              add a trainer        /hr/new/support    add support staff
   *   /hr/123              a person             /hr/123/edit       change them
   *
   * The address is the one source of truth for which of these is on screen; the buttons only move the address
   * and the effect below shows what it names. A form with changes in it asks before it is left.
   */
  const profileRef = useRef(null); profileRef.current = profile;
  const editingRef = useRef(null); editingRef.current = editing;
  const dirtyRef = useRef(false);        // the open form has changes that are not saved
  const editorUrl = useRef('/hr');       // where the open form lives, to put the address back if leaving it is declined
  const hrPush = (path) => {
    const url = '/' + path;
    if (url === window.location.pathname) return;
    window.history.pushState({ tvetHr: true }, '', url);
    window.dispatchEvent(new Event(NAVIGATE));
  };
  const hrReplace = (path, flagged = true) => {
    window.history.replaceState(flagged ? { tvetHr: true } : null, '', '/' + path);
    window.dispatchEvent(new Event(NAVIGATE));
  };
  /** Back to where this screen was opened from; when it was opened directly (a bookmark), to `fallback`. */
  const hrBack = (fallback = 'hr') => {
    if (window.history.state?.tvetHr) window.history.back();
    else hrReplace(fallback, fallback !== 'hr');
  };
  const parseRoute = () => {
    const parts = currentPath().split('/');
    if (parts[0] !== 'hr') return { kind: 'other' };
    if (parts[1] === 'quick') return { kind: 'new', type: 'Trainer', quick: true };
    if (parts[1] === 'new') return { kind: 'new', type: parts[2] === 'support' ? 'Support Staff' : 'Trainer' };
    if (/^\d+$/.test(parts[1] || '')) return { kind: parts[2] === 'edit' ? 'edit' : 'profile', id: Number(parts[1]) };
    return { kind: 'list', tab: parts[1] === 'rules' ? 'rules' : 'people' };
  };
  useEffect(() => {
    let seq = 0;
    const sync = async () => {
      const mine = ++seq;
      const r = parseRoute();
      if (r.kind === 'other') return;                  // another screen: the app is about to replace this one
      const cur = editingRef.current;
      const stays = !!cur && ((r.kind === 'new' && !cur.id) || (r.kind === 'edit' && cur.id === r.id));
      if (cur && !stays && dirtyRef.current) {
        const leave = await confirmDialog({
          title: 'Discard your changes?', message: 'This form has changes that are not saved. Leaving it now loses them.',
          confirmLabel: 'Discard changes', danger: true });
        if (!leave) { window.history.pushState({ tvetHr: true }, '', editorUrl.current); return; }
        dirtyRef.current = false;
      }
      if (r.kind === 'list') {
        const returning = !!profileRef.current || !!editingRef.current;
        setEditing(null); setProfile(null); setTab(r.tab);
        if (returning && listScroll.current) setTimeout(() => window.scrollTo?.({ top: listScroll.current }), 60);
        return;
      }
      if (r.kind === 'new') {
        setProfile(null);
        // Quick add and the full form are different screens, so moving between them opens the other.
        if (!stays || !!cur.quick !== !!r.quick) { editorUrl.current = window.location.pathname; setEditing({ ...BLANK_PERSON, person_type: r.type, quick: !!r.quick }); }
        return;
      }
      let full = profileRef.current?.id === r.id ? profileRef.current : null;
      if (!full) {
        try { full = await api('GET', `/hr/people/${r.id}`, null, token); }
        catch (e) {
          if (mine !== seq) return;
          setErr(e.message || 'Could not open that record.');
          hrReplace('hr', false);
          return;
        }
      }
      if (mine !== seq) return;                        // a newer address arrived while this one was loading
      setProfile(full);
      if (r.kind === 'edit') {
        if (!stays) editorUrl.current = window.location.pathname;
        setEditing(prev => (prev?.id === r.id ? prev : full));
      } else setEditing(null);
      window.scrollTo?.({ top: 0 });
    };
    sync();                                            // a bookmark or a reload opens what the address names
    return onRoute(sync);
  }, [token]);
  // Closing the tab or reloading with a form half filled in.
  useEffect(() => {
    const warn = (e) => { if (editingRef.current && dirtyRef.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  /** Leave the form (its Cancel and back arrow): asks first when it has changes. */
  const leaveEditor = async () => {
    if (dirtyRef.current) {
      const leave = await confirmDialog({
        title: 'Discard your changes?', message: 'This form has changes that are not saved. Leaving it now loses them.',
        confirmLabel: 'Discard changes', danger: true });
      if (!leave) return;
      dirtyRef.current = false;
    }
    hrBack(editingRef.current?.id ? `hr/${editingRef.current.id}` : 'hr');
  };

  /*
   * The whole pool, once — including anyone marked unavailable, since the KPIs
   * describe the pool as a whole. Filtering happens on this copy, so every
   * filter answers instantly; the trades each person can train still come
   * derived from the server, so nothing about eligibility is worked out here.
   */
  const load = useCallback(async (opts) => {
    // Opened before in this tab: show that copy straight away and refresh it behind the scenes.
    const held = heldPool(token);
    if (held) { setPeople(held.people); setRules(held.rules); setLoading(false); }
    else setLoading(true);
    // Just fetched by the sign-in prefetch: nothing newer to ask for.
    if (opts?.soft && held && Date.now() - held.at < 15000) return;
    try {
      const fresh = await fetchPool(token);
      setPeople(fresh.people); setRules(fresh.rules); setErr('');
    } catch (e) { if (!held) setErr(e.message || 'Could not load the pool'); }
    finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load({ soft: true }); }, [load]);

  /** Fetch a record again into the open profile (after a check or an edit), without moving the address. */
  const loadPerson = async (id) => {
    try { setProfile(await api('GET', `/hr/people/${id}`, null, token)); window.scrollTo?.({ top: 0 }); }
    catch (e) { setErr(e.message); }
  };
  /** Open someone from the roster: a step forward in the browser's history. */
  // Where the list was scrolled to when a person was opened, so coming back lands there, not at the top.
  const listScroll = useRef(0);
  const openPerson = (id) => { listScroll.current = window.scrollY; hrPush(`hr/${id}`); };

  const savePerson = async (form, { andAnother = false } = {}) => {
    const body = {
      ...form,
      qualifications: (form.qualifications || []).map(q => normaliseQual(q, occupations)),
      experience: form.experience || [],
      occupation_overrides: form.occupation_overrides || [],
    };
    const send = (b) => (form.id
      ? api('PUT', `/hr/people/${form.id}`, b, token)
      : api('POST', '/hr/people', b, token));
    let saved;
    try { saved = await send(body); }
    catch (e) {
      // An exact duplicate is refused outright; a lookalike asks first.
      let info = {};
      try { info = JSON.parse(e.rawBody || '{}'); } catch { /* not ours */ }
      if (e.status !== 409 || !info.likely) throw e;
      const different = await confirmDialog({
        title: 'Possible duplicate', message: info.error, confirmLabel: 'They are different people — save' });
      if (!different) throw new Error('Not saved. Open the existing record from the pool to update it.');
      saved = await send({ ...body, not_duplicate: true });
    }
    // An editor's save needs an admin/superadmin to confirm it before it
    // counts as verified — said plainly here rather than left to be noticed
    // later as a "Pending review" tag.
    const needsReview = saved?.is_verified === false;
    toast(form.id
      ? (needsReview ? 'Saved — waiting on an admin or superadmin to verify it.' : 'Saved.')
      : (needsReview
        ? `${form.full_name} added to the pool — waiting on an admin or superadmin to verify it.`
        : `${form.full_name} added to the pool.`));
    await load();
    // "Save and add another" stays in the editor with a blank form; otherwise
    // the record just saved is shown, which is how the entry gets checked.
    if (andAnother) { dirtyRef.current = false; return; }
    dirtyRef.current = false;
    const id = form.id || saved?.id;
    await loadPerson(id);
    // A changed record goes back to its profile (the step before the form); a new one takes the form's place.
    if (form.id) hrBack(`hr/${id}`); else hrReplace(`hr/${id}`);
  };

  const deletePerson = async (p) => {
    const ok = await confirmDialog({
      title: `Delete ${p.full_name}?`,
      message: 'Their qualifications, experience and attached documents go with them. This cannot be undone. '
        + 'To stop proposing someone who has left, untick “Available to propose” instead.',
      confirmLabel: 'Delete', danger: true,
    });
    if (!ok) return;
    try {
      await api('DELETE', `/hr/people/${p.id}`, null, token);
      await load();
      hrReplace('hr', false);
    } catch (e) { setErr(e.message); }
  };

  const kpi = useMemo(() => poolKpis(people), [people]);
  // Typing stays instant; the list of 1,000+ people catches up a beat later instead of blocking each key.
  const deferredFilters = useDeferredValue(filters);
  const shown = useMemo(() => applyFilters(people, deferredFilters).sort(SORTS[sort].fn), [people, deferredFilters, sort]);
  const pagination = usePagination(shown, 20);
  /** The next record waiting for review, in the order the list is showing, wrapping round. */
  // Only records of the same trade and level, so a reviewer checks like against like.
  const pendingLike = (id) => {
    const cur = people.find(p => p.id === id);
    return cur ? people.filter(p => p.id !== id && isPending(p) && sameReviewGroup(cur, p)) : [];
  };
  const nextPendingAfter = (id) => {
    const like = new Set(pendingLike(id).map(p => p.id));
    const at = shown.findIndex(p => p.id === id);
    const order = at < 0 ? shown : [...shown.slice(at + 1), ...shown.slice(0, at)];
    return order.find(p => like.has(p.id)) || people.find(p => like.has(p.id)) || null;
  };
  const wanted = filters.trades;
  const wantedNames = occupations.filter(o => wanted.includes(o.id)).map(o => o.name);
  const narrowed = activeFilterCount(filters);
  // Only trades somebody in the pool can teach are worth offering as a filter.
  const coveredTrades = useMemo(() => {
    const m = new Map();
    for (const p of people) for (const o of p.eligible_occupations || []) m.set(o.id, o.name);
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [people]);
  /** A KPI tile doubles as a shortcut to the people behind its number. */
  const only = (patch) => { setFilters({ ...BLANK_FILTERS, ...patch }); setShowMore(true); };

  if (editing?.quick) {
    return (
      <QuickAdd occupations={occupations} onSave={savePerson} onCancel={leaveEditor}
        onDirtyChange={(d) => { dirtyRef.current = d; }}
        onFullForm={() => { dirtyRef.current = false; hrReplace('hr/new'); }} />
    );
  }

  if (editing) {
    return (
      <PersonEditor key={editing.id || `new-${editing.person_type}`} person={editing.id ? editing : null} newType={editing.person_type} rules={rules}
        occupations={occupations} onSave={savePerson}
        onDirtyChange={(d) => { dirtyRef.current = d; }}
        onCancel={leaveEditor} />
    );
  }
  if (profile) {
    return (
      <PersonProfile person={profile} token={token} canDelete={isSuperAdmin} canVerify={isAdmin}
        onBack={() => hrBack('hr')} onEdit={(p) => hrPush(`hr/${p.id}/edit`)} onDelete={deletePerson}
        onReload={() => loadPerson(profile.id)}
        onVerified={async () => { await load(); hrBack('hr'); }}
        pendingLeft={pendingLike(profile.id).length}
        onVerifiedNext={async () => {
          const next = nextPendingAfter(profile.id);
          await load();
          // One step through the queue, not a history entry per person: Back still returns to the roster.
          if (next) hrReplace(`hr/${next.id}`);
          else { toast('No one else of this trade and level is waiting for review.'); hrBack('hr'); }
        }} />
    );
  }

  return (
    <div className="fade-in">
      {err && <ErrorBanner msg={err} onDismiss={() => setErr('')} />}
      <PageHeader title="Human Resources"
        sub="Trainers and support staff you can put forward against a tender"
        actions={tab === 'people'
          ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {/* One button for each kind, so the role is already chosen when the form opens. */}
              <Btn className="btn btn-secondary btn-sm" onClick={() => hrPush('hr/quick')}>
                <span className="material-icons-round">bolt</span>Quick add</Btn>
              <Btn className="btn btn-primary btn-sm" onClick={() => hrPush('hr/new')}>
                <span className="material-icons-round">add</span>Add trainer</Btn>
              <Btn className="btn btn-secondary btn-sm" onClick={() => hrPush('hr/new/support')}>
                <span className="material-icons-round">add</span>Add support staff</Btn>
            </div>)
          : null} />

      <PillTabs
        tabs={[
          { id: 'people', label: 'People', badge: people.length || undefined },
          { id: 'rules', label: 'Qualification rules', badge: rules.length || undefined },
        ]}
        value={tab} onChange={(t) => hrPush(t === 'rules' ? 'hr/rules' : 'hr')} ariaLabel="Human Resources sections" />

      {tab === 'rules' && loading && rules.length === 0 && <div className="tw-empty">Loading…</div>}
      {tab === 'rules' && !(loading && rules.length === 0) && (
        <RulesTab rules={rules} occupations={occupations} isAdmin={isAdmin} isSuperAdmin={isSuperAdmin}
          onReload={load} token={token} setErr={setErr} />
      )}

      {tab === 'people' && (<>
        {!loading && people.length > 0 && (
          <div className="kp-grid" aria-label="The pool at a glance">
            <Kpi label="Available to propose" value={kpi.available}
              note={`${kpi.trainers} trainer${kpi.trainers === 1 ? '' : 's'} · ${kpi.support} support${kpi.unavailable ? ` · ${kpi.unavailable} left` : ''}`}
              onClick={() => only({})} />
            <Kpi label="Trades covered" value={kpi.tradesCovered}
              note={kpi.thinTrades.length
                ? `${kpi.thinTrades.length} ${kpi.thinTrades.length === 1 ? 'rests' : 'rest'} on one person`
                : kpi.tradesCovered ? 'every trade has cover' : 'none yet'}
              tone={kpi.thinTrades.length ? 'warn' : undefined}
              title={kpi.thinTrades.length ? `Only one person can train: ${kpi.thinTrades.map(t => t.name).join(', ')}` : undefined}
              onClick={kpi.thinTrades.length ? () => only({ trades: kpi.thinTrades.map(t => t.id) }) : undefined} />
            <Kpi label="TOT certified" value={`${kpi.totPct}%`} note={`${kpi.tot} of ${kpi.trainers} trainers`}
              onClick={() => only({ tot: true, role: 'Trainer' })} />
            <Kpi label="NSTB certified" value={`${kpi.nstbPct}%`} note={`${kpi.nstb} of ${kpi.available} people`}
              onClick={() => only({ minNstb: 'Level 1' })} />
            <Kpi label="Ready to submit" value={`${kpi.readyPct}%`}
              note={kpi.missingCv || kpi.missingCitizenship
                ? `${kpi.missingCv} no CV · ${kpi.missingCitizenship} no citizenship` : 'CV and citizenship on file'}
              tone={kpi.readyPct < 100 ? 'warn' : 'good'}
              onClick={kpi.missingCv ? () => only({ missing: 'CV' }) : undefined} />
          </div>
        )}

        {!loading && people.length > 0 && (() => {
          const v = verificationStats(people);
          return (
            <div className="vs-strip" aria-label="Verification">
              <div className="vs-main">
                <span className="material-icons-round" aria-hidden="true">verified_user</span>
                <div>
                  <div className="vs-title"><strong>{v.verified}</strong> verified · <button type="button" className="vs-link"
                    onClick={() => setFilters({ ...BLANK_FILTERS, availability: 'all', pending: true })}>{v.pending} waiting for review</button></div>
                  <div className="vs-bar" role="img" aria-label={`${v.pct}% verified`}><span style={{ width: `${v.pct}%` }} /></div>
                </div>
              </div>
              <div className="vs-by">
                <span className="vs-by-label">Verified by</span>
                {v.byVerifier.map(o => (
                  <button key={o.id} type="button" className={`vs-chip${filters.verifiedBy === o.id ? ' is-on' : ''}`}
                    title={o.id === 'none' ? 'Already in the pool when review began, so nobody signed them off' : `Show who ${o.name} verified`}
                    onClick={() => setFilters(f => ({ ...f, availability: 'all', pending: false, verifiedBy: f.verifiedBy === o.id ? '' : o.id }))}>
                    {o.name} <strong>{o.count}</strong>
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        <div className="kp-filters">
          <div className="search-wrap" style={{ flex: 1, minWidth: 220 }}>
            <span className="search-icon material-icons-round" style={{ fontSize: 16 }}>search</span>
            <input value={filters.q} onChange={e => setF({ q: e.target.value })} aria-label="Search the pool"
              placeholder="Search HR no., name, trade, citizenship no., phone…" />
          </div>
          <div className="tw-seg" role="group" aria-label="Role">
            {[['', 'Everyone'], ['Trainer', 'Trainers'], ['Support Staff', 'Support']].map(([v, l]) => (
              <button key={l} type="button" aria-pressed={filters.role === v} onClick={() => setF({ role: v })}>{l}</button>
            ))}
          </div>
          {kpi.pendingReview > 0 && (
            <Btn className={filters.pending ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
              onClick={() => setF({ pending: !filters.pending })}
              title="Added or edited by an editor, waiting on an admin or superadmin to confirm it">
              <span className="material-icons-round" style={{ fontSize: 15, verticalAlign: 'middle', marginRight: 4 }}>
                verified_user</span>
              Pending review · {kpi.pendingReview}
            </Btn>
          )}
          <Btn className={wanted.length ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
            onClick={() => setShowMatch(v => !v)}>
            <span className="material-icons-round" style={{ fontSize: 15, verticalAlign: 'middle', marginRight: 4 }}>
              checklist</span>
            {wanted.length ? `Tender needs ${wanted.length}` : 'Match to a tender'}
          </Btn>
          <Btn className={`btn btn-sm ${showMore || narrowed > (filters.q ? 1 : 0) + (filters.role ? 1 : 0) + (wanted.length ? 1 : 0) ? 'btn-primary' : 'btn-secondary'}`}
            aria-expanded={showMore} onClick={() => setShowMore(v => !v)}>
            <span className="material-icons-round" style={{ fontSize: 15, verticalAlign: 'middle', marginRight: 4 }}>tune</span>
            Filters</Btn>
        </div>

        {showMore && (
          <div className="kp-more">
            <label className="pf-field"><span className="pf-label">Can train</span>
              <Select className="tw-in" value={wanted.length === 1 ? String(wanted[0]) : ''}
                onChange={e => setF({ trades: e.target.value ? [Number(e.target.value)] : [] })}>
                <option value="">{wanted.length > 1 ? `${wanted.length} trades` : 'Any trade'}</option>
                {coveredTrades.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
              </Select></label>
            <label className="pf-field"><span className="pf-label">Education at least</span>
              <Select className="tw-in" value={filters.minEducation} onChange={e => setF({ minEducation: e.target.value })}>
                <option value="">Any</option>
                {GENERAL_LEVELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
              </Select></label>
            <label className="pf-field"><span className="pf-label">NSTB at least</span>
              <Select className="tw-in" value={filters.minNstb} onChange={e => setF({ minNstb: e.target.value })}>
                <option value="">Any</option>
                {VOCATIONAL_LEVELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
              </Select></label>
            <label className="pf-field"><span className="pf-label">Years since qualifying</span>
              <input className="tw-in num" type="number" min="0" placeholder="Any" value={filters.minYears}
                onChange={e => setF({ minYears: e.target.value })} /></label>
            <label className="pf-field"><span className="pf-label">Missing</span>
              <Select className="tw-in" value={filters.missing} onChange={e => setF({ missing: e.target.value })}>
                <option value="">Nothing in particular</option>
                <option value="CV">No CV on file</option>
                <option value="Citizenship">No citizenship on file</option>
                <option value="Experience Letter">No experience letter</option>
              </Select></label>
            <label className="pf-field"><span className="pf-label">Verified by</span>
              <Select className="tw-in" value={filters.verifiedBy} onChange={e => setF({ verifiedBy: e.target.value })}>
                <option value="">Anyone</option>
                {verificationStats(people).byVerifier.map(o => <option key={o.id} value={o.id}>{o.name} ({o.count})</option>)}
              </Select></label>
            <label className="pf-field"><span className="pf-label">Entered by</span>
              <Select className="tw-in" value={filters.enteredBy} onChange={e => setF({ enteredBy: e.target.value })}>
                <option value="">Anyone</option>
                {enteredByOptions(people).map(o => <option key={o.id} value={o.id}>{o.name} ({o.count})</option>)}
              </Select></label>
            <label className="pf-field"><span className="pf-label">Show</span>
              <Select className="tw-in" value={filters.availability} onChange={e => setF({ availability: e.target.value })}>
                <option value="available">Available to propose</option>
                <option value="unavailable">No longer available</option>
                <option value="all">Everyone</option>
              </Select></label>
            <label className="pf-check" style={{ alignSelf: 'end', marginBottom: 14 }}>
              <input type="checkbox" checked={filters.tot} onChange={e => setF({ tot: e.target.checked })} />
              TOT certified</label>
          </div>
        )}

        {showMatch && (
          <div className="card" style={{ padding: 14, marginBottom: 14 }}>
            <div style={{ fontSize:13, color: 'var(--text3)', marginBottom: 10 }}>
              Pick the occupations a tender asks for. The list below narrows to people who can cover them.
            </div>
            <OccupationPicker occupations={occupations} selected={wanted} height={200}
              onToggle={id => setF({ trades: wanted.includes(id) ? wanted.filter(x => x !== id) : [...wanted, id] })} />
            <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize:13 }}>
                <input type="checkbox" checked={filters.requireAll} style={{ width: 15, height: 15, cursor: 'pointer' }}
                  onChange={e => setF({ requireAll: e.target.checked })} />
                One person must cover every occupation
              </label>
              {wanted.length > 0 && (
                <Btn className="btn btn-ghost btn-sm" onClick={() => setF({ trades: [] })}>Clear</Btn>
              )}
            </div>
          </div>
        )}

        {!loading && people.length > 0 && (
          <div className="kp-count">
            <span>
              {narrowed
                ? <><strong>{shown.length}</strong> of {filters.availability === 'all' ? people.length : filters.availability === 'available' ? kpi.available : kpi.unavailable} match</>
                : <><strong>{shown.length}</strong> {shown.length === 1 ? 'person' : 'people'}</>}
              {wanted.length > 0 && <> · can cover {filters.requireAll ? 'all of' : 'at least one of'} <strong>{wantedNames.join(', ')}</strong></>}
            </span>
            {narrowed > 0 && <Btn className="btn btn-ghost btn-sm" onClick={() => setFilters(BLANK_FILTERS)}>Clear all</Btn>}
            <span style={{ flex: 1 }} />
            <label className="tw-hint" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>Sort
              <Select className="tw-in" style={{ width: 'auto', height: 30 }} value={sort} onChange={e => setSort(e.target.value)}>
                {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Select></label>
          </div>
        )}

        {loading ? (
          <div className="tw-empty">Loading…</div>
        ) : shown.length === 0 ? (
          <EmptyState icon="groups"
            title={people.length ? 'Nobody matches' : 'Nobody in the pool yet'}
            body={people.length
              ? (wanted.length
                  ? 'Nobody available covers that. Try fewer occupations, loosen a filter, or add the qualification rule that would grant them.'
                  : 'Nobody available fits every filter. Loosen one, or clear them all.')
              : 'Add your trainers and support staff, with their academic records, certificates and experience letters.'}
            action={people.length
              ? (narrowed > 0 && <Btn className="btn btn-secondary btn-sm" onClick={() => setFilters(BLANK_FILTERS)}>Clear all filters</Btn>)
              : (
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <Btn className="btn btn-primary btn-sm" onClick={() => hrPush('hr/new')}>
                  <span className="material-icons-round">add</span>Add the first trainer</Btn>
                <Btn className="btn btn-secondary btn-sm" onClick={() => hrPush('hr/new/support')}>
                  <span className="material-icons-round">add</span>Add support staff</Btn>
              </div>
            )} />
        ) : (
          <>
            <div className="card tw-table-card">
              <table className="pp-roster">
                <thead><tr>
                  <th scope="col">Name</th><th scope="col">Education</th><th scope="col">Can train</th><th scope="col" className="num">Since qualifying</th><th scope="col"></th>
                </tr></thead>
                <tbody>
                  {pagination.paged.map(p => {
                    const yrs = experienceYears(p);
                    const gen = topGeneral(p);
                    const voc = topVocational(p);
                    return (
                      <tr key={p.id} className={p.is_active === false ? 'pp-inactive' : undefined}>
                        <td>
                          <button type="button" className="pp-person" onClick={() => openPerson(p.id)}>
                            <span className={`pp-avatar pp-avatar-sm ${isPending(p) ? 'is-pending' : 'is-verified'}`} aria-hidden="true"
                              title={isPending(p) ? (p.checked_count > 0 ? 'Partially verified' : 'Waiting for review') : 'Verified'}>{initials(p.full_name)}</span>
                            <span>
                              <span className="pp-person-name">{p.full_name}</span>
                              {isPending(p) && (
                                <span className="badge badge-amber pp-pending-badge"
                                  title="Added or edited by an editor, waiting on an admin or superadmin to confirm it">
                                  {p.checked_count > 0 ? 'Partially verified' : 'Pending review'}</span>
                              )}
                              <span className="pp-person-sub">
                                {p.hr_no && <span className="pp-hr-no">{p.hr_no} · </span>}
                                {p.person_type}
                                {p.is_active === false && ' · no longer available'}
                                {p.created_by_name && <span title={`Entered by ${p.created_by_name}`}> · by {p.created_by_name}</span>}
                              </span>
                            </span>
                          </button>
                        </td>
                        <td style={{ fontSize:13 }}>
                          {gen || voc ? (<>
                            {gen && <div>{gen}</div>}
                            {voc && <div className="pp-person-sub">{voc}</div>}
                          </>) : <span className="tw-hint">—</span>}
                        </td>
                        <td style={{ fontSize:13, color: 'var(--text2)' }}>
                          {p.eligible_occupations?.length
                            ? <CanTrain person={p} limit={3}/>
                            : <span style={{ color: 'var(--text3)' }}>—</span>}
                        </td>
                        <td className="num" style={{ fontSize:13 }}>
                          {Number.isInteger(yrs) ? `${yrs} yrs`
                            : (p.qualifications || []).some(q => !q.kind || q.kind === 'Academic')
                              ? <span className="tw-hint" title="Add the year each degree or certificate was passed">No passed year</span>
                              : <span className="tw-hint">—</span>}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <Btn className="btn btn-ghost btn-sm" onClick={() => openPerson(p.id)}>Open</Btn>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination {...pagination} label="people" />
          </>
        )}
      </>)}
    </div>
  );
}

export default TrainerPool;
export { OccupationPicker };
