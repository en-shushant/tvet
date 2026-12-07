import { useState, useEffect, useMemo } from 'react';
import { useCachedLogo } from '../utils/logoCache.js';
import Pagination from './ui/Pagination.jsx';
import { Btn } from '../md.jsx';
import { usePagination } from '../utils/hooks.js';
import { useRemembered, useRestoreScroll, rememberScroll } from '../utils/listMemory.js';
import { exportToCSV } from '../utils/export.js';
import { fmt, daysUntilRenewal } from '../utils/format.js';
import { PageHeader, StatusBadge, EmptyState, InstituteAvatar } from './ui/primitives.jsx';
import { pressable } from '../utils/a11y';

const VIEW_KEY = 'tvettrack_institutes_view';

const STATUS_TONE = {
  'Active': 'success',
  'Pending Renewal': 'warning',
  'Expired': 'error',
};

function RenewalNote({ renewalDue }) {
  const days = daysUntilRenewal(renewalDue);
  if (days == null) {
    return <span style={{fontSize:'var(--fs-meta)', color:'var(--text3)'}}>Renewal date not set</span>;
  }
  const overdue = days < 0;
  return (
    <span style={{fontSize:'var(--fs-meta)', color: overdue ? 'var(--error)' : days <= 60 ? 'var(--warning)' : 'var(--text3)'}}>
      {overdue ? `Renewal overdue by ${Math.abs(days)} days` : `Renewal in ${days} days`}
    </span>
  );
}

/** Logo where the institute has one, its own initials where it does not. */
function InstLogo({ inst, size = 42 }) {
  const src = useCachedLogo(inst.logo);
  // fallbackSrc is the raw URL: the cache layer may hand back an object URL that
  // is stale or unreadable, and the original usually still loads.
  return <InstituteAvatar src={src} fallbackSrc={inst.logo}
    name={inst.name} acronym={inst.acronym} size={size}/>;
}

/* ── Card ────────────────────────────────────────────────────────────────── */

