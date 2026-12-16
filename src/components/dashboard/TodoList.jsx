import { useEffect, useMemo, useState } from 'react';
import { api } from '../../utils/api.js';
import { getSession } from '../../utils/auth.js';
import { go } from '../../utils/route.js';
import { groupBids } from '../TendersView.jsx';
import { todayUtcDay, parseDeadline, daysUntil, deadlineExpired } from '../tenders/kpis.js';
import { fileStatus, expiryText } from '../../utils/fileStatus.js';
import { Button } from '../ui/kit.jsx';
import { EmptyState } from '../ui/primitives.jsx';

const SOON = 14;                         // days before a tender's deadline that it counts as due soon
const RANK = { bad: 0, warn: 1, info: 2 };
const TONE = { bad: 'var(--error)', warn: 'var(--warning)', info: 'var(--text3)' };

/** What needs doing today, most urgent first: tenders closing or past due, expiring files, checklist lines still open. */
export function buildTodo({ tenders = [], openItems = [], files = [], today = todayUtcDay() }) {
  const out = [];
  for (const r of groupBids(tenders)) {
    if (['Awarded', 'Lost', 'Dropped'].includes(r.latest.status)) continue;
    const at = parseDeadline(r.latest.submission_date);
    if (at == null) continue;
    const days = daysUntil(at, today);
    const expired = deadlineExpired(days, r.latest.submission_time);
    const preparing = r.latest.status === 'Preparing';
    if (expired && preparing) out.push({ key: `t${r.root.id}`, tone: 'bad', icon: 'gavel', text: r.root.title, meta: 'Deadline passed, still preparing', tender: r.root.id });
    else if (!expired && days <= SOON && preparing) out.push({ key: `t${r.root.id}`, tone: days <= 3 ? 'bad' : 'warn', icon: 'gavel', text: r.root.title,
      meta: days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}`, tender: r.root.id, order: days });
  }
  for (const f of files) {
    const s = fileStatus(f.expiry_date);
    if (s !== 'expired' && s !== 'expiring') continue;
    out.push({ key: `f${f.id}`, tone: s === 'expired' ? 'bad' : 'warn', icon: 'draft', text: `${f.acronym || f.institute_name}: ${f.file_name}`, meta: expiryText(f.expiry_date), institute: f.institute_id });
  }
  for (const o of openItems) {
    out.push({ key: `o${o.tender_id}`, tone: 'info', icon: 'checklist', text: o.title,
      meta: `${o.open} mandatory checklist line${o.open === 1 ? '' : 's'} still open`, tender: o.tender_id });
  }
  return out.sort((a, b) => RANK[a.tone] - RANK[b.tone] || (a.order ?? 99) - (b.order ?? 99));
}

export default function TodoList({ canTenders, files, institutes, onNavigate }) {
  const [tenders, setTenders] = useState(canTenders ? null : []);
  const [openItems, setOpenItems] = useState([]);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!canTenders) return;
    const token = getSession()?.token;
    api('GET', '/tenders', null, token).then(t => setTenders(t || [])).catch(() => setTenders([]));
    api('GET', '/tenders/open-items', null, token).then(r => setOpenItems(r?.items || [])).catch(() => {});
  }, [canTenders]);
  const items = useMemo(() => buildTodo({ tenders: tenders || [], openItems, files }), [tenders, openItems, files]);
  const shown = all ? items : items.slice(0, 7);
  const open = (it) => {
    if (it.tender) { go(`tenders/${it.tender}`); onNavigate('tenders'); }
    else if (it.institute) { const inst = institutes.find(i => i.id === it.institute); if (inst) onNavigate('detail', inst, 'files'); }
  };
  return (
    <section className="k-panel" style={{ marginBottom: 16 }} aria-label="To do">
      <header className="k-panel-head">
        <div className="k-panel-titles"><h2 className="k-panel-title">To do</h2>
          <div className="k-panel-sub">{tenders == null ? 'Loading…' : items.length ? `${items.length} thing${items.length === 1 ? '' : 's'} need you, most urgent first` : 'Nothing is waiting on you'}</div></div>
      </header>
      <div className="k-panel-body" style={{ paddingTop: 8 }}>
        {tenders != null && !items.length && <EmptyState icon="task_alt" title="All clear" body="No tender is close to its deadline, no file is expiring, and no checklist line is open." />}
        {shown.map(it => (
          <button key={it.key} type="button" onClick={() => open(it)}
            style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '9px 6px', background: 'none', border: 0, borderBottom: '1px solid var(--border)', cursor: 'pointer', textAlign: 'left', font: 'inherit', color: 'var(--text)' }}>
            <span className="material-icons-round" aria-hidden="true" style={{ fontSize: 20, color: TONE[it.tone] }}>{it.icon}</span>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500, fontSize: 13 }}>{it.text}</span>
            <span style={{ fontSize: 12.5, color: TONE[it.tone], fontWeight: it.tone === 'info' ? 400 : 600, whiteSpace: 'nowrap' }}>{it.meta}</span>
          </button>
        ))}
        {items.length > 7 && <div style={{ textAlign: 'center', paddingTop: 8 }}><Button kind="quiet" size="sm" onClick={() => setAll(a => !a)}>{all ? 'Show less' : `Show all ${items.length}`}</Button></div>}
      </div>
    </section>
  );
}
