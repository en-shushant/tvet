import { useState, useEffect, useMemo } from 'react';
import { getSession } from '../utils/auth.js';
import { api } from '../utils/api.js';
import { getCurrentFY } from '../constants/data.js';
import { fmt } from '../utils/format.js';
import { tenderKpis, todayUtcDay, parseDeadline, daysUntil, deadlineExpired } from './tenders/kpis.js';
import { groupBids } from './TendersView.jsx';
import { StatusBadge, EmptyState } from './ui/primitives.jsx';
import { STATUS_TONE } from './tenders/common.js';
import { Btn } from '../md.jsx';

/**
 * Tenders and shortlisting at a glance, under the registry figures: what is being bid for,
 * what is due next, and how many shortlists and contracts this fiscal year holds.
 * Each panel loads on its own and only appears for people who may open that area.
 */
export default function DashboardWork({ canTenders, canShortlist, onNavigate }) {
  const token = getSession()?.token;
  const [tenders, setTenders] = useState(null);
  const [lists, setLists] = useState(null);
  const fy = useMemo(() => getCurrentFY() || '', []);

  useEffect(() => {
    if (canTenders) api('GET', '/tenders', null, token).then(t => setTenders(t || [])).catch(() => setTenders([]));
    if (canShortlist) api('GET', '/shortlists', null, token).then(l => setLists(l || [])).catch(() => setLists([]));
  }, [canTenders, canShortlist, token]);

  const rows = useMemo(() => (tenders ? groupBids(tenders) : []), [tenders]);
  const kpi = useMemo(() => tenderKpis(rows, todayUtcDay()), [rows]);
  const today = todayUtcDay();
  const live = useMemo(() => rows
    .filter(r => !['Awarded', 'Lost', 'Dropped'].includes(r.latest.status))
    .map(r => { const at = parseDeadline(r.latest.submission_date); const days = at == null ? null : daysUntil(at, today); return { r, days, expired: deadlineExpired(days, r.latest.submission_time) }; })
    .sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999)), [rows, today]);
  const active = useMemo(() => live.slice(0, 5), [live]);
  // Open: still running and not past its deadline (a tender with no deadline set counts as open).
  const openCount = live.filter(x => !x.expired).length;

  const fyLists = useMemo(() => (lists || []).filter(s => !fy || s.fy === fy), [lists, fy]);
  const firms = new Set(fyLists.map(s => s.institute_id)).size;
  const amount = fyLists.reduce((n, s) => n + (Number(s.contract_amount) || 0), 0);

  if (!canTenders && !canShortlist) return null;
  const panelStyle = { display: 'grid', gap: 14, marginBottom: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' };

  return (
    <div style={panelStyle}>
      {canTenders && (
        <section className="frame">
          <div className="frame-head">
            <span className="material-icons-round" aria-hidden="true">gavel</span>
            Tenders
            <span className="frame-head-action"><Btn className="btn btn-ghost btn-sm" onClick={() => onNavigate('tenders')}>Open</Btn></span>
          </div>
          <div className="frame-body">
            {tenders == null ? <div style={{ color: 'var(--text3)', fontSize: 13 }}>Loading…</div> : rows.length === 0 ? (
              <EmptyState icon="gavel" title="No tenders yet" body="Bids you start will appear here with their deadlines."/>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10, marginBottom: 14 }}>
                  {[['Open', openCount], ['Preparing', kpi.preparing], ['Due in 14 days', kpi.soon], ['Awaiting result', kpi.awaiting], ['Awarded', kpi.awarded]].map(([l, v]) => (
                    <div key={l}>
                      <div style={{ fontSize: 26, fontWeight: 600, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
                      <div style={{ fontSize: 12, color: 'var(--text3)' }}>{l}</div>
                    </div>
                  ))}
                </div>
                {kpi.overdue > 0 && <div style={{ fontSize: 12.5, color: 'var(--error)', marginBottom: 8 }}>{kpi.overdue} expired and still preparing</div>}
                <div style={{ borderTop: '1px solid var(--border)' }}>
                  {active.map(({ r, days, expired }) => (
                    <div key={r.root.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                      <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>{r.root.title}</div>
                      <span style={{ fontSize: 12, color: days != null && (days < 0 || expired) ? 'var(--error)' : 'var(--text3)', whiteSpace: 'nowrap' }}>
                        {days == null ? 'No deadline' : expired ? 'Expired' : days === 0 ? 'Today' : `${days}d left`}
                      </span>
                      <StatusBadge tone={STATUS_TONE[r.latest.status] || 'neutral'}>{r.latest.status}</StatusBadge>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>
      )}
      {canShortlist && (
        <section className="frame">
          <div className="frame-head">
            <span className="material-icons-round" aria-hidden="true">playlist_add_check</span>
            Shortlisting{fy ? ` · FY ${fy}` : ''}
            <span className="frame-head-action"><Btn className="btn btn-ghost btn-sm" onClick={() => onNavigate('shortlisting')}>Open</Btn></span>
          </div>
          <div className="frame-body">
            {lists == null ? <div style={{ color: 'var(--text3)', fontSize: 13 }}>Loading…</div> : fyLists.length === 0 ? (
              <EmptyState icon="playlist_add_check" title="No shortlists this year" body="Shortlists recorded for the current fiscal year are counted here."/>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                {[['Shortlists', fmt(fyLists.length)], ['Firms shortlisted', fmt(firms)], ['Contract value', amount ? `रू ${amount.toLocaleString('en-IN')}` : '—']].map(([l, v]) => (
                  <div key={l}>
                    <div style={{ fontSize: 24, fontWeight: 600, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
                    <div style={{ fontSize: 12, color: 'var(--text3)' }}>{l}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
