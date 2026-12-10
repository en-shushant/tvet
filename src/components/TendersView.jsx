import { useState, useEffect, useCallback, useMemo } from 'react';
import { ErrorBanner } from './ui/Modal.jsx';
import { Btn } from '../md.jsx';
import { PageHeader, EmptyState, StatusBadge, KpiCard } from './ui/primitives.jsx';
import { tenderKpis, todayUtcDay } from './tenders/kpis.js';
import { toast, confirmDialog } from './ui/Feedback.jsx';
import { FISCAL_YEARS } from '../constants/data.js';
import { useOccupations } from '../utils/useMasterData.js';
import { api, clientToAPI, normClient } from '../utils/api.js';
import { getSession } from '../utils/auth.js';
import { currentPath, onRoute } from '../utils/route.js';
import { defaultFamilyFor } from '../reports/catalog.js';
import { putTenderContext } from '../utils/tenderContext.js';
import { STATUSES, STAGES, STATUS_TONE } from './tenders/common.js';
import TenderWorkspace from './tenders/TenderWorkspace.jsx';
import { stepFromSlug, stepSlug, tabFromSlug, tenderPath, bidderSlugs } from './tenders/addresses.js';
import CopyTender from './tenders/CopyTender.jsx';
import Select from './ui/Select.jsx';

/**
 * Tenders — bids being put together.
 *
 * The list, and one tender at a time opened as a page of five steps: the
 * notice, what it asks for, who is bidding, each bidder's team, and the
 * documents. The EOI and RFP themselves are built in Reports from the firm's
 * own record; a tender carries the choices that drive them — the bidder, the
 * fiscal year, the trades — so the report builder opens on the right answer.
 * The CV pack is the one document a tender produces itself, because it is the
 * only one written about people rather than about the firm.
 */
/** One row per bid, with the stages it went through (see the note on `rows` below). */
function groupBids(tenders) {
    const here = new Set(tenders.map(t => t.id));
    const childrenOf = (id) => tenders.filter(c => c.parent_tender_id === id);
    return tenders
      .filter(t => !t.parent_tender_id || !here.has(t.parent_tender_id))
      .map(t => {
        const chain = [t];
        for (let i = 0; i < chain.length; i++) chain.push(...childrenOf(chain[i].id));
        return { root: t, chain, latest: chain[chain.length - 1] };
      });
}

/** What the address says about the open tender: /tenders/12, /tenders/12/notice, /tenders/12/bidders/wltti/documents, /tenders/new (and the older numbered and open-12-3 forms). */
function tenderRoute() {
  const [screen, a = '', b, c, d] = currentPath().split('/');
  const none = { screen: true, open: null, step: null, bidder: null, tab: 'team' };
  if (screen !== 'tenders') return { ...none, screen: false };
  if (a === 'new') return { ...none, open: 'new' };
  const legacy = a.match(/^open-(\d+)(?:-(\d))?$/);
  if (legacy) return { ...none, open: Number(legacy[1]), step: legacy[2] ? Number(legacy[2]) : null };
  const idPart = a.match(/^(\d+)(?:-[^/]*)?$/);
  if (!idPart) return none;
  const open = Number(idPart[1]);
  // A bidder's own page: /bidders/<name>[/documents[/<part>]]; the first numbered version, /bidder/<id>, still opens.
  if ((b === 'bidders' || b === 'bidder') && c) return { ...none, open, bidder: c, tab: tabFromSlug(d) };
  const step = stepFromSlug(b);
  // The older /<step>/<bidder id>: Team and Documents are a bidder's page now.
  if ((step === 4 || step === 5) && /^\d+$/.test(c || '')) return { ...none, open, bidder: c, tab: step === 5 ? 'docs' : 'team' };
  return { ...none, open, step };
}
const tenderUrl = (id, step, bidder = null, tab = 'team', named = null) => id == null ? '/tenders' : id === 'new' ? '/tenders/new'
  : bidder ? `${tenderPath(named || { id })}/bidders/${bidder}${tab === 'docs' ? '/documents' : tab === 'settings' ? '/settings' : ''}`
  : `${tenderPath(named || { id })}${step ? `/${stepSlug(step)}` : ''}`;

