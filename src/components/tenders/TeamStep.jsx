import { useState, useEffect, useMemo, useRef } from 'react';
import { useProgress, ProgressNote } from './useProgress.jsx';
import { Btn } from '../../md.jsx';
import { api } from '../../utils/api.js';
import { checkAgainstPosition, experienceYears, highestEducation, criteriaChecks } from '../../utils/hrFit.js';
import { useOccupations } from '../../utils/useMasterData.js';
import { groupPositions, positionBar, need, teamProgress, leadOf } from './common.js';
import { toast } from '../ui/Feedback.jsx';
import { fitForPost, suggestTeam } from './suggest.js';
import Select from '../ui/Select.jsx';
import { maskBsDate, maxEvents } from '../pool/common.js';

/**
 * Step 4 — each bidder's team, filled post by post.
 *
 * People are put *into* a post rather than onto a list and then labelled: the
 * post already says the title, the trade and the bar, so the pool can be
 * narrowed to who meets them, and nothing about the post is typed twice.
 * Anyone not filling a stated post goes under "Other staff".
 */
export default function TeamStep({ tender, pool, canAccessPool = true, variants, token, busy, institutes = [], advanced = false,
                                   activeBidder, setActiveBidder, onSaveTeam, footer }) {
  const bidders = tender.bidders || [];
  const active = bidders.find(b => b.id === activeBidder);
  const lead = active ? leadOf(active) : null;
  const positions = tender.positions || [];
  const groups = useMemo(() => groupPositions(positions), [positions]);
  const wanted = (tender.occupations || []).map(o => o.id);

  const rowsFor = (id) => (tender.people || []).filter(p => p.bidder_id === id);
  const [rows, setRows] = useState(() => rowsFor(activeBidder));
  // The rows follow every reload; the open picker only closes on a change of
  // bidder. Every Assign reloads the tender, so tying both to the reload would
  // shut the picker after each person — filling "3 Main Trainers" would take
  // three trips back to the button.
  const editingRef = useRef(null);
  const bidderRef = useRef(activeBidder);
  useEffect(() => {
    // An autosave reloads the tender; do not rewrite what is being typed.
    if (editingRef.current !== null && bidderRef.current === activeBidder) return;
    bidderRef.current = activeBidder;
    setRows(rowsFor(activeBidder));
  }, [tender, activeBidder]);
  useEffect(() => { setOpenSlot(null); setEditing(null); }, [activeBidder]);

  // Which post's picker is open — a position id, 'other', or nothing.
  const [openSlot, setOpenSlot] = useState(null);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  // Whose CV wording is being set, by row index.
  const [editing, setEditing] = useState(null);
  // Set when somebody has just been chosen: their job start date is the next thing asked.
  const [askJoining, setAskJoining] = useState(false);

  editingRef.current = editing;
  const save = (next) => { setRows(next); return onSaveTeam(activeBidder, next); };
  // While a person's panel is open, what is typed there is kept and saved as you go.
  const autosave = useProgress({
    key: `team-${tender.id}-${activeBidder}`, value: rows, saved: rowsFor(activeBidder),
    enabled: editing !== null, restore: setRows,
    persist: async (v) => {
      // Never write one firm's people into another firm: right after a switch the old rows are still on screen.
      if (v.some(r => r.bidder_id != null && r.bidder_id !== activeBidder)) throw new Error('Switched firm before saving — nothing was written.');
      if (v.some(r => (r.firm_experience || []).some(f => !f.institute_id && !String(f.org_name || '').trim()))) {
        throw new Error('Choose the firm (or type the company) for each other-firm row to save it — kept on this device meanwhile.');
      }
      if (!(await onSaveTeam(activeBidder, v))) throw new Error('Could not save — kept on this device.');
    },
  });

  /**
   * Everyone this notice has already been promised, whichever bidder promised
   * them.
   *
   * One person cannot appear on two bids for the same notice: the bidders are
   * competing, and an evaluator who finds the same citizenship number on both
   * reads the teams as invented. So this is a rule, not a hint — the pool hides
   * them, and only the deliberate "show everyone" reveals them, marked.
   */
  const takenOnThisTender = useMemo(() => {
    const m = new Map();
    const everyone = [...(tender.people || []).filter(r => r.bidder_id !== activeBidder), ...rows];
    for (const r of everyone) {
      const b = bidders.find(x => x.id === (r.bidder_id ?? activeBidder));
      if (!m.has(r.person_id)) m.set(r.person_id, b?.display_name || 'another bidder');
    }
    return m;
  }, [tender, bidders, rows, activeBidder]);

  // Live bids elsewhere. Not forbidden the way a repeat on this notice is, but
  // promising the same person to two clients at once is worth seeing first.
  const [elsewhere, setElsewhere] = useState({});
  useEffect(() => {
    let alive = true;
    api('GET', `/tenders/proposed-elsewhere?exclude_tender_id=${tender.id}`, null, token)
      .then(list => {
        if (!alive) return;
        const m = {};
        for (const r of list || []) (m[r.person_id] ||= []).push(r);
        setElsewhere(m);
      })
      .catch(() => {});   // advisory only; never block assigning on it
    return () => { alive = false; };
  }, [tender.id, token]);

  const targetPosition = positions.find(p => p.id === openSlot) || null;
  const allOccupations = useOccupations();
  const available = useMemo(() =>
    pool.filter(p => !takenOnThisTender.has(p.id)), [pool, takenOnThisTender]);
  /**
   * Who fits the post being filled.
   *
   * A named post is a stricter question than the notice's trades: its own
   * minimums and its own trade decide. With no post — "Other staff" — anyone
   * who can cover a trade the notice asks for.
   */
  const matching = useMemo(() => {
    if (targetPosition) return available.filter(p => fitForPost(p, targetPosition, positions, allOccupations));
    if (!wanted.length) return available;
    return available.filter(p => (p.eligible_occupations || []).some(o => wanted.includes(o.id)));
  }, [available, tender, targetPosition, allOccupations]);
  const q = query.trim().toLowerCase();
  const candidates = (showAll ? pool : matching)
    .filter(p => !q || String(p.full_name || '').toLowerCase().includes(q));

  const open = (slot) => { setOpenSlot(s => s === slot ? null : slot); setQuery(''); setShowAll(false); setEditing(null); };

  const assign = async (p) => {
    const pos = targetPosition;
    const base = { person_id: p.id, full_name: p.full_name, person_type: p.person_type,
      bidder_id: activeBidder, position_id: pos?.id || null,
      occupation_id: pos?.occupation_id
        || (p.eligible_occupations || []).find(o => wanted.includes(o.id))?.id || null,
      proposed_position: pos?.title || '' };
    // Stay open while the post still has room.
    const filledNow = rows.filter(r => r.position_id === pos?.id).length + 1;
    if (!pos || filledNow >= need(pos)) setOpenSlot(null);
    const at = rows.length;
    setEditing(at); setAskJoining(true);
    save([...rows, base]);
    // Their job start date comes from their own record when it already says when they joined this firm.
    const joined = await joiningFromProfile(p.id);
    if (joined) setRows(cur => { const next = cur.map((r, i) => (i === at && r.person_id === p.id && !r.joining_date ? { ...r, joining_date: joined } : r)); onSaveTeam(activeBidder, next); return next; });
  };
  /** The start of a current post at the leading firm on this person's record, as a full BS date; '' if it is not there. */
  const joiningFromProfile = async (personId) => {
    try {
      const full = await api('GET', `/hr/people/${personId}`, null, token);
      const names = [lead?.name, lead?.acronym].map(x => String(x || '').trim().toLowerCase()).filter(Boolean);
      if (!names.length) return '';
      const hit = (full.experience || []).find(e => e.is_current && /^\d{4}\/\d{2}\/\d{2}$/.test(String(e.from_date || '').trim())
        && names.some(n => String(e.organisation || '').toLowerCase().includes(n) || n.includes(String(e.organisation || '').trim().toLowerCase()) && String(e.organisation || '').trim()));
      return hit ? hit.from_date.trim() : '';
    } catch { return ''; }
  };
  // One press fills every empty post with the best person who meets it; each can then be swapped or removed.
  const suggest = async () => {
    const picks = suggestTeam({ positions, pool, rows, taken: takenOnThisTender.keys(), elsewhere, allOccupations });
    if (!picks.length) { toast('Nobody else in the pool meets the empty posts.'); return; }
    setOpenSlot(null); setEditing(null);
    const added = picks.map(({ person: p, position: pos }) => ({ person_id: p.id, full_name: p.full_name, person_type: p.person_type,
      bidder_id: activeBidder, position_id: pos.id,
      occupation_id: pos.occupation_id || (p.eligible_occupations || []).find(o => wanted.includes(o.id))?.id || null,
      proposed_position: pos.title }));
    const joined = await Promise.all(added.map(r => joiningFromProfile(r.person_id)));
    save([...rows, ...added.map((r, i) => (joined[i] ? { ...r, joining_date: joined[i] } : r))]);
    toast(`${added.length} added. Check them, and set each one’s joining date.`);
  };

  const unassign = (idx) => { setEditing(null); save(rows.filter((_, i) => i !== idx)); };

  // A JV can draw on either member firm's wording, plus the shared library.
  const firmIds = (active?.firms || []).map(f => f.institute_id);
  const variantsFor = (field, personType) => variants.filter(v =>
    v.field === field && (!v.person_type || v.person_type === personType)
    && (!v.institute_id || firmIds.includes(v.institute_id)));

  const progress = (b) => teamProgress(positions, b.id === activeBidder
    ? [...(tender.people || []).filter(r => r.bidder_id !== b.id), ...rows] : tender.people || [], b.id);

  const renderPeople = (list) => list.length > 0 && (
    <div className="tw-people jx-people">
      {list.map(({ r, idx }) => {
        const pos = positions.find(x => x.id === r.position_id);
        const person = pool.find(x => x.id === r.person_id);
        // Checked against the post after the fact too: the notice can be edited
        // once the team is set, and a slot filled by someone who no longer meets
        // its bar is exactly what this list exists to catch.
        const fit = pos && person ? checkAgainstPosition(person, pos) : null;
        const short = fit && !fit.ok;
        return (
          <span key={r.id || `${r.person_id}-${idx}`} className={`tw-person jx-person${short ? ' is-short' : ''}`}
            title={short ? `Short of what the notice asks: ${fit.reasons.join('; ')}` : undefined}>
            {r.person_id
              ? <a className="jx-link" href={`/hr/${r.person_id}/edit`} target="_blank" rel="noopener noreferrer" title="Open their record to edit (new tab)">{r.full_name}</a>
              : <span className="jx-link jx-plain">{r.full_name}</span>}
            {short && <span className="jx-short"><span className="jx-dot" aria-hidden="true" />{fit.reasons[0]}</span>}
            <span className="jx-actions">
              <button type="button" className="jx-icon" aria-label={`CV wording for ${r.full_name}`} title="CV wording"
                onClick={() => { setAskJoining(false); setEditing(e => e === idx ? null : idx); }}>
                <span className="material-icons-round" style={{ fontSize: 17 }}>edit_note</span>
              </button>
              <button type="button" className="jx-icon" aria-label={`Remove ${r.full_name}`} title="Remove" disabled={busy} onClick={() => unassign(idx)}>
                <span className="material-icons-round" style={{ fontSize: 17 }}>close</span>
              </button>
            </span>
          </span>
        );
      })}
    </div>
  );

  const renderEditor = (list) => {
    const hit = list.find(({ idx }) => idx === editing);
    if (!hit) return null;
    const { r, idx } = hit;
    const setField = (k, v) => setRows(rs => rs.map((x, i) => i === idx ? { ...x, [k]: v } : x));
    return (
      <div className="tw-picker">
        <div className="tw-section-head" style={{ marginBottom: 6 }}>
          <strong style={{ fontSize: 13 }}>{r.full_name} — how the CV reads</strong>
        </div>
        <div className="tw-grid-3">
          <label className="tw-hint">Proposed as
            <input className="tw-in" value={r.proposed_position || ''}
              onChange={e => setField('proposed_position', e.target.value)} />
          </label>
          {advanced && [['tasks_variant_id', 'detailed_tasks', 'Tasks assigned'],
            ['quals_variant_id', 'key_qualifications', 'Key qualifications'],
            ['adequacy_variant_id', 'adequacy', 'Adequacy (prior work)']].map(([key, field, label]) => (
            <label key={key} className="tw-hint">{label}
              <Select className="tw-in" value={r[key] || ''} onChange={e => setField(key, e.target.value)}>
                <option value="">Firm&apos;s wording for this post, else the person&apos;s own</option>
                {variantsFor(field, r.person_type).map(v => (
                  <option key={v.id} value={v.id}>{v.institute_id ? v.label : `${v.label} (shared)`}</option>
                ))}
              </Select>
            </label>
          ))}
        </div>

        <div className="tw-section-head" style={{ margin: '14px 0 6px' }}>
          <strong style={{ fontSize: 13 }}>Employment shown on the CV</strong>
        </div>
        <div className="tw-grid-3">
          <label className="tw-hint">Joined (firm)
            <Select className="tw-in" value={String(r.joined_institute_id || '')}
              onChange={e => setField('joined_institute_id', e.target.value ? parseInt(e.target.value, 10) : null)}>
              <option value="">{lead ? `${lead.acronym || lead.name} (bidding firm)` : 'The bidding firm'}</option>
              {(active?.firms || []).filter(f => f.institute_id !== lead?.institute_id).map(f => (
                <option key={f.institute_id} value={f.institute_id}>{f.acronym || f.name}</option>
              ))}
            </Select>
          </label>
          <label className="tw-hint">Job start date with the firm (BS)
            <input className="tw-in" value={r.joining_date || ''} placeholder="2079/04/01" inputMode="numeric" maxLength={10}
              autoFocus={askJoining && !r.joining_date}
              onChange={e => setField('joining_date', maskBsDate(e.target.value))} />
          </label>
          <span className="tw-hint" style={{ alignSelf: 'end' }}>
            {r.joining_date ? 'Shown as their current post with the firm, as “Years with” the firm, and in its experience letter. With no phone number on their record, the CV prints the firm’s.' : 'Leave empty if they are not on the firm’s staff.'}
          </span>
        </div>
        {r.joining_date && (() => {
          const cap = maxEvents({ from_date: r.joining_date, is_current: true });
          const trainerHint = r.person_type === 'Support Staff' ? '' : ' in their trade';
          return (
            <div className="tw-grid-3" style={{ marginTop: 6 }}>
              <label className="tw-hint">Clients with this firm
                <input className="tw-in" value={r.joining_clients || ''} placeholder="Empty = the assignments’ clients"
                  onChange={e => setField('joining_clients', e.target.value)} />
              </label>
              <label className="tw-hint">Events conducted with this firm
                <input className="tw-in num" inputMode="numeric" value={r.joining_events ?? ''}
                  placeholder="Empty = one per assignment" aria-invalid={cap != null && parseInt(r.joining_events, 10) > cap}
                  onChange={e => setField('joining_events', e.target.value.replace(/\D/g, ''))} />
              </label>
              <span className="tw-hint" style={{ alignSelf: 'end' }}>
                One event per assignment: counted from the firm’s assignments during their time{trainerHint}, never more
                than four a year. Type a smaller number to claim fewer. The CV and the letter state the same figure.
              </span>
            </div>
          );
        })()}
        <div className="tw-hint" style={{ margin: '12px 0 4px' }}>Experience with other firms</div>
        {(r.firm_experience || []).map((f, k) => {
          const setFe = (patch) => setField('firm_experience', (r.firm_experience || []).map((x, j) => (j === k ? { ...x, ...patch } : x)));
          const cap = maxEvents({ ...f, is_current: !f.to_date });
          // A company typed by hand; after a reload only its name says so.
          const manual = !f.institute_id && (f.manual || !!f.org_name);
          return (
            <div key={k} className="tw-fe-row">
              <Select className="tw-in" aria-label="Firm" value={f.institute_id ? String(f.institute_id) : (manual ? 'manual' : '')}
                onChange={e => setFe(e.target.value === 'manual'
                  ? { institute_id: null, manual: true }
                  : { institute_id: e.target.value ? parseInt(e.target.value, 10) : null, manual: false,
                      org_name: '', org_address: '', org_signatory: '', org_designation: '' })}>
                <option value="">Choose the firm…</option>
                <option value="manual">Company not in the list (type it — a letter is generated)</option>
                {institutes.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
              </Select>
              {manual && (<>
                <input className="tw-in" aria-label="Company name" placeholder="Company name" value={f.org_name || ''}
                  onChange={e => setFe({ org_name: e.target.value })} />
                <input className="tw-in" aria-label="Company address" placeholder="Address" value={f.org_address || ''}
                  onChange={e => setFe({ org_address: e.target.value })} />
                <input className="tw-in" aria-label="Signatory" placeholder="Signed by (name)" value={f.org_signatory || ''}
                  onChange={e => setFe({ org_signatory: e.target.value })} />
                <input className="tw-in" aria-label="Signatory designation" placeholder="Designation, e.g. Managing Director"
                  value={f.org_designation || ''} onChange={e => setFe({ org_designation: e.target.value })} />
              </>)}
              <input className="tw-in" aria-label="Post" placeholder={r.proposed_position || 'Post'} value={f.position || ''}
                onChange={e => setFe({ position: e.target.value })} />
              <input className="tw-in" aria-label="Joined (BS)" placeholder="Joined 2075/04/01" value={f.from_date || ''} maxLength={10}
                onChange={e => setFe({ from_date: maskBsDate(e.target.value) })} />
              <input className="tw-in" aria-label="Left (BS)" placeholder="Left (empty = still there)" value={f.to_date || ''} maxLength={10}
                onChange={e => setFe({ to_date: maskBsDate(e.target.value) })} />
              <input className="tw-in" aria-label="Clients" placeholder="Clients, e.g. CTEVT" value={f.clients || ''}
                onChange={e => setFe({ clients: e.target.value })} />
              <input className="tw-in num" aria-label="Events conducted" inputMode="numeric"
                placeholder={manual ? (cap != null ? `≤ ${cap} events` : 'Events') : 'Empty = per assignment'} value={f.events_count ?? ''}
                aria-invalid={cap != null && parseInt(f.events_count, 10) > cap}
                onChange={e => setFe({ events_count: e.target.value.replace(/\D/g, '') })} />
              <button type="button" className="tw-x" aria-label="Remove this firm"
                onClick={() => setField('firm_experience', (r.firm_experience || []).filter((_, j) => j !== k))}>
                <span className="material-icons-round" style={{ fontSize: 17 }}>close</span>
              </button>
            </div>
          );
        })}
        <button type="button" className="tw-chip" style={{ marginTop: 4 }}
          onClick={() => setField('firm_experience', [...(r.firm_experience || []), { institute_id: null, position: '', from_date: '', to_date: '' }])}>
          + Experience with another firm</button>
        <div className="tw-hint" style={{ marginTop: 6 }}>
          Their jobs in the trainer pool are listed on the CV too, newest first. Experience letters are generated for the
          bidding firm and for companies typed in; a firm already in the list has its letter on paper.
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <ProgressNote progress={autosave} canSave={false} />
          <Btn className="btn btn-primary btn-sm" disabled={busy}
            onClick={async () => {
              const bad = (r.firm_experience || []).find(f => !f.institute_id && !String(f.org_name || '').trim());
              if (bad) { toast('Choose the firm, or type the company’s name, for each “experience with another firm” row — or remove it.'); return; }
              await save(rows); setEditing(null);
            }}>Save</Btn>
          <Btn className="btn btn-ghost btn-sm" onClick={() => { setRows(rowsFor(activeBidder)); setEditing(null); }}>Cancel</Btn>
        </div>
      </div>
    );
  };

  const renderPicker = (slot) => openSlot === slot && (
    <div className="tw-picker">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input className="tw-in" style={{ flex: 1, minWidth: 180 }} autoFocus value={query}
          placeholder="Search the pool by name…" aria-label="Search the pool"
          onChange={e => setQuery(e.target.value)} />
        {pool.length > matching.length && (
          <Btn className="btn btn-ghost btn-sm" onClick={() => setShowAll(v => !v)}>
            {showAll ? 'Only those who fit' : `Show everyone (${pool.length})`}</Btn>
        )}
      </div>
      <div className="tw-hint" style={{ marginTop: 6 }}>
        {targetPosition
          ? `Showing who meets every minimum the notice sets for ${targetPosition.title}`
            + `${(targetPosition.occupation_display || targetPosition.occupation_name) ? ` (${targetPosition.occupation_display || targetPosition.occupation_name})` : ''}`
            + `${criteriaChecks({}, targetPosition, allOccupations).length
              ? `: ${criteriaChecks({}, targetPosition, allOccupations).map(c => c.label).join(' · ')}.` : '.'}`
          : 'Anyone in the pool who can cover a trade this notice asks for.'}
        {takenOnThisTender.size > 0 && !showAll
          && ` ${takenOnThisTender.size} already promised on this notice ${takenOnThisTender.size === 1 ? 'is' : 'are'} hidden.`}
      </div>
      {candidates.length === 0 ? (
        <div className="tw-empty">
          {/* Different dead ends, different ways forward. Saying "already
              proposed for this firm" when the truth is "promised to a rival
              bidder on this notice" sends somebody looking in the wrong place. */}
          {q ? `Nobody in the pool matches “${query.trim()}”.`
            : available.length === 0
              ? 'Everyone in the pool is already promised on this notice, to this bidder or one competing '
                + 'with it. Nobody can be on two bids for the same notice.'
              : targetPosition
                ? `Nobody left in the pool meets what the notice asks of ${targetPosition.title}`
                  + `${positionBar(targetPosition) ? ` (${positionBar(targetPosition)})` : ''}. `
                  + 'Add them in Human Resources, or show everyone to pick someone anyway.'
                : 'Nobody in the pool covers the trades this notice asks for. Add them in Human Resources.'}
        </div>
      ) : (
        <div className="tw-picker-list">
          {candidates.map(p => {
            const fit = checkAgainstPosition(p, targetPosition);
            const taken = takenOnThisTender.get(p.id);
            const alsoOn = elsewhere[p.id] || [];
            const yrs = experienceYears(p);
            return (
              <div key={p.id} className="tw-cand">
                <div className="tw-cand-main">
                  <a className="jx-link" href={`/hr/${p.id}/edit`} target="_blank" rel="noopener noreferrer" title="Open their record to edit (new tab)">{p.full_name}</a>
                  <div className="tw-cand-sub">
                    {[p.person_type, highestEducation(p), Number.isInteger(yrs) ? `${yrs} yrs` : '',
                      (p.eligible_occupations || []).slice(0, 3).map(o => o.name).join(', ')]
                      .filter(Boolean).join(' · ')}
                  </div>
                  {taken && (
                    <span className="tw-tag red"
                      title="One person cannot be proposed by two bidders competing for the same notice">
                      already on {taken}</span>
                  )}
                  {!taken && alsoOn.length > 0 && (
                    <span className="tw-tag amber" title={alsoOn.map(a => `${a.title} — ${a.bidder_name}`).join('\n')}>
                      on {alsoOn.length} other live bid{alsoOn.length > 1 ? 's' : ''}</span>
                  )}
                  {targetPosition && (
                    <div className="tw-crit">
                      {criteriaChecks(p, targetPosition, allOccupations).map(c => (
                        <span key={c.key} className={`tw-crit-item ${c.ok ? 'ok' : 'miss'}`}
                          title={c.detail ? `${c.label} — has ${c.detail}` : c.label}>
                          <span className="material-icons-round" aria-hidden="true">{c.ok ? 'check' : 'close'}</span>
                          {c.label}{c.detail && c.key !== 'edu' ? ` (${c.detail})` : ''}
                          <span className="sr-only">{c.ok ? ' met' : ' not met'}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <Btn className="btn btn-secondary btn-sm" disabled={!!taken || busy} onClick={() => assign(p)}>
                  Assign</Btn>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const indexedRows = rows.map((r, idx) => ({ r, idx }));
  const unslotted = indexedRows.filter(({ r }) => !r.position_id || !positions.some(p => p.id === r.position_id));
  const mine = progress(active || { id: activeBidder });

  return (
    <div className="jx">
      <h2 className="tw-panel-title sr-only">Team</h2>
      {!canAccessPool && (
        <div className="tw-hint" role="note" style={{ margin: '0 0 12px', padding: '8px 12px',
          border: '1px solid var(--border)', borderRadius: 8, background: 'var(--t-amber-soft)' }}>
          You can see who is on each bid, but choosing people needs trainer pool access too.
          Ask an administrator to enable it for your account.
        </div>
      )}

      {bidders.length > 1 && active && <h3 className="tw-section-title" style={{ margin: '0 0 12px' }}>{active.display_name}</h3>}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '0 0 12px' }}>
        <Btn className="btn btn-primary btn-sm" disabled={busy || autosave.saving || !autosave.dirty} onClick={autosave.sendNow}>Save team</Btn>
        <ProgressNote progress={autosave} canSave={false} />
      </div>

      {positions.length === 0 && (
        <div className="tw-empty" style={{ marginBottom: 12 }}>
          The notice lists no posts yet. Add them on the Requirements step to fill them one by one —
          or add people freely under Other staff.
        </div>
      )}

      {canAccessPool && active && positions.some(p => rows.filter(r => r.position_id === p.id).length < need(p)) && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
          <Btn className="btn btn-secondary btn-sm" disabled={busy || !pool.length} onClick={suggest}>Suggest team</Btn>
          <span className="tw-hint">Fills the empty posts with people who meet them. Change any you like.</span>
        </div>
      )}

      {groups.map(g => (
        <section key={g.key} className="tw-section">
          <div className="tw-section-head tw-trade-head" style={{ marginBottom: 2 }}>
            <h3 className="tw-section-title">{g.label}</h3>
            {(() => {
              const needed = g.rows.reduce((n, pos) => n + need(pos), 0);
              const filled = g.rows.reduce((n, pos) => n + Math.min(need(pos), indexedRows.filter(({ r }) => r.position_id === pos.id).length), 0);
              return needed ? <span className={`tw-trade-count${filled >= needed ? ' is-full' : ''}`}>{filled} of {needed} filled</span> : null;
            })()}
          </div>
          {g.rows.map(pos => {
            const inPost = indexedRows.filter(({ r }) => r.position_id === pos.id);
            const full = inPost.length >= need(pos);
            return (
              <div key={pos.id} className="tw-slot jx-post">
                <div className="jx-row">
                  <div className="jx-info">
                    <span className="jx-title">{pos.title}</span>
                    <span className="jx-sep">—</span>
                    <span className="jx-req">{[positionBar(pos, { omitOccupation: g.key !== 'experts' }),
                      criteriaChecks({}, pos, allOccupations).find(c => c.key === 'occ' && /Level/.test(c.label))?.label]
                      .filter(Boolean).join(' · ') || 'no stated minimum'}</span>
                  </div>
                  <div className="jx-assignee">
                    {inPost.length > 0 && renderPeople(inPost)}
                    {need(pos) > 1 && <span className={`jx-fill${full ? ' is-full' : ''}`}>{inPost.length} of {need(pos)}</span>}
                    {inPost.length === 0
                      ? <button type="button" className="jx-assign" disabled={busy || !activeBidder}
                          aria-expanded={openSlot === pos.id} onClick={() => open(pos.id)}>
                          {openSlot === pos.id ? 'Close' : '+ Assign'}</button>
                      : <span className={`jx-actions jx-add${openSlot === pos.id ? ' is-open' : ''}`}>
                          <button type="button" className="jx-icon" disabled={busy || !activeBidder} aria-expanded={openSlot === pos.id}
                            aria-label={openSlot === pos.id ? 'Close' : full ? 'Add a reserve' : 'Add another'}
                            title={openSlot === pos.id ? 'Close' : full ? 'Add a reserve' : 'Add another'} onClick={() => open(pos.id)}>
                            <span className="material-icons-round" style={{ fontSize: 18 }}>{openSlot === pos.id ? 'expand_less' : 'add'}</span>
                          </button>
                        </span>}
                  </div>
                </div>
                {renderEditor(inPost)}
                {renderPicker(pos.id)}
              </div>
            );
          })}
        </section>
      ))}

      <section className="tw-section">
        <div className="tw-section-head" style={{ marginBottom: 2 }}>
          <h3 className="tw-section-title">Other staff</h3>
          <span className="tw-hint">People on the bid who do not fill a post the notice names.</span>
          <span style={{ flex: 1 }} />
          <Btn className="btn btn-ghost btn-sm" disabled={busy || !activeBidder}
            aria-expanded={openSlot === 'other'} onClick={() => open('other')}>
            {openSlot === 'other' ? 'Close' : '+ Add someone'}</Btn>
        </div>
        {unslotted.length === 0 && openSlot !== 'other' && <div className="tw-empty">None.</div>}
        {renderPeople(unslotted)}
        {renderEditor(unslotted)}
        {renderPicker('other')}
      </section>

      {footer({
        note: mine.needed
          ? `${active?.display_name || 'This bidder'}: ${mine.filled} of ${mine.needed} posts filled.`
          : null,
      })}
    </div>
  );
}