function InstituteCard({ inst, onSelect, showStats }) {
  return (
    // Hover lives in .hover-lift. It was inline, and its hover shadow was a
    // second boxShadow key that overwrote the card's frame on every render.
    <div onClick={() => onSelect(inst)}
      role="button" tabIndex={0} className="card hover-lift"
      onKeyDown={e => { if (e.key === 'Enter') onSelect(inst); }}
      style={{padding:'18px 20px'}}>

      <div style={{display:'flex', alignItems:'flex-start', gap:12, marginBottom:14}}>
        <InstLogo inst={inst}/>
        <div style={{flex:1, minWidth:0}}>
          <div style={{fontSize:'var(--fs-card)', fontWeight:700, lineHeight:1.3, color:'var(--text)'}}>
            {inst.name}
          </div>
          <div style={{display:'flex', alignItems:'center', gap:8, marginTop:6, flexWrap:'wrap'}}>
            {inst.acronym && (
              <span style={{fontSize:'var(--fs-meta)', fontWeight:700, color:'var(--text3)'}}>{inst.acronym}</span>
            )}
            <StatusBadge tone={STATUS_TONE[inst.status] || 'neutral'}>{inst.status}</StatusBadge>
          </div>
        </div>
      </div>

      <div style={{fontSize:'var(--fs-meta)', color:'var(--text3)', lineHeight:1.7, marginBottom:showStats ? 14 : 10}}>
        <div style={{overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>{inst.address || '—'}</div>
        <div>Reg. {inst.regNo || '—'}</div>
      </div>

      {showStats && (
        <div style={{display:'flex', gap:18, paddingTop:14, borderTop:'1px solid var(--border)'}}>
          {[
            ['Trainees', fmt(inst.totalTrainees)],
            ['Clients', inst.totalClients || 0],
            ['Programs', inst.totalAffPrograms || 0],
          ].map(([label, value]) => (
            <div key={label} style={{minWidth:0}}>
              <div style={{fontSize:16, fontWeight:700, color:'var(--text)', letterSpacing:'-0.02em'}}>{value}</div>
              <div style={{fontSize:12, color:'var(--text3)', marginTop:1}}>{label}</div>
            </div>
          ))}
          <div style={{marginLeft:'auto', alignSelf:'flex-end', textAlign:'right'}}>
            <RenewalNote renewalDue={inst.renewalDue}/>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Table ───────────────────────────────────────────────────────────────── */

function InstituteTable({ rows, onSelect, showStats, selected, onToggle, onToggleAll }) {
  const TH = { textAlign:'left', fontSize:12, fontWeight:700, letterSpacing:'.4px',
    textTransform:'uppercase', color:'var(--text3)', padding:'10px 12px', whiteSpace:'nowrap' };
  const TD = { padding:'11px 12px', fontSize:'var(--fs-body)', color:'var(--text2)',
    borderTop:'1px solid var(--border)' };
  return (
    <div style={{background:'var(--surface)', border:'.5px solid var(--border)', borderRadius:'var(--radius-lg)', boxShadow:'var(--card-frame)', margin:5, overflow:'hidden'}}>
      <div style={{overflowX:'auto'}}>
        <table className="data-table" style={{width:'100%', borderCollapse:'collapse', minWidth:720}}>
          <thead>
            <tr>
              {onToggle && (
                <th scope="col" style={{...TH, width:36, paddingRight:0}}>
                  <input type="checkbox" aria-label="Select all on this page"
                    checked={rows.length > 0 && rows.every(r => selected.has(r.id))}
                    // Indeterminate cannot be expressed as an attribute.
                    ref={el => { if (el) el.indeterminate =
                      rows.some(r => selected.has(r.id)) && !rows.every(r => selected.has(r.id)); }}
                    onChange={() => onToggleAll(rows)}/>
                </th>
              )}
              <th scope="col" style={TH}>Institute</th>
              <th scope="col" style={TH}>Status</th>
              {showStats && <th scope="col" style={{...TH, textAlign:'right'}}>Trainees</th>}
              {showStats && <th scope="col" style={{...TH, textAlign:'right'}}>Clients</th>}
              {showStats && <th scope="col" style={{...TH, textAlign:'right'}}>Programs</th>}
              <th scope="col" style={TH}>Renewal</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(inst => (
              <tr key={inst.id} {...pressable(() => onSelect(inst), 'link')} style={{cursor:'pointer'}}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--bg2)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                {onToggle && (
                  // stopPropagation so ticking a row does not also open it.
                  <td style={{...TD, paddingRight:0}} onClick={e => e.stopPropagation()}>
                    <input type="checkbox" checked={selected.has(inst.id)}
                      aria-label={`Select ${inst.name}`}
                      onChange={() => onToggle(inst.id)}/>
                  </td>
                )}
                <td style={TD}>
                  <div style={{display:'flex', alignItems:'center', gap:10}}>
                    <InstLogo inst={inst} size={30}/>
                    <div style={{minWidth:0}}>
                      <div style={{fontWeight:600, color:'var(--text)', overflow:'hidden',
                        textOverflow:'ellipsis', whiteSpace:'nowrap', maxWidth:340}}>{inst.name}</div>
                      <div style={{fontSize:12, color:'var(--text3)'}}>
                        {[inst.acronym, inst.regNo && `Reg. ${inst.regNo}`].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  </div>
                </td>
                <td style={TD}><StatusBadge tone={STATUS_TONE[inst.status] || 'neutral'}>{inst.status}</StatusBadge></td>
                {showStats && <td style={{...TD, textAlign:'right', fontVariantNumeric:'tabular-nums'}}>{fmt(inst.totalTrainees)}</td>}
                {showStats && <td style={{...TD, textAlign:'right', fontVariantNumeric:'tabular-nums'}}>{inst.totalClients || 0}</td>}
                {showStats && <td style={{...TD, textAlign:'right', fontVariantNumeric:'tabular-nums'}}>{inst.totalAffPrograms || 0}</td>}
                <td style={TD}><RenewalNote renewalDue={inst.renewalDue}/></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── List ────────────────────────────────────────────────────────────────── */

function InstituteList({ institutes, onSelect, onAdd, initialSearch = '', isShortlistOnly = false }) {
  const [search, setSearch] = useRemembered('institutes.search', initialSearch);
  const [statusFilter, setStatusFilter] = useRemembered('institutes.status', 'All');
  useRestoreScroll('institutes', institutes.length > 0);
  const openInstitute = (inst) => { rememberScroll('institutes'); onSelect(inst); };
  // Remembered, because browsing and administrative work want different views.
  const [view, setView] = useState(() => {
    try { return localStorage.getItem(VIEW_KEY) || 'cards'; } catch { return 'cards'; }
  });
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch {} }, [view]);

  useEffect(() => { if (initialSearch) setSearch(initialSearch); }, [initialSearch]);

  /**
   * Bulk selection, table view only — picking rows out of a card grid is
   * awkward, and this is administrative work, which is what the table is for.
   *
   * Selection is by id and survives paging and filtering, so you can tick a few
   * on page one, search for another, and still export all of them. It is
   * cleared explicitly rather than silently on filter change, because silently
   * dropping a selection someone spent a minute building is worse than an
   * unexpected count.
   */
  const [selected, setSelected] = useState(() => new Set());
  const toggle = (id) => setSelected(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const toggleAll = (rows) => setSelected(prev => {
    const next = new Set(prev);
    const allOn = rows.every(r => next.has(r.id));
    rows.forEach(r => allOn ? next.delete(r.id) : next.add(r.id));
    return next;
  });
  // Everything ticked, whether or not the current filter still shows it:
  // filtering is how you find rows to tick, not a constraint on ones already
  // ticked, so narrowing the search must not quietly shrink the export.
  const selectedRows = useMemo(
    () => institutes.filter(i => selected.has(i.id)), [institutes, selected]);

  const exportSelected = () => {
    exportToCSV(selectedRows.map(i => ({
      Name: i.name,
      Acronym: i.acronym || '',
      'Registration no': i.regNo || '',
      PAN: i.pan || '',
      Type: i.type || '',
      Status: i.status || '',
      Address: i.address || '',
      'Contact person': i.contactPerson || '',
      Phone: i.phone || i.mobile || '',
      Email: i.email || '',
      'Renewal due (BS)': i.renewalDue || '',
      Trainees: i.totalTrainees || 0,
      Clients: i.totalClients || 0,
      Programs: i.totalAffPrograms || 0,
    })), `institutes-${selectedRows.length}.csv`);
  };

  // Matching is unchanged: name, registration number, acronym, PAN.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return institutes.filter(i => {
      const matchSearch = !q ||
        i.name.toLowerCase().includes(q) ||
        (i.regNo || '').toLowerCase().includes(q) ||
        (i.acronym && i.acronym.toLowerCase().includes(q)) ||
        (i.pan && i.pan.includes(search.trim()));
      return matchSearch && (statusFilter === 'All' || i.status === statusFilter);
    });
  }, [institutes, search, statusFilter]);

  // Ticked but filtered out of view. Worth saying, because otherwise the bar
  // reads "5 selected" above four rows and looks broken.
  const hiddenCount = useMemo(
    () => selectedRows.filter(i => !filtered.some(f => f.id === i.id)).length,
    [selectedRows, filtered]);

  const { paged, page, setPage, totalPages, total, start, end } = usePagination(filtered, view === 'table' ? 25 : 12);
  const showStats = !isShortlistOnly;

  const counts = useMemo(() => ({
    All: institutes.length,
    'Active': institutes.filter(i => i.status === 'Active').length,
    'Pending Renewal': institutes.filter(i => i.status === 'Pending Renewal').length,
    'Expired': institutes.filter(i => i.status === 'Expired').length,
  }), [institutes]);

  return (
    <div className="fade-in">
      <PageHeader
        title="Institutes"
        sub={`${filtered.length} of ${institutes.length}`}
        actions={onAdd && (
          <Btn className="btn btn-primary" onClick={onAdd}>
            <span className="material-icons-round" style={{fontSize:16}}>add</span> Add institute
          </Btn>
        )}
      />

      <div style={{display:'flex', gap:12, flexWrap:'wrap', alignItems:'center', marginBottom:18}}>
        <div className="search-wrap" style={{flex:1, minWidth:240, maxWidth:420}}>
          <span className="material-icons-round search-icon" style={{fontSize:18}}>search</span>
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search name, acronym, registration or PAN…"
            aria-label="Search institutes"/>
        </div>

        <div style={{display:'flex', gap:6, flexWrap:'wrap'}}>
          {['All','Active','Pending Renewal','Expired'].map(sf => {
            const active = statusFilter === sf;
            return (
              <button key={sf} onClick={() => { setStatusFilter(sf); setPage(1); }}
                style={{display:'inline-flex', alignItems:'center', gap:6, border:'none',
                  background: active ? 'var(--ink)' : 'var(--bg2)',
                  color: active ? 'var(--on-ink)' : 'var(--text2)',
                  borderRadius:'var(--radius-pill)', padding:'7px 14px',
                  fontSize:'var(--fs-body)', fontWeight: active ? 700 : 500,
                  fontFamily:'var(--font)', cursor:'pointer', transition:'background .16s'}}>
                {sf}
                <span style={{fontSize:12, opacity:.6}}>{counts[sf]}</span>
              </button>
            );
          })}
        </div>

        <div style={{display:'flex', background:'var(--bg2)', borderRadius:'var(--radius-pill)', padding:3, marginLeft:'auto'}}>
          {[['cards','grid_view','Cards'], ['table','view_list','Table']].map(([id, icon, label]) => (
            <button key={id} onClick={() => { setView(id); setPage(1); }}
              aria-label={`${label} view`} aria-pressed={view === id} title={`${label} view`}
              style={{display:'flex', alignItems:'center', gap:6, border:'none', cursor:'pointer',
                background: view === id ? 'var(--canvas-card)' : 'transparent',
                color: view === id ? 'var(--text)' : 'var(--text3)',
                borderRadius:'var(--radius-pill)', padding:'6px 13px',
                fontSize:'var(--fs-meta)', fontWeight:600, fontFamily:'var(--font)',
                boxShadow: view === id ? 'var(--shadow-flat)' : 'none', transition:'background .14s'}}>
              <span className="material-icons-round" style={{fontSize:16}}>{icon}</span>{label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div style={{background:'var(--surface)', border:'.5px solid var(--border)', borderRadius:'var(--radius-lg)', boxShadow:'var(--card-frame)', margin:5}}>
          <EmptyState icon="account_balance"
            title={search || statusFilter !== 'All' ? 'No institutes match' : 'No institutes yet'}
            body={search || statusFilter !== 'All'
              ? 'Try a different search term, or clear the status filter.'
              : 'Institutes you add will be listed here.'}
            action={search || statusFilter !== 'All'
              ? <Btn className="btn btn-secondary btn-sm"
                  onClick={() => { setSearch(''); setStatusFilter('All'); }}>Clear filters</Btn>
              : onAdd && <Btn className="btn btn-primary btn-sm" onClick={onAdd}>Add institute</Btn>}/>
        </div>
      ) : (
        <>
          {view === 'cards' ? (
            <div style={{display:'grid', gap:14, gridTemplateColumns:'repeat(auto-fill, minmax(330px, 1fr))'}}>
              {paged.map(inst => (
                <InstituteCard key={inst.id} inst={inst} onSelect={openInstitute} showStats={showStats}/>
              ))}
            </div>
          ) : (
            <>
              {selected.size > 0 && (
                <div className="bulk-bar" role="region" aria-label="Selected institutes">
                  <span className="bulk-count">
                    {selected.size} selected
                    {hiddenCount > 0 && (
                      <span className="bulk-note"> · {hiddenCount} hidden by the current filters</span>
                    )}
                  </span>
                  <Btn className="btn btn-secondary btn-sm" onClick={exportSelected}
                    disabled={selectedRows.length === 0}>Export CSV</Btn>
                  <Btn className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>Clear</Btn>
                </div>
              )}
              <InstituteTable rows={paged} onSelect={openInstitute} showStats={showStats}
                selected={selected} onToggle={toggle} onToggleAll={toggleAll}/>
            </>
          )}
          <Pagination page={page} setPage={setPage} totalPages={totalPages}
            total={total} start={start} end={end} label="institutes"/>
        </>
      )}
    </div>
  );
}

export default InstituteList;