function TendersView({ institutes = [], clients = [], onGoToReports, canAccessPool = true }) {
  const token = getSession()?.token;
  const isSuper = getSession()?.role === 'superadmin';
  const occupations = useOccupations();
  // Local copy so a client added mid-tender is selectable at once, without
  // waiting for the whole app's list to come round again.
  const [clientList, setClientList] = useState(clients);
  useEffect(() => { setClientList(clients); }, [clients]);

  const [tenders, setTenders] = useState([]);
  // Every bid for the chosen firm and year, whatever the status filter or search says: the figures above the list.
  const [allBids, setAllBids] = useState([]);
  const [pool, setPool] = useState([]);
  // The tender open as a page: its id, 'new', or nothing (the list). The address names it
  // (/tenders/12, /tenders/12/3 for a step, /tenders/new), so Back, reload and shared links all work.
  const [open, setOpen] = useState(() => tenderRoute().open);
  // Which step to open on, when not wherever the work stands.
  const [startAt, setStartAt] = useState(() => tenderRoute().step);
  const [bidderId, setBidderId] = useState(() => tenderRoute().bidder);
  const [bidderTab, setBidderTab] = useState(() => tenderRoute().tab || 'team');
  useEffect(() => onRoute(() => {
    const r = tenderRoute();
    if (!r.screen) return;                               // another screen: the app replaces this one
    setOpen(r.open); setStartAt(r.step); setBidderId(r.bidder); setBidderTab(r.tab || 'team');
  }), []);
  /** Open a tender as a new history entry, so Back returns to wherever it was opened from. */
  const openAt = (id, step = null, bidder = null, tab = 'team') => {
    const url = tenderUrl(id, step, bidder, tab, tenders.find(t => t.id === id));
    // From the list, a new entry (Back returns to it); within a tender, replace it, so Back still goes to the list.
    if (url !== window.location.pathname) (open ? window.history.replaceState(window.history.state, '', url) : window.history.pushState({ tvetTender: true }, '', url));
    setStartAt(step); setBidderId(bidder); setBidderTab(tab); setOpen(id);
  };
  /** Back to the list: undo the entry that opened the tender, or, if it was opened directly, replace it. */
  const closeTender = () => {
    if (window.history.state?.tvetTender) { window.history.back(); return; }
    window.history.replaceState(null, '', '/tenders');
    setOpen(null); setStartAt(null); setBidderId(null);
  };
  // The tender being copied from the list, if any.
  const [copyOf, setCopyOf] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  // Two views of the same tenders: the notices as they were created, and the firms working on them.
  const [section, setSection] = useState('notices');
  // A firm bids several times in a year, so the list is almost always read one
  // firm and one year at a time rather than whole.
  /*
   * Which firm's bids — and the firm a new tender starts with as bidder.
   * Remembered; someone with one firm simply is that firm, with nothing to pick.
   */
  const firms = institutes.filter(i => !i.isShortlistingOnly);
  const [firmPick, setFirmPick] = useState(() => { try { return localStorage.getItem('tvettrack_firm') || ''; } catch { return ''; } });
  const setFirmFilter = (id) => { setFirmPick(id); try { localStorage.setItem('tvettrack_firm', id); } catch { /* ignore */ } };
  const firmFilter = firms.length === 1 ? String(firms[0].id)
    : firms.some(i => String(i.id) === String(firmPick)) ? String(firmPick) : '';
  const [fyFilter, setFyFilter] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams();
      if (statusFilter) p.set('status', statusFilter);
      if (firmFilter) p.set('institute_id', firmFilter);
      if (fyFilter) p.set('fy', fyFilter);
      if (search.trim()) p.set('q', search.trim());
      const [ts, ps] = await Promise.all([
        api('GET', `/tenders?${p}`, null, token),
        // The pool is a separate grant; without it the team step says so
        // rather than the whole screen failing.
        canAccessPool ? api('GET', '/hr/people', null, token).catch(() => []) : Promise.resolve([]),
      ]);
      setTenders(ts || []); setPool(ps || []); setErr('');
      if (!statusFilter && !search.trim()) setAllBids(ts || []);
      else {
        const q = new URLSearchParams();
        if (firmFilter) q.set('institute_id', firmFilter);
        if (fyFilter) q.set('fy', fyFilter);
        api('GET', `/tenders?${q}`, null, token).then(x => setAllBids(x || [])).catch(() => {});
      }
    } catch (e) { setErr(e.message || 'Could not load tenders'); }
    finally { setLoading(false); }
  }, [token, statusFilter, firmFilter, fyFilter, search, canAccessPool]);

  useEffect(() => { const t = setTimeout(load, search ? 250 : 0); return () => clearTimeout(t); }, [load]);

  /**
   * One row per bid, not per stage.
   *
   * An EOI and the RFP that followed it are the same bid at two moments, and
   * listing them as two rows with one title read as a duplicate. A later stage
   * is folded under the one it came from whenever both are on screen; if a
   * filter shows only the later stage, it stands on its own.
   */
  // Active tenders only, unless a status is picked: a bid that was awarded, lost or dropped is finished work.
  const CLOSED = ['Awarded', 'Lost', 'Dropped'];
  const rows = useMemo(() => groupBids(tenders).filter(r => statusFilter || !CLOSED.includes(r.latest.status)), [tenders, statusFilter]);
  // Hooks all sit above the early return that shows an opened tender: below it, they would be skipped
  // on that render and React would crash with "fewer hooks than expected".
  const kpi = useMemo(() => tenderKpis(groupBids(allBids), todayUtcDay()), [allBids]);

  /**
   * Create the employer in master data and hand it back for selection.
   *
   * Added to the local list too, or the select it was just chosen in would not
   * have the option until the whole screen reloaded.
   */
  const addClient = async (c) => {
    const created = await api('POST', '/clients', clientToAPI(c), token);
    const norm = normClient(created);
    setClientList(list => [...list, norm].sort((a, b) =>
      String(a.shortName || '').localeCompare(String(b.shortName || ''))));
    toast(`${norm.shortName || norm.fullName} added to the client list.`);
    return norm;
  };

  /**
   * Hand the tender's choices to the report builder.
   *
   * Written where ReportsView reads it on mount rather than passed as props:
   * the two screens are separate lazy chunks and one is replacing the other, so
   * there is no shared render to pass through.
   */
  const prepareReport = (t, kind, bidder, familyId) => {
    const firms = (bidder?.firms || []);
    const lead = firms.find(f => f.role === 'Lead') || firms[0];
    putTenderContext({
      kind, tenderId: t.id, title: t.title,
      // The format picked on the Submit step. Without it the builder had to
      // guess from the stage, which was wrong for any client asking for one of
      // the other formats.
      familyId: familyId || defaultFamilyFor(kind),
      // The whole bidding entity, not one firm: a joint venture's EOI is built
      // from every member's experience with the lead named first, which is
      // exactly what the multi-firm report families already do.
      instituteId: lead?.institute_id || null,
      instituteIds: firms.map(f => f.institute_id),
      bidderName: bidder?.display_name || '',
      bidderId: bidder?.id || null,
      fy: t.fy || '',
      excludeRestricted: !!t.exclude_restricted,
      occupationNames: (t.occupations || []).map(o => o.name),
      cover: bidder?.settings?.cover || null,
    });
    setOpen(null);
    onGoToReports?.();
  };

  // Deletes every stage of the notice (EOI, RFP…); the people stay in the pool.
  const removeChain = async (root, chain) => {
    const ok = await confirmDialog({
      title: `Delete “${root.title}”?`,
      message: chain.length > 1
        ? `All ${chain.length} stages (${chain.map(s => s.stage).join(', ')}) and everyone proposed on them are deleted. The people themselves stay in the pool.`
        : 'The tender and everyone proposed on it are deleted. The people themselves stay in the pool.',
      confirmLabel: 'Delete', danger: true,
    });
    if (!ok) return;
    try {
      for (const s of [...chain].reverse()) await api('DELETE', `/tenders/${s.id}`, null, token);
      toast('Tender deleted.');
    } catch (e) { setErr(e.message); }
    load();
  };

  if (open) {
    return (
      <TenderWorkspace key={open} tenderId={open === 'new' ? null : open} startAt={startAt} bidderKey={bidderId} bidderTab={bidderTab}
        onOpenBidder={(tid, key, tab) => openAt(tid, null, key, tab)}
        clients={clientList} institutes={institutes} defaultFirmId={firmFilter} occupations={occupations} pool={pool} canAccessPool={canAccessPool} token={token}
        onBack={() => { closeTender(); load(); }} onOpen={openAt} onListChanged={load}
        onAddClient={addClient} onPrepareReport={prepareReport} />
    );
  }

  const filtered = !!(search || statusFilter || firmFilter || fyFilter);
  const pick = (status) => setStatusFilter(f => f === status ? '' : status);

  return (
    <div className="fade-in">
      {err && <ErrorBanner msg={err} onDismiss={() => setErr('')} />}
      <PageHeader title="Tenders" sub="Bids you are putting together — notice, team and documents, step by step"
        actions={<Btn className="btn btn-primary btn-sm" onClick={() => openAt('new')}><span className="material-icons-round">add</span>New tender</Btn>} />

      {!loading && kpi.total > 0 && (
        <div className="tw-kpis" role="group" aria-label="Tender figures">
          <KpiCard label="Being prepared" value={kpi.preparing} icon="edit_note" tone="periwinkle"
            footer={kpi.withoutDeadline > 0 ? `${kpi.withoutDeadline} with no deadline yet` : 'All have a deadline'}
            onClick={() => pick('Preparing')}/>
          <KpiCard label="Due in 14 days" value={kpi.soon} icon="schedule" tone={kpi.overdue > 0 ? 'error' : 'cream'}
            footer={kpi.overdue > 0 ? `${kpi.overdue} overdue`
              : kpi.next ? `Next: ${kpi.next.title.length > 26 ? kpi.next.title.slice(0, 25) + '…' : kpi.next.title} · ${kpi.next.days === 0 ? 'today' : `${kpi.next.days} day${kpi.next.days === 1 ? '' : 's'}`}`
              : 'Nothing due soon'}/>
          <KpiCard label="Waiting for a result" value={kpi.awaiting} icon="hourglass_top" tone="lilac"
            footer="Submitted or shortlisted" onClick={() => pick('Submitted')}/>
          <KpiCard label="Awarded" value={kpi.awarded} icon="emoji_events" tone="mint"
            footer={kpi.winRate == null ? 'No results yet' : `${kpi.winRate}% of decided bids · ${kpi.lost} lost`}
            onClick={() => pick('Awarded')}/>
        </div>
      )}

      <div role="tablist" aria-label="Tender views" style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        {[['notices', 'gavel', 'Notices', rows.length], ['bidders', 'groups', 'Bidders', rows.reduce((n, r) => n + (r.latest.bidders?.length || 0), 0)]].map(([id, icon, label, n]) => (
          <button key={id} type="button" role="tab" aria-selected={section === id} onClick={() => setSection(id)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, border: 'none', cursor: 'pointer', borderRadius: 'var(--radius-pill)',
              padding: '9px 18px', fontSize: 'var(--fs-body)', fontWeight: section === id ? 700 : 500, fontFamily: 'var(--font)',
              background: section === id ? 'var(--ink)' : 'var(--bg2)', color: section === id ? 'var(--on-ink)' : 'var(--text2)' }}>
            <span className="material-icons-round" style={{ fontSize: 17 }}>{icon}</span>{label}
            <span style={{ opacity: .7, fontWeight: 500 }}>{n}</span>
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <div className="search-wrap" style={{ flex: 1, minWidth: 220 }}>
          <span className="search-icon material-icons-round" style={{ fontSize: 16 }}>search</span>
          <input aria-label="Search by title or reference number…" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search by title or reference number…" />
        </div>
        {firms.length > 1 && (
          <Select className="form-input" style={{ width: 'auto', minWidth: 190 }} aria-label="Working as"
            title="Shows this firm’s bids; a new tender starts with it as the bidder"
            value={firmFilter} onChange={e => setFirmFilter(e.target.value)}>
            <option value="">All firms</option>
            {firms.map(i => <option key={i.id} value={i.id}>Working as {i.acronym || i.name}</option>)}
          </Select>
        )}
        <Select className="form-input" style={{ width: 'auto', minWidth: 130 }}
          value={fyFilter} onChange={e => setFyFilter(e.target.value)}>
          <option value="">Every FY</option>
          {FISCAL_YEARS.map(f => <option key={f} value={f}>{f}</option>)}
        </Select>
        <Select className="form-input" style={{ width: 'auto', minWidth: 150 }}
          value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">Active tenders</option>
          {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
        </Select>
        {(fyFilter || statusFilter) && (
          <Btn className="btn btn-ghost btn-sm"
            onClick={() => { setFyFilter(''); setStatusFilter(''); }}>Clear</Btn>
        )}
      </div>

      {!loading && rows.length > 0 && (firmFilter || fyFilter) && (
        <div style={{ fontSize:13, color: 'var(--text2)', marginBottom: 10 }}>
          {rows.length} bid{rows.length === 1 ? '' : 's'}
          {firmFilter ? ` by ${institutes.find(i => String(i.id) === String(firmFilter))?.acronym
            || institutes.find(i => String(i.id) === String(firmFilter))?.name}` : ''}
          {fyFilter ? ` in FY ${fyFilter}` : ''}.
        </div>
      )}

      {loading ? (
        <div className="tw-empty">Loading…</div>
      ) : rows.length === 0 ? (
        <EmptyState icon="gavel" title={filtered ? 'No bids match' : 'No tenders yet'}
          body="Start from the notice: record who is asking and by when, what team they want, which of your firms are bidding — then fill each bidder's team and build its documents."
          action={!filtered && (
            <Btn className="btn btn-primary btn-sm" onClick={() => openAt('new')}><span className="material-icons-round">add</span>Create the first tender</Btn>
          )} />
      ) : section === 'bidders' ? (
        // One section per tender: the notice once, with the firms working on it listed beneath.
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {rows.map(({ root, latest }) => {
            const bidders = latest.bidders || [];
            const slugs = bidderSlugs(bidders);
            return (
              <section key={root.id} className="card tw-table-card" aria-label={root.title}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 18px', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <button type="button" onClick={() => openAt(latest.id)}
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 600, fontSize: 14, color: 'var(--primary)', textAlign: 'left' }}>
                      {root.title}
                    </button>
                    <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                      {[root.client_full_name || root.client_name_manual, latest.reference_no || root.reference_no, latest.submission_date && `Due ${latest.submission_date}`].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <StatusBadge tone={STATUS_TONE[latest.status] || 'neutral'}>{latest.status}</StatusBadge>
                  <Btn className="btn btn-secondary btn-sm" onClick={() => openAt(latest.id, 3)}>
                    <span className="material-icons-round">person_add</span>Assign a firm</Btn>
                </div>
                {bidders.length === 0 ? (
                  <div style={{ padding: '10px 18px 16px', fontSize: 13, color: 'var(--text3)', borderTop: '1px solid var(--border)' }}>No firm assigned yet.</div>
                ) : (
                  <table className="tw-list-table">
                    <tbody>
                      {bidders.map(b => (
                        <tr key={b.id}>
                          <td style={{ fontWeight: 600, fontSize: 13, paddingLeft: 18 }}>{b.display_name || b.label}</td>
                          <td><StatusBadge tone={STATUS_TONE[b.status || latest.status] || 'neutral'}>{b.status || latest.status}</StatusBadge></td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap', paddingRight: 12 }}>
                            <Btn className="btn btn-ghost btn-sm" onClick={() => openAt(latest.id, null, slugs.get(b.id), 'team')}>Team</Btn>
                            <Btn className="btn btn-ghost btn-sm" onClick={() => openAt(latest.id, null, slugs.get(b.id), 'docs')}>Documents</Btn>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="card tw-table-card">
          <table className="tw-list-table">
            <thead><tr>
              <th scope="col">Tender</th><th scope="col">Bidders</th><th scope="col">Stage</th><th scope="col">Due</th><th scope="col">Status</th><th scope="col"></th>
            </tr></thead>
            <tbody>
              {rows.map(({ root, chain, latest }) => (
                <tr key={root.id}>
                  <td>
                    <button type="button" onClick={() => openAt(latest.id)}
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                        font: 'inherit', fontWeight: 600, fontSize: 13, color: 'var(--primary)', textAlign: 'left' }}>
                      {root.title}
                    </button>
                    <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                      {[root.client_full_name || root.client_name_manual, latest.reference_no || root.reference_no,
                        root.fy && `FY ${root.fy}`].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td style={{ fontSize: 12 }}>
                    {latest.bidders?.length
                      ? (() => {
                        const slugs = bidderSlugs(latest.bidders);
                        return latest.bidders.map((b, i) => (
                          <span key={b.id}>
                            {i > 0 && ' · '}
                            <button type="button" title={`Open ${b.display_name || b.label}’s work on this tender`}
                              onClick={() => openAt(latest.id, null, slugs.get(b.id), 'team')}
                              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: 'inherit', color: 'var(--primary)', textDecoration: 'underline', textDecorationColor: 'transparent' }}
                              onMouseEnter={e => { e.currentTarget.style.textDecorationColor = 'currentColor'; }}
                              onMouseLeave={e => { e.currentTarget.style.textDecorationColor = 'transparent'; }}>
                              {b.display_name || b.label}
                            </button>
                          </span>
                        ));
                      })()
                      : <span style={{ color: 'var(--text3)' }}>None yet</span>}
                    <div style={{ fontSize:12, color: 'var(--text3)' }}>
                      {latest.proposed_count || 0} proposed
                    </div>
                  </td>
                  <td>
                    <div className="tw-chain" style={{ marginTop: 0, flexWrap: 'nowrap' }}>
                      {chain.map((s, i) => (
                        <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          {i > 0 && <span style={{ color: 'var(--text3)', fontSize: 12 }}>→</span>}
                          <button type="button" className={`tw-stage${s.id === latest.id ? ' is-here' : ''}`}
                            style={{ cursor: 'pointer' }} onClick={() => openAt(s.id)}>{s.stage}</button>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize:12 }}>
                    {latest.submission_date || '—'}
                    {latest.submission_time && (
                      <div style={{ fontSize:12, color: 'var(--text3)' }}>{latest.submission_time}</div>
                    )}
                  </td>
                  <td><StatusBadge tone={STATUS_TONE[latest.status] || 'neutral'}>{latest.status}</StatusBadge></td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {/* The first stage, not the latest: a similar notice starts from
                        the beginning, with the whole line-up, not as an RFP carrying
                        only the bidders this one shortlisted. */}
                    <Btn className="btn btn-ghost btn-sm" title="Start a new tender from this one"
                      onClick={() => setCopyOf(root)}>Copy</Btn>
                    <Btn className="btn btn-ghost btn-sm" onClick={() => openAt(latest.id)}>Open</Btn>
                    {isSuper && (
                      <Btn className="btn btn-ghost btn-sm" title="Delete this tender" aria-label={`Delete ${root.title}`}
                        style={{ color: 'var(--danger, #c62828)' }} onClick={() => removeChain(root, chain)}>
                        <span className="material-icons-round" style={{ fontSize: 16 }}>delete_outline</span></Btn>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {copyOf && (
        <CopyTender tender={copyOf} token={token} onClose={() => setCopyOf(null)}
          onCopied={(id) => { setCopyOf(null); load(); toast('Copied. Add the new notice’s reference number and deadline.'); openAt(id, 1); }} />
      )}
    </div>
  );
}

export default TendersView;
export { STATUSES, STAGES, groupBids };
