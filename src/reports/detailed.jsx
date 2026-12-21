import { Fragment } from 'react';
import { formatBs } from '../utils/dateStyle.js';
import { esc, fyYear, occLetterName, deliver } from './helpers.js';
import {
  Document, Packer, Table, TableRow, TableCell, Paragraph, TextRun,
  WidthType, AlignmentType, VerticalAlign, HeadingLevel, BorderStyle,
} from 'docx';
import { saveAs } from 'file-saver';

// ── Helpers ──────────────────────────────────────────────────────────────────

const fmt = (n) => n != null && n !== '' ? Number(n).toLocaleString('en-IN') : '—';
/**
 * Contract dates are kept in BS ("2081/01/21"). Reading them with Date treated them as a year 2081 AD date and
 * printed "21 Jan 2081"; a BS date is shown in the style chosen on the Reports screen (see utils/dateStyle.js).
 */
export const fmtDate = (d) => {
  if (!d) return '—';
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(String(d).trim());
  if (m && +m[1] >= 2040 && +m[2] >= 1 && +m[2] <= 12) return formatBs(+m[1], +m[2], +m[3]) || formatBs(+m[1], +m[2], +m[3], 'bs-name');
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(d).trim())) return String(d);   // free text is shown as typed
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

function getClientName(exp, clients) {
  if (exp.manualClient) return exp.clientName || '—';
  const c = (clients || []).find(c => String(c.id) === String(exp.clientId));
  // A report names the client in full; the short name is only a fallback for a record that has none.
  return c?.fullName || c?.shortName || exp.clientName || '—';
}

/**
 * The assignments in the order the report prints them: as given (by fiscal year), or by client —
 * every assignment of one client together under its name, clients A–Z, so a client with work in
 * several years reads as one block. `headingFor(exp)` is the group's details on the first
 * assignment of each group, and nothing on the rest.
 */
export function arrangeExps(exps, clients, groupBy) {
  if (groupBy !== 'client') return { list: exps, headingFor: () => null };
  const groups = new Map();
  for (const e of exps) {
    const name = getClientName(e, clients);
    const key = String(name).trim().toLowerCase();
    if (!groups.has(key)) groups.set(key, { name, type: getClientType(e, clients), exps: [] });
    groups.get(key).exps.push(e);
  }
  const ordered = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  const info = new Map();
  for (const g of ordered) {
    const fys = g.exps.map(e => e.fy).filter(Boolean).sort();
    g.fyLabel = fys.length ? (fys[0] === fys[fys.length - 1] ? `FY ${fys[0]}` : `FY ${fys[0]} – ${fys[fys.length - 1]}`) : '';
    g.trainees = g.exps.reduce((n, e) => n + (e.occupations || []).reduce((m, o) => m + (parseInt(o.trainees) || 0), 0), 0);
    info.set(g.exps[0], g);
  }
  return { list: ordered.flatMap(g => g.exps), headingFor: (e) => info.get(e) || null };
}
/** "Funding type · 3 assignments · FY 2078/79 – 2080/81 · 240 trainees" */
export const clientGroupLine = (g) => [
  g.type && g.type !== '—' ? g.type : '', `${g.exps.length} assignment${g.exps.length === 1 ? '' : 's'}`,
  g.fyLabel, g.trainees ? `${g.trainees} trainees` : '',
].filter(Boolean).join(' · ');
function getClientType(exp, clients) {
  if (exp.manualClient) return '—';
  const c = (clients || []).find(c => String(c.id) === String(exp.clientId));
  return c?.type || '—';
}
/**
 * What this report prints for an occupation: the client's own wording from the
 * assignment letter, with the master occupation's level appended when it is
 * known. Reads "Building Electrician (Level 2)" rather than "Electrician",
 * which is what the attached evidence actually says.
 */
function getOccName(occ, occupations) {
  const label = occLetterName(occ, occupations);
  const master = occupations?.length && occ.ctevtOccupationId
    ? occupations.find(o => String(o.id) === String(occ.ctevtOccupationId))
    : null;
  if (!label) return '—';
  return `${label}${master?.level ? ` (${master.level})` : ''}`;
}
function locationStr(occ) {
  return (occ.locations || []).map(l => [l.district, l.province].filter(Boolean).join(', ')).filter(Boolean).join('; ') || '—';
}

// Build NSTB lookup: { occNameLower: { fyYear: { applied, appeared, pass } } }
function buildNSTBLookup(fullInst) {
  const lookup = {};
  for (const n of (fullInst?.nstb || [])) {
    const key = (n.occupation || '').toLowerCase().trim();
    const yr = fyYear(n.fy);
    if (!lookup[key]) lookup[key] = {};
    if (!lookup[key][yr]) lookup[key][yr] = { applied: 0, appeared: 0, pass: 0 };
    lookup[key][yr].applied  += parseInt(n.applied)  || 0;
    lookup[key][yr].appeared += parseInt(n.appeared) || 0;
    lookup[key][yr].pass     += parseInt(n.pass)     || 0;
  }
  return lookup;
}

function nstbForOcc(lookup, occName, fy) {
  const key = (occName || '').toLowerCase().trim();
  return (lookup[key] || {})[fyYear(fy)] || null;
}

// ── Screen component ─────────────────────────────────────────────────────────

const TH = { color:'#111', background:'#dce6f1', padding:'6px 10px', border:'1px solid #aab8c8', fontWeight:600, fontSize:11, textAlign:'center', verticalAlign:'middle' };
const TD = { padding:'6px 10px', border:'1px solid #c0c8d0', fontSize:11, verticalAlign:'top' };
const TDN = { ...TD, textAlign:'right' };
const TBL = { width:'100%', borderCollapse:'collapse', marginBottom:0 };
const CARD = { border:'1px solid #c8d4e0', borderRadius:6, marginBottom:16, overflow:'hidden' };
const CARD_HDR = { background:'#eef3fb', padding:'10px 14px', borderBottom:'1px solid #c8d4e0', display:'flex', gap:16, alignItems:'baseline', flexWrap:'wrap' };

function buildSummary(activeExps, clients, occupations) {
  const uniqueClients = new Map(); // name → type
  const uniqueAgencyTypes = new Set();
  const uniqueTrainingTypes = new Set();
  const uniqueOccs = new Map(); // name → total trainees
  const districts = new Set();
  const provinces = new Set();
  const fys = new Set();
  let totalTrainees = 0, totalEmployed = 0, totalContractValue = 0;
  let stProvisioned = 0, stAppeared = 0, stPass = 0;
  let gesiCount = 0, residentialCount = 0, jvCount = 0;
  let hasContractValue = false;

  for (const exp of activeExps) {
    const cName = getClientName(exp, clients);
    const cType = getClientType(exp, clients);
    if (cName && cName !== '—') uniqueClients.set(cName, cType);
    if (cType && cType !== '—') uniqueAgencyTypes.add(cType);
    if (exp.trainingType) uniqueTrainingTypes.add(exp.trainingType);
    if (exp.fy) fys.add(exp.fy);
    if (exp.isGesi) gesiCount++;
    if (exp.isResidential) residentialCount++;
    if (exp.isJV) jvCount++;
    if (exp.contractValue) { totalContractValue += parseFloat(exp.contractValue) || 0; hasContractValue = true; }

    for (const occ of (exp.occupations || [])) {
      const oName = getOccName(occ, occupations);
      const t = parseInt(occ.trainees) || 0;
      totalTrainees += t;
      const empPct = parseFloat(occ.employmentActual) || 0;
      if (t && empPct) totalEmployed += Math.round(t * empPct / 100);
      if (occ.skillTestProvisioned) stProvisioned += t;
      stAppeared += parseInt(occ.skillTestAppeared) || 0;
      stPass     += parseInt(occ.skillTestPass)     || 0;
      uniqueOccs.set(oName, (uniqueOccs.get(oName) || 0) + t);
      for (const loc of (occ.locations || [])) {
        if (loc.district) districts.add(loc.district);
        if (loc.province) provinces.add(loc.province);
      }
    }
  }

  const sortedFYs = [...fys].sort();
  const fyRange = sortedFYs.length > 1
    ? `${sortedFYs[0]} – ${sortedFYs[sortedFYs.length-1]}`
    : sortedFYs[0] || '—';

  return {
    uniqueClients, uniqueAgencyTypes, uniqueTrainingTypes, uniqueOccs,
    districts, provinces, fys: sortedFYs, fyRange,
    totalTrainees, totalEmployed, totalContractValue, hasContractValue,
    stProvisioned, stAppeared, stPass,
    gesiCount, residentialCount, jvCount,
  };
}

function SummarySection({ summary, expCount }) {
  const S   = { border:'1px solid #b8cde0', borderRadius:8, marginBottom:16, background:'#f0f5fc', overflow:'hidden' };
  const HDR = { background:'#1a4a7a', color:'#fff', padding:'8px 16px', fontSize:12, fontWeight:700, letterSpacing:'0.04em' };
  const PAD = { padding:'12px 16px' };
  const LBL = { fontSize:9.5, fontWeight:700, color:'#5a7a9a', textTransform:'uppercase', letterSpacing:'0.06em', marginBottom:2 };
  const VAL = { fontSize:20, fontWeight:700, color:'#1a4a7a', lineHeight:1.1 };
  const SUB = { fontSize:10, color:'#5a7a9a', marginTop:1 };
  const DIVIDER = { borderTop:'1px solid #d0dcea', margin:'10px 0' };
  const TAG = { display:'inline-block', fontSize:10, padding:'1px 7px', borderRadius:3, margin:'1px 3px 1px 0' };

  const kpis = [
    { label:'Total Assignments', value: expCount, sub: `FY: ${summary.fyRange}` },
    { label:'Total Trainees', value: summary.totalTrainees || '—', sub:'across all occupations' },
    { label:'Total Employed', value: summary.totalEmployed || '—', sub:'estimated from emp. %' },
    { label:'Unique Clients', value: summary.uniqueClients.size },
    { label:'Unique Occupations', value: summary.uniqueOccs.size },
    { label:'Districts Covered', value: summary.districts.size || '—' },
    { label:'Provinces Covered', value: summary.provinces.size || '—' },
    { label:'ST Provisioned', value: summary.stProvisioned || '—', sub:'trainees eligible' },
    { label:'ST Appeared', value: summary.stAppeared || '—' },
    { label:'ST Passed', value: summary.stPass || '—' },
    ...(summary.stAppeared > 0 ? [{ label:'ST Pass Rate', value: `${Math.round(summary.stPass/summary.stAppeared*100)}%` }] : []),
  ];

  return (
    <div style={S}>
      <div style={HDR}>Portfolio Summary</div>
      <div style={PAD}>
        {/* KPI grid */}
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(140px, 1fr))', gap:'10px 16px', marginBottom:10 }}>
          {kpis.map(({ label, value, sub, wide }) => (
            <div key={label} style={wide ? { gridColumn:'span 2' } : {}}>
              <div style={LBL}>{label}</div>
              <div style={{ ...VAL, fontSize: wide ? 15 : 20 }}>{value}</div>
              {sub && <div style={SUB}>{sub}</div>}
            </div>
          ))}
        </div>

        {/* Flags row */}
        {(summary.gesiCount > 0 || summary.residentialCount > 0 || summary.jvCount > 0) && (
          <>
            <div style={DIVIDER}/>
            <div>
              <span style={LBL}>Assignment Flags  </span>
              {summary.gesiCount > 0    && <span style={{...TAG, background:'#fce4ec', color:'#880e4f'}}>{summary.gesiCount} GESI</span>}
              {summary.residentialCount > 0 && <span style={{...TAG, background:'#fff3e0', color:'#e65100'}}>{summary.residentialCount} Residential</span>}
              {summary.jvCount > 0      && <span style={{...TAG, background:'#f3e5f5', color:'#6a1b9a'}}>{summary.jvCount} JV</span>}
            </div>
          </>
        )}

        {/* Training types */}
        {summary.uniqueTrainingTypes.size > 0 && (
          <>
            <div style={DIVIDER}/>
            <div>
              <span style={LBL}>Training Types  </span>
              {[...summary.uniqueTrainingTypes].map(t => (
                <span key={t} style={{...TAG, background:'#e8f5e9', color:'#2e7d32'}}>{t}</span>
              ))}
            </div>
          </>
        )}

        {/* Clients */}
        {summary.uniqueClients.size > 0 && (
          <>
            <div style={DIVIDER}/>
            <div style={LBL}>Clients</div>
            <div style={{ display:'flex', flexWrap:'wrap', gap:'3px 0', marginTop:3 }}>
              {[...summary.uniqueClients.entries()].map(([name, type]) => (
                <span key={name} style={{...TAG, background:'#e3edf7', color:'#1a4a7a'}}>
                  {name}{type && type !== '—' ? <span style={{ opacity:0.65, fontSize:9 }}> · {type}</span> : ''}
                </span>
              ))}
            </div>
          </>
        )}

        {/* Funding agency types */}
        {summary.uniqueAgencyTypes.size > 0 && (
          <>
            <div style={DIVIDER}/>
            <div>
              <span style={LBL}>Funding Agency Types  </span>
              {[...summary.uniqueAgencyTypes].map(t => (
                <span key={t} style={{...TAG, background:'#ede9fe', color:'#5b21b6'}}>{t}</span>
              ))}
            </div>
          </>
        )}

        {/* Occupations breakdown */}
        {summary.uniqueOccs.size > 0 && (
          <>
            <div style={DIVIDER}/>
            <div style={LBL}>Occupations ({summary.uniqueOccs.size})</div>
            <div style={{ display:'flex', flexWrap:'wrap', gap:'3px 0', marginTop:3 }}>
              {[...summary.uniqueOccs.entries()].sort((a,b) => b[1]-a[1]).map(([name, t]) => (
                <span key={name} style={{...TAG, background:'#f0fdf4', color:'#166534', border:'1px solid #bbf7d0'}}>
                  {name} <span style={{ opacity:0.7 }}>({t})</span>
                </span>
              ))}
            </div>
          </>
        )}

        {/* Geographical coverage */}
        {summary.provinces.size > 0 && (
          <>
            <div style={DIVIDER}/>
            <div style={LBL}>Provinces Covered</div>
            <div style={{ marginTop:3 }}>
              {[...summary.provinces].sort().map(p => (
                <span key={p} style={{...TAG, background:'#fff7ed', color:'#9a3412', border:'1px solid #fed7aa'}}>{p}</span>
              ))}
            </div>
          </>
        )}
        {summary.districts.size > 0 && (
          <>
            <div style={DIVIDER}/>
            <div style={LBL}>Districts Covered ({summary.districts.size})</div>
            <div style={{ fontSize:11, color:'var(--text1)', marginTop:3, lineHeight:1.8 }}>
              {[...summary.districts].sort().join(' · ')}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function buildAffiliatedOccs(fullInst) {
  const byLevel = {};
  for (const aff of (fullInst?.affiliation || [])) {
    for (const p of (aff.programs || [])) {
      const lvl = (p.level || 'Other').trim();
      if (!byLevel[lvl]) byLevel[lvl] = [];
      if (!byLevel[lvl].find(x => x.name === p.name))
        byLevel[lvl].push({ name: p.name, duration: p.duration, seats: p.seats });
    }
  }
  return byLevel;
}

const LEVEL_ORDER = ['Level 1', 'Level 2', 'Level 3', 'Professional', 'Technician', 'Other'];
function sortedLevels(byLevel) {
  return Object.keys(byLevel).sort((a, b) => {
    const ai = LEVEL_ORDER.findIndex(l => a.toLowerCase().includes(l.toLowerCase()));
    const bi = LEVEL_ORDER.findIndex(l => b.toLowerCase().includes(l.toLowerCase()));
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
}

function AffiliatedOccsSection({ byLevel }) {
  if (!Object.keys(byLevel).length) return null;
  const DIVIDER = { borderTop:'1px solid #d0dcea', margin:'10px 0' };
  const LBL = { fontSize:9.5, fontWeight:700, color:'#5a7a9a', textTransform:'uppercase', letterSpacing:'0.06em', marginBottom:4 };
  const lvlColors = {
    'level 1': { bg:'#dbeafe', fg:'#1e40af' },
    'level 2': { bg:'#d1fae5', fg:'#065f46' },
    'level 3': { bg:'#fef3c7', fg:'#92400e' },
    'professional': { bg:'#ede9fe', fg:'#5b21b6' },
    'technician': { bg:'#fce7f3', fg:'#9d174d' },
  };
  function lvlColor(lvl) {
    const key = Object.keys(lvlColors).find(k => lvl.toLowerCase().includes(k));
    return lvlColors[key] || { bg:'#f1f5f9', fg:'#334155' };
  }
  return (
    <div style={{ border:'1px solid #b8cde0', borderRadius:8, marginBottom:16, background:'#f0f5fc', overflow:'hidden' }}>
      <div style={{ background:'#1a4a7a', color:'#fff', padding:'8px 16px', fontSize:12, fontWeight:700 }}>Affiliated Occupations</div>
      <div style={{ padding:'12px 16px' }}>
        {sortedLevels(byLevel).map((lvl, li) => {
          const { bg, fg } = lvlColor(lvl);
          return (
            <div key={lvl}>
              {li > 0 && <div style={DIVIDER}/>}
              <div style={{ ...LBL, color: fg }}>{lvl} <span style={{ fontWeight:400, fontSize:9 }}>({byLevel[lvl].length} occupation{byLevel[lvl].length !== 1 ? 's' : ''})</span></div>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:11 }}>
                <thead>
                  <tr>
                    {['#','Occupation','Duration (hrs)','Seats/Batch'].map(h => (
                      <th key={h} style={{ background: bg, color: fg, padding:'4px 8px', border:'1px solid #c8d4e0', textAlign: h==='#'?'center':'left', fontSize:10, fontWeight:700 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {byLevel[lvl].map((p, j) => (
                    <tr key={p.name} style={{ background: j%2===0?'#fff':'#f8fafc' }}>
                      <td style={{ padding:'4px 8px', border:'1px solid #e0e8f0', textAlign:'center', color:'#888', fontSize:10 }}>{j+1}</td>
                      <td style={{ padding:'4px 8px', border:'1px solid #e0e8f0' }}>{p.name}</td>
                      <td style={{ padding:'4px 8px', border:'1px solid #e0e8f0', textAlign:'right' }}>{p.duration || '—'}</td>
                      <td style={{ padding:'4px 8px', border:'1px solid #e0e8f0', textAlign:'right' }}>{p.seats || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DetailedReport({ fullInst, activeExps, clients, occupations, groupBy }) {
  if (!activeExps.length) return (
    <div style={{ padding:24, color:'var(--text3)', fontSize:13, textAlign:'center' }}>
      No assignments found for the selected FY range.
    </div>
  );

  const nstbLookup = buildNSTBLookup(fullInst);
  const summary = buildSummary(activeExps, clients, occupations);
  const affiliatedByLevel = buildAffiliatedOccs(fullInst);
  const arranged = arrangeExps(activeExps, clients, groupBy);

  return (
    <div>
      <SummarySection summary={summary} expCount={activeExps.length} />
      <AffiliatedOccsSection byLevel={affiliatedByLevel} />
      {arranged.list.map((exp, idx) => {
        const clientName = getClientName(exp, clients);
        const clientType = getClientType(exp, clients);
        const head = arranged.headingFor(exp);
        const startLabel = exp.startDate ? fmtDate(exp.startDate) : (exp.startFY ? `FY ${exp.startFY}` : '—');
        const endLabel   = exp.endDate   ? fmtDate(exp.endDate)   : (exp.endFY   ? `FY ${exp.endFY}`   : '—');

        // per-assignment occupation totals
        let expTrainees = 0, expEmployed = 0, expSTAppeared = 0, expSTPass = 0;
        for (const occ of (exp.occupations || [])) {
          const t = parseInt(occ.trainees) || 0;
          expTrainees += t;
          const ep = parseFloat(occ.employmentActual) || 0;
          if (t && ep) expEmployed += Math.round(t * ep / 100);
          expSTAppeared += parseInt(occ.skillTestAppeared) || 0;
          expSTPass     += parseInt(occ.skillTestPass)     || 0;
        }

        const metaFields = [
          ['Client', clientName],
          ['Funding Agency / Type', clientType],
          ['Start Date', startLabel],
          ['End Date', endLabel],
          ['Duration (Days)', exp.durationDays || '—'],
          ['Duration (Months)', exp.durationMonths || '—'],
          ['Total Person-Months', exp.totalPersonMonths || '—'],
          ['Country', exp.country || 'Nepal'],
          ...(exp.isJV ? [['JV Role', exp.jvRole || '—'], ['JV Partners', exp.jvPartnerNames || exp.jvPartners || '—']] : []),
          ['Total Trainees', expTrainees || '—'],
          ['Total Employed', expEmployed || '—'],
          ['ST Appeared', expSTAppeared || '—'],
          ['ST Passed', expSTPass || '—'],
        ].filter(([, v]) => v && v !== '—');

        return (
          <Fragment key={exp.id}>
          {head && (
            <div style={{ margin: idx === 0 ? '4px 0 8px' : '22px 0 8px', padding: '9px 14px', background: '#1a4a7a', color: '#fff', borderRadius: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>{head.name}</div>
              <div style={{ fontSize: 11, opacity: .85, marginTop: 2 }}>{clientGroupLine(head)}</div>
            </div>
          )}
          <div style={CARD}>
            {/* Assignment header */}
            <div style={CARD_HDR}>
              <span style={{ fontWeight:700, fontSize:13 }}>#{idx + 1} &nbsp;{exp.assignmentName || '(Unnamed Assignment)'}</span>
              {exp.fy && <span style={{ fontSize:11, background:'#d0e4f7', color:'#1a4a7a', borderRadius:3, padding:'1px 7px' }}>FY {exp.fy}</span>}
              {exp.trainingType && <span style={{ fontSize:11, background:'#e8f5e9', color:'#2e7d32', borderRadius:3, padding:'1px 7px' }}>{exp.trainingType}</span>}
              {exp.isGesi && <span style={{ fontSize:10, background:'#fce4ec', color:'#880e4f', borderRadius:3, padding:'1px 6px' }}>GESI</span>}
              {exp.isResidential && <span style={{ fontSize:10, background:'#fff3e0', color:'#e65100', borderRadius:3, padding:'1px 6px' }}>Residential</span>}
              {exp.isJV && <span style={{ fontSize:10, background:'#f3e5f5', color:'#6a1b9a', borderRadius:3, padding:'1px 6px' }}>JV ({exp.jvRole})</span>}
            </div>

            {/* Meta info grid */}
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(190px, 1fr))', gap:0, borderBottom:'1px solid #c8d4e0' }}>
              {metaFields.map(([label, value]) => (
                <div key={label} style={{ padding:'7px 12px', borderRight:'1px solid #e0e8f0', borderBottom:'1px solid #e8eef5' }}>
                  <div style={{ fontSize:10, color:'var(--text3)', fontWeight:600, textTransform:'uppercase', letterSpacing:'0.04em' }}>{label}</div>
                  <div style={{ fontSize:12, marginTop:2 }}>{value}</div>
                </div>
              ))}
            </div>

            {/* Description of work */}
            {(exp.descriptionOfWork || exp.narrativeDescription || exp.actualServicesDescription) && (
              <div style={{ padding:'8px 14px', borderBottom:'1px solid #e8eef5', fontSize:11, background:'#fafcff' }}>
                {exp.descriptionOfWork && <div><strong>Description of Work:</strong> {exp.descriptionOfWork}</div>}
                {exp.narrativeDescription && <div style={{ marginTop:4 }}><strong>Narrative:</strong> {exp.narrativeDescription}</div>}
                {exp.actualServicesDescription && <div style={{ marginTop:4 }}><strong>Actual Services:</strong> {exp.actualServicesDescription}</div>}
              </div>
            )}

            {/* Occupations table */}
            {exp.occupations?.length > 0 && (
              <div style={{ overflowX:'auto' }}>
                <table style={TBL}>
                  <thead>
                    <tr>
                      <th style={{...TH, width:28}}>#</th>
                      <th style={{...TH, textAlign:'left'}}>Occupation</th>
                      <th style={TH}>Level</th>
                      <th style={TH}>Trainees</th>
                      <th style={TH}>Duration (hrs)</th>
                      <th style={TH}>Skill Test Prov.</th>
                      <th style={TH}>Appeared</th>
                      <th style={TH}>Pass</th>
                      <th style={TH}>Emp. Prov.</th>
                      <th style={TH}>Emp. %</th>
                      <th style={TH}>Employed</th>
                      <th style={{...TH, textAlign:'left'}}>Location</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exp.occupations.map((occ, j) => {
                      const occName = getOccName(occ, occupations);
                      const appeared = occ.skillTestAppeared || null;
                      const pass     = occ.skillTestPass     || null;
                      const trainees = parseInt(occ.trainees) || 0;
                      const empPct   = parseFloat(occ.employmentActual) || 0;
                      const employed = trainees && empPct ? Math.round(trainees * empPct / 100) : null;
                      return (
                      <tr key={occ.id || j} style={{ background: j % 2 === 0 ? '#fff' : '#f8fafc' }}>
                        <td style={{...TD, textAlign:'center', color:'var(--text3)'}}>{j + 1}</td>
                        <td style={TD}>{occName}</td>
                        <td style={{...TD, textAlign:'center'}}>{occ.level || '—'}</td>
                        <td style={TDN}>{occ.trainees || '—'}</td>
                        <td style={TDN}>{occ.duration || '—'}</td>
                        <td style={{...TD, textAlign:'center'}}>
                          <span style={{ fontSize:10, fontWeight:600, padding:'1px 6px', borderRadius:3,
                            background: occ.skillTestProvisioned ? '#d4edda' : '#f8d7da',
                            color: occ.skillTestProvisioned ? '#155724' : '#721c24' }}>
                            {occ.skillTestProvisioned ? 'Yes' : 'No'}
                          </span>
                        </td>
                        <td style={TDN}>{appeared ?? '—'}</td>
                        <td style={TDN}>{pass ?? '—'}</td>
                        <td style={{...TD, textAlign:'center'}}>
                          <span style={{ fontSize:10, fontWeight:600, padding:'1px 6px', borderRadius:3,
                            background: occ.employmentProvisioned ? '#d4edda' : '#f8d7da',
                            color: occ.employmentProvisioned ? '#155724' : '#721c24' }}>
                            {occ.employmentProvisioned ? 'Yes' : 'No'}
                          </span>
                        </td>
                        <td style={TDN}>{occ.employmentActual ? `${occ.employmentActual}%` : '—'}</td>
                        <td style={TDN}>{employed ?? '—'}</td>
                        <td style={TD}>{locationStr(occ)}</td>
                      </tr>
                      );
                    })}
                    {/* Per-assignment totals row */}
                    {exp.occupations.length > 1 && (
                      <tr style={{ background:'#eef3fb', fontWeight:600 }}>
                        <td style={{...TD, textAlign:'center', color:'var(--text3)'}} colSpan={3}>Total</td>
                        <td style={TDN}>{expTrainees || '—'}</td>
                        <td style={TDN}/>
                        <td style={TDN}/>
                        <td style={TDN}>{expSTAppeared || '—'}</td>
                        <td style={TDN}>{expSTPass || '—'}</td>
                        <td style={TDN}/>
                        <td style={TDN}/>
                        <td style={TDN}>{expEmployed || '—'}</td>
                        <td style={TDN}/>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Remarks */}
            {exp.remarks && (
              <div style={{ padding:'8px 14px', borderTop:'1px solid #e8eef5', fontSize:11, color:'var(--text2)', background:'#fafbfc' }}>
                <strong>Remarks:</strong> {exp.remarks}
              </div>
            )}
          </div>
          </Fragment>
        );
      })}
    </div>
  );
}

// ── Print HTML ────────────────────────────────────────────────────────────────

function buildDetailedPrintHTML(fullInst, activeExps, clients, reportId, fyRangeLabel, opts = {}) {
  const { occupations = [] } = opts;
  const firmName = fullInst?.name || '';
  const nstbLookup = buildNSTBLookup(fullInst);
  const s = buildSummary(activeExps, clients, occupations);

  // ── Summary block ──────────────────────────────────────────────────────────
  const kpis = [
    ['Total Assignments', activeExps.length],
    ['Total Trainees', s.totalTrainees || '—'],
    ['Total Employed', s.totalEmployed || '—'],
    ['Unique Clients', s.uniqueClients.size],
    ['Unique Occupations', s.uniqueOccs.size],
    ['ST Provisioned', s.stProvisioned || '—'],
    ['ST Appeared', s.stAppeared || '—'],
    ['ST Passed', s.stPass || '—'],
    ...(s.stAppeared > 0 ? [['ST Pass Rate', `${Math.round(s.stPass/s.stAppeared*100)}%`]] : []),
    ['Districts Covered', s.districts.size || '—'],
    ['Provinces Covered', s.provinces.size || '—'],
    ...(s.gesiCount ? [['GESI Assignments', s.gesiCount]] : []),
    ...(s.residentialCount ? [['Residential', s.residentialCount]] : []),
    ...(s.jvCount ? [['JV Assignments', s.jvCount]] : []),
  ];

  let summaryHtml = `<div class="summary">
<div class="sum-title">Portfolio Summary</div>
<div class="kpi-grid">
${kpis.map(([l,v]) => `<div class="kpi"><div class="kl">${esc(l)}</div><div class="kv">${esc(String(v))}</div></div>`).join('')}
</div>`;

  if (s.uniqueClients.size) summaryHtml += `<div class="sum-row"><b>Clients:</b> ${esc([...s.uniqueClients.keys()].join(' · '))}</div>`;
  if (s.uniqueAgencyTypes.size) summaryHtml += `<div class="sum-row"><b>Funding Types:</b> ${esc([...s.uniqueAgencyTypes].join(' · '))}</div>`;
  if (s.uniqueTrainingTypes.size) summaryHtml += `<div class="sum-row"><b>Training Types:</b> ${esc([...s.uniqueTrainingTypes].join(' · '))}</div>`;
  if (s.uniqueOccs.size) summaryHtml += `<div class="sum-row"><b>Occupations:</b> ${esc([...s.uniqueOccs.entries()].sort((a,b)=>b[1]-a[1]).map(([n,t])=>`${n} (${t})`).join(' · '))}</div>`;
  if (s.provinces.size) summaryHtml += `<div class="sum-row"><b>Provinces:</b> ${esc([...s.provinces].sort().join(', '))}</div>`;
  if (s.districts.size) summaryHtml += `<div class="sum-row"><b>Districts (${s.districts.size}):</b> ${esc([...s.districts].sort().join(', '))}</div>`;
  summaryHtml += `</div>`;

  // ── Affiliated occupations block ───────────────────────────────────────────
  const affByLevel = buildAffiliatedOccs(fullInst);
  let affHtml = '';
  const affLevels = sortedLevels(affByLevel);
  if (affLevels.length) {
    affHtml = `<div class="summary"><div class="sum-title">Affiliated Occupations</div><div style="padding:8px 12px">`;
    affLevels.forEach((lvl, li) => {
      if (li > 0) affHtml += `<div style="border-top:1px solid #dde;margin:8px 0"></div>`;
      affHtml += `<div class="kl" style="margin-bottom:4px">${esc(lvl)} (${affByLevel[lvl].length})</div>`;
      affHtml += `<table><thead><tr><th>#</th><th style="text-align:left">Occupation</th><th>Duration (hrs)</th><th>Seats/Batch</th></tr></thead><tbody>`;
      affByLevel[lvl].forEach((p, j) => {
        affHtml += `<tr><td class="c">${j+1}</td><td>${esc(p.name)}</td><td class="r">${p.duration||'—'}</td><td class="r">${p.seats||'—'}</td></tr>`;
      });
      affHtml += `</tbody></table>`;
    });
    affHtml += `</div></div>`;
  }

  // ── Assignments ────────────────────────────────────────────────────────────
  let body = '';
  const arranged = arrangeExps(activeExps, clients, opts.groupBy);
  arranged.list.forEach((exp, idx) => {
    const head = arranged.headingFor(exp);
    if (head) body += `<div class="client-head"><div class="ch-name">${esc(head.name)}</div><div class="ch-line">${esc(clientGroupLine(head))}</div></div>`;
    const clientName = getClientName(exp, clients);
    const clientType = getClientType(exp, clients);
    const tags = [exp.trainingType, exp.isGesi ? 'GESI' : '', exp.isResidential ? 'Residential' : '', exp.isJV ? `JV (${exp.jvRole})` : ''].filter(Boolean).join(' | ');
    const startLabel = exp.startDate ? fmtDate(exp.startDate) : (exp.startFY ? `FY ${exp.startFY}` : '—');
    const endLabel   = exp.endDate   ? fmtDate(exp.endDate)   : (exp.endFY   ? `FY ${exp.endFY}`   : '—');

    let expTrainees = 0, expEmployed = 0, expSTAppeared = 0, expSTPass = 0;
    for (const occ of (exp.occupations || [])) {
      const t = parseInt(occ.trainees) || 0; expTrainees += t;
      const ep = parseFloat(occ.employmentActual) || 0; if (t && ep) expEmployed += Math.round(t * ep / 100);
      expSTAppeared += parseInt(occ.skillTestAppeared) || 0;
      expSTPass     += parseInt(occ.skillTestPass)     || 0;
    }

    body += `<div class="assignment">
<h3>#${idx+1} ${esc(exp.assignmentName || '(Unnamed Assignment)')} — FY ${esc(exp.fy)}</h3>
${tags ? `<p class="tags">${esc(tags)}</p>` : ''}
<table class="meta">
  <tr><td><b>Client:</b> ${esc(clientName)}</td><td><b>Funding Agency/Type:</b> ${esc(clientType)}</td><td><b>Training Type:</b> ${esc(exp.trainingType||'—')}</td></tr>
  <tr><td><b>Start Date:</b> ${esc(startLabel)}</td><td><b>End Date:</b> ${esc(endLabel)}</td><td><b>Duration (Days):</b> ${esc(String(exp.durationDays||'—'))}</td></tr>
  <tr><td><b>Total Trainees:</b> ${expTrainees||'—'}</td><td><b>ST Appeared:</b> ${expSTAppeared||'—'}</td><td><b>ST Passed:</b> ${expSTPass||'—'}</td></tr>
  <tr><td><b>Total Employed:</b> ${expEmployed||'—'}</td><td><b>Country:</b> ${esc(exp.country||'Nepal')}</td><td>${exp.durationMonths?`<b>Duration (Mo):</b> ${exp.durationMonths}`:''}</td></tr>
  ${exp.isJV ? `<tr><td colspan="3"><b>JV Partners:</b> ${esc(exp.jvPartnerNames || exp.jvPartners || '—')}</td></tr>` : ''}
</table>`;

    if (exp.occupations?.length) {
      body += `<table>
<thead><tr>
  <th>#</th><th>Occupation</th><th>Level</th><th>Trainees</th><th>Duration (hrs)</th>
  <th>Skill Test Prov.</th><th>Appeared</th><th>Pass</th>
  <th>Emp. Prov.</th><th>Emp. %</th><th>Employed</th><th>Location</th>
</tr></thead><tbody>`;
      exp.occupations.forEach((occ, j) => {
        const oName = getOccName(occ, occupations);
        const appeared = occ.skillTestAppeared || '—';
        const pass     = occ.skillTestPass     || '—';
        const trainees = parseInt(occ.trainees) || 0;
        const empPct   = parseFloat(occ.employmentActual) || 0;
        const employed = trainees && empPct ? Math.round(trainees * empPct / 100) : '—';
        body += `<tr>
<td class="c">${j+1}</td>
<td>${esc(oName)}</td>
<td class="c">${esc(occ.level||'—')}</td>
<td class="r">${occ.trainees||'—'}</td>
<td class="r">${occ.duration||'—'}</td>
<td class="c">${occ.skillTestProvisioned?'Yes':'No'}</td>
<td class="r">${appeared}</td>
<td class="r">${pass}</td>
<td class="c">${occ.employmentProvisioned?'Yes':'No'}</td>
<td class="r">${occ.employmentActual?occ.employmentActual+'%':'—'}</td>
<td class="r">${employed}</td>
<td>${esc(locationStr(occ))}</td>
</tr>`;
      });
      body += `</tbody></table>`;
    }

    if (exp.remarks) body += `<p><b>Remarks:</b> ${esc(exp.remarks)}</p>`;
    body += `</div>`;
  });

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<title>Detailed Experience Report — ${esc(firmName)}</title>
<style>
  body{font-family:Arial,sans-serif;font-size:11px;margin:20px;color:#111}
  h2{font-size:14px;margin-bottom:4px}
  h3{font-size:12px;margin:0 0 4px;font-weight:700}
  p{margin:2px 0 6px}
  .tags{color:#555;font-size:10px}
  .client-head{background:#1a4a7a;color:#fff;padding:7px 12px;margin:18px 0 8px;border-radius:4px;page-break-after:avoid;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .ch-name{font-size:13px;font-weight:700} .ch-line{font-size:10px;opacity:.9;margin-top:2px}
  .assignment{border:1px solid #aaa;border-radius:4px;margin-bottom:14px;padding:10px;page-break-inside:avoid}
  table{border-collapse:collapse;width:100%;margin:6px 0 8px;font-size:10.5px}
  th,td{border:1px solid #999;padding:4px 6px}
  th{background:#d5dde8;font-weight:600;text-align:center}
  .meta{border:none}
  .meta td{border:none;border-bottom:1px solid #eee;padding:3px 8px 3px 0;width:33%}
  td.c{text-align:center} td.r{text-align:right}
  tr.total td{background:#eef3fb;font-weight:700}
  .summary{border:1px solid #aac;border-radius:4px;margin-bottom:16px;overflow:hidden;page-break-inside:avoid}
  .sum-title{background:#1a4a7a;color:#fff;padding:6px 12px;font-size:12px;font-weight:700}
  .kpi-grid{display:flex;flex-wrap:wrap;gap:0;padding:8px 12px 4px}
  .kpi{min-width:110px;margin:0 16px 8px 0}
  .kl{font-size:9px;font-weight:700;color:#5a7a9a;text-transform:uppercase;letter-spacing:.05em}
  .kv{font-size:17px;font-weight:700;color:#1a4a7a}
  .sum-row{padding:3px 12px 3px;font-size:10px;border-top:1px solid #dde}
  @media print{body{margin:8mm}.assignment{page-break-inside:avoid}.summary{page-break-inside:avoid}}
</style></head><body>
<h2>${esc(firmName)} — Detailed Experience Report</h2>
${fyRangeLabel ? `<p style="color:#555;font-size:10px">FY Range: ${esc(fyRangeLabel)}</p>` : ''}
${summaryHtml}
${affHtml}
${body}
</body></html>`;
}

// ── DOCX export ───────────────────────────────────────────────────────────────

const BORDER = { style: BorderStyle.SINGLE, size: 4, color: '999999' };
const ALL_BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
const NO_BORDERS = { top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE } };
const CELL_MARGIN = { top: 40, bottom: 40, left: 80, right: 80 };
const HDR_FILL = 'DCE6F1';
const META_FILL = 'EEF3FB';
const TOTAL_FILL = 'E8F0FE';

function dc(text, opts = {}) {
  return new TableCell({
    shading: opts.fill ? { fill: opts.fill } : undefined,
    borders: opts.noBorder ? NO_BORDERS : ALL_BORDERS,
    verticalAlign: VerticalAlign.TOP,
    columnSpan: opts.span || 1,
    margins: CELL_MARGIN,
    children: [new Paragraph({
      alignment: opts.center ? AlignmentType.CENTER : opts.right ? AlignmentType.RIGHT : AlignmentType.LEFT,
      children: [new TextRun({ text: String(text ?? '—'), bold: !!opts.bold, size: 18 })],
    })],
  });
}
function hc(text, opts = {}) {
  return new TableCell({
    shading: { fill: opts.fill || HDR_FILL },
    borders: ALL_BORDERS,
    verticalAlign: VerticalAlign.CENTER,
    columnSpan: opts.span || 1,
    margins: CELL_MARGIN,
    children: [new Paragraph({
      alignment: opts.center !== false ? AlignmentType.CENTER : AlignmentType.LEFT,
      children: [new TextRun({ text: String(text ?? ''), bold: true, size: 18 })],
    })],
  });
}

async function downloadDetailedDOCX(fullInst, activeExps, reportId, opts = {}) {
  const { occupations = [], fromFY, toFY } = opts;
  const clients = opts.clients || [];
  const firmName = fullInst?.name || 'Firm';
  const fyLabel = fromFY || toFY ? `FY ${fromFY || '…'} – ${toFY || '…'}` : '';
  const nstbLookup = buildNSTBLookup(fullInst);

  const s = buildSummary(activeExps, clients, occupations);

  const children = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: `${firmName} — Detailed Experience Report`, bold: true, size: 28 })],
    }),
  ];

  if (fyLabel) {
    children.push(new Paragraph({ children: [new TextRun({ text: `FY Range: ${fyLabel}`, size: 20, color: '555555' })] }));
  }

  // ── Summary table ──────────────────────────────────────────────────────────
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 80 }, children: [new TextRun({ text: 'Portfolio Summary', bold: true, size: 24 })] }));

  const SUM_FILL = 'EEF3FB';
  const SUM_HDR  = '1A4A7A';
  function sumHdrCell(text) {
    return new TableCell({ shading:{ fill: SUM_HDR }, borders: ALL_BORDERS, margins: CELL_MARGIN,
      children:[new Paragraph({ children:[new TextRun({ text, bold:true, size:18, color:'FFFFFF' })] })] });
  }
  function sumValCell(text) {
    return new TableCell({ shading:{ fill: SUM_FILL }, borders: ALL_BORDERS, margins: CELL_MARGIN,
      children:[new Paragraph({ alignment: AlignmentType.RIGHT, children:[new TextRun({ text: String(text ?? '—'), bold:true, size:20 })] })] });
  }
  function sumLblCell(text) {
    return new TableCell({ borders: ALL_BORDERS, margins: CELL_MARGIN,
      children:[new Paragraph({ children:[new TextRun({ text, size:18 })] })] });
  }

  const kpiRows = [
    ['Total Assignments', activeExps.length, 'Total Trainees', s.totalTrainees || '—'],
    ['Total Employed (est.)', s.totalEmployed || '—', 'Unique Clients', s.uniqueClients.size],
    ['Unique Occupations', s.uniqueOccs.size, 'ST Provisioned', s.stProvisioned || '—'],
    ['ST Appeared', s.stAppeared || '—', 'ST Passed', s.stPass || '—'],
    ...(s.stAppeared > 0 ? [['ST Pass Rate', `${Math.round(s.stPass/s.stAppeared*100)}%`, 'Districts Covered', s.districts.size || '—']] : [['Districts Covered', s.districts.size || '—', 'Provinces Covered', s.provinces.size || '—']]),
    ['GESI Assignments', s.gesiCount || '—', 'Residential', s.residentialCount || '—'],
  ];

  children.push(new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: kpiRows.map(([l1,v1,l2,v2]) => new TableRow({ children: [sumLblCell(l1), sumValCell(v1), sumLblCell(l2), sumValCell(v2)] })),
  }));

  const listRows = [
    ['Clients', [...s.uniqueClients.keys()].join(', ') || '—'],
    ['Funding Types', [...s.uniqueAgencyTypes].join(', ') || '—'],
    ['Training Types', [...s.uniqueTrainingTypes].join(', ') || '—'],
    ['Occupations', [...s.uniqueOccs.entries()].sort((a,b)=>b[1]-a[1]).map(([n,t])=>`${n} (${t})`).join(', ') || '—'],
    ['Provinces', [...s.provinces].sort().join(', ') || '—'],
    ['Districts', [...s.districts].sort().join(', ') || '—'],
  ];
  children.push(new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: listRows.map(([l, v]) => new TableRow({ children: [
      new TableCell({ shading:{ fill: SUM_FILL }, borders: ALL_BORDERS, margins: CELL_MARGIN, width:{ size:20, type:WidthType.PERCENTAGE },
        children:[new Paragraph({ children:[new TextRun({ text: l, bold:true, size:18 })] })] }),
      new TableCell({ borders: ALL_BORDERS, margins: CELL_MARGIN,
        children:[new Paragraph({ children:[new TextRun({ text: v, size:18 })] })] }),
    ]})),
  }));

  // ── Affiliated occupations ─────────────────────────────────────────────────
  const affByLevel = buildAffiliatedOccs(fullInst);
  const affLevels = sortedLevels(affByLevel);
  if (affLevels.length) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 80 }, children: [new TextRun({ text: 'Affiliated Occupations', bold: true, size: 24 })] }));
    affLevels.forEach(lvl => {
      children.push(new Paragraph({ spacing: { before: 120, after: 40 }, children: [new TextRun({ text: `${lvl} (${affByLevel[lvl].length} occupation${affByLevel[lvl].length !== 1 ? 's' : ''})`, bold: true, size: 20 })] }));
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({ tableHeader: true, children: [hc('#'), hc('Occupation', { center: false }), hc('Duration (hrs)'), hc('Seats/Batch')] }),
          ...affByLevel[lvl].map((p, j) => new TableRow({ children: [
            dc(j + 1, { center: true }),
            dc(p.name),
            dc(p.duration || '—', { right: true }),
            dc(p.seats || '—', { right: true }),
          ]})),
        ],
      }));
    });
  }

  children.push(new Paragraph({ spacing: { before: 200 }, children: [] }));

  // ── Per-assignment sections ────────────────────────────────────────────────
  const arranged = arrangeExps(activeExps, opts.clients || [], opts.groupBy);
  arranged.list.forEach((exp, idx) => {
    const clientName = getClientName(exp, clients);
    const clientType = getClientType(exp, clients);
    const head = arranged.headingFor(exp);
    if (head) {
      children.push(new Paragraph({
        heading: HeadingLevel.HEADING_1, pageBreakBefore: idx > 0, spacing: { before: 200, after: 40 },
        shading: { type: 'clear', fill: '1A4A7A', color: 'auto' },
        children: [new TextRun({ text: ` ${head.name}`, bold: true, size: 28, color: 'FFFFFF' })],
      }));
      children.push(new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: clientGroupLine(head), italics: true, size: 20, color: '444444' })] }));
    }
    const startLabel = exp.startDate ? fmtDate(exp.startDate) : (exp.startFY ? `FY ${exp.startFY}` : '—');
    const endLabel   = exp.endDate   ? fmtDate(exp.endDate)   : (exp.endFY   ? `FY ${exp.endFY}`   : '—');

    let expTrainees = 0, expEmployed = 0, expSTAppeared = 0, expSTPass = 0;
    for (const occ of (exp.occupations || [])) {
      const t = parseInt(occ.trainees) || 0; expTrainees += t;
      const ep = parseFloat(occ.employmentActual) || 0; if (t && ep) expEmployed += Math.round(t * ep / 100);
      expSTAppeared += parseInt(occ.skillTestAppeared) || 0;
      expSTPass     += parseInt(occ.skillTestPass) || 0;
    }

    children.push(new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 240, after: 60 },
      children: [new TextRun({ text: `#${idx+1}  ${exp.assignmentName || '(Unnamed Assignment)'}  —  FY ${exp.fy}`, bold: true, size: 24 })],
    }));

    // Meta table
    const metaRows = [
      ['Client', clientName, 'Funding Agency/Type', clientType],
      ['Start Date', startLabel, 'End Date', endLabel],
      ['Training Type', exp.trainingType || '—', 'Flags', [exp.isGesi?'GESI':'', exp.isResidential?'Residential':'', exp.isJV?`JV (${exp.jvRole})`:''].filter(Boolean).join(', ') || 'None'],
      ['Duration (Days)', exp.durationDays || '—', 'Duration (Months)', exp.durationMonths || '—'],
      ['Total Trainees', String(expTrainees || '—'), 'Total Employed', String(expEmployed || '—')],
      ['ST Appeared', String(expSTAppeared || '—'), 'ST Passed', String(expSTPass || '—')],
    ];
    if (exp.isJV) metaRows.push(['JV Partners', exp.jvPartnerNames || exp.jvPartners || '—', '', '']);

    children.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: metaRows.map(([l1, v1, l2, v2]) => new TableRow({
        children: [
          dc(l1, { bold: true, fill: META_FILL }),
          dc(v1),
          dc(l2, { bold: true, fill: META_FILL }),
          dc(v2),
        ],
      })),
    }));

    if (exp.descriptionOfWork) children.push(new Paragraph({ spacing: { before: 60, after: 20 }, children: [new TextRun({ text: 'Description of Work: ', bold: true, size: 18 }), new TextRun({ text: exp.descriptionOfWork, size: 18 })] }));
    if (exp.narrativeDescription) children.push(new Paragraph({ spacing: { before: 40, after: 20 }, children: [new TextRun({ text: 'Narrative: ', bold: true, size: 18 }), new TextRun({ text: exp.narrativeDescription, size: 18 })] }));
    if (exp.actualServicesDescription) children.push(new Paragraph({ spacing: { before: 40, after: 20 }, children: [new TextRun({ text: 'Actual Services: ', bold: true, size: 18 }), new TextRun({ text: exp.actualServicesDescription, size: 18 })] }));

    // Occupations table
    if (exp.occupations?.length) {
      children.push(new Paragraph({ spacing: { before: 120, after: 40 }, children: [new TextRun({ text: 'Occupations / Training Details', bold: true, size: 20 })] }));
      const occDataRows = exp.occupations.map((occ, j) => {
        const oName = getOccName(occ, occupations);
        const appeared = occ.skillTestAppeared || '—';
        const pass     = occ.skillTestPass     || '—';
        const trainees = parseInt(occ.trainees) || 0;
        const empPct   = parseFloat(occ.employmentActual) || 0;
        const employed = trainees && empPct ? Math.round(trainees * empPct / 100) : '—';
        return new TableRow({
          children: [
            dc(j+1, { center: true }),
            dc(oName),
            dc(occ.level || '—', { center: true }),
            dc(occ.trainees || '—', { right: true }),
            dc(occ.duration || '—', { right: true }),
            dc(occ.skillTestProvisioned ? 'Yes' : 'No', { center: true }),
            dc(appeared, { right: true }),
            dc(pass, { right: true }),
            dc(occ.employmentProvisioned ? 'Yes' : 'No', { center: true }),
            dc(occ.employmentActual ? `${occ.employmentActual}%` : '—', { right: true }),
            dc(employed, { right: true }),
            dc(locationStr(occ)),
          ],
        });
      });
      const totalsRow = exp.occupations.length > 1 ? [new TableRow({
        children: [
          dc('Total', { bold: true, fill: SUM_FILL, span: 3, center: true }),
          dc(expTrainees || '—', { bold: true, right: true, fill: SUM_FILL }),
          dc('', { fill: SUM_FILL }), dc('', { fill: SUM_FILL }),
          dc(expSTAppeared || '—', { bold: true, right: true, fill: SUM_FILL }),
          dc(expSTPass || '—', { bold: true, right: true, fill: SUM_FILL }),
          dc('', { fill: SUM_FILL }), dc('', { fill: SUM_FILL }),
          dc(expEmployed || '—', { bold: true, right: true, fill: SUM_FILL }),
          dc('', { fill: SUM_FILL }),
        ],
      })] : [];
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              hc('#', { center: true }), hc('Occupation', { center: false }), hc('Level'), hc('Trainees'),
              hc('Duration (hrs)'), hc('Skill Test Prov.'), hc('Appeared'), hc('Pass'),
              hc('Emp. Prov.'), hc('Emp. %'), hc('Employed'), hc('Location', { center: false }),
            ],
          }),
          ...occDataRows,
          ...totalsRow,
        ],
      }));
    }

    if (exp.remarks) {
      children.push(new Paragraph({
        spacing: { before: 80 },
        children: [new TextRun({ text: 'Remarks: ', bold: true, size: 20 }), new TextRun({ text: exp.remarks, size: 20 })],
      }));
    }
  });

  const doc = new Document({
    styles: { default: { document: { run: { font: 'Arial', size: 20 } } } },
    sections: [{ properties: {}, children }],
  });

  const blob = await Packer.toBlob(doc);
  const fname = `DetailedExperience_${(fullInst?.acronym || firmName).replace(/\s+/g,'_')}${fyLabel ? `_${fyLabel.replace(/[^\w]+/g,'_')}` : ''}.docx`;
  deliver(blob, fname, opts, saveAs);
}

// ── Report family ─────────────────────────────────────────────────────────────

export const REPORTS = [
  {
    id: 'det1',
    label: 'Detailed Experience Report',
    aggregate: true,
    hasOccupationFilter: false,
    requiredFields: [],
    columns: [],
  },
];

export function renderAggregateTable(fullInst, activeExps, clients, reportId, opts = {}) {
  return <DetailedReport fullInst={fullInst} activeExps={activeExps} clients={clients} occupations={opts.occupations || []} groupBy={opts.groupBy} />;
}

export function renderRowCells() { return null; }

export function buildCSVRow() { return {}; }

export function buildPrintHTML(fullInst, activeExps, clients, reportId, fyRangeLabel, opts = {}) {
  return buildDetailedPrintHTML(fullInst, activeExps, clients, reportId, fyRangeLabel, opts);
}

export async function downloadDOCX(fullInst, activeExps, reportId, opts = {}) {
  return downloadDetailedDOCX(fullInst, activeExps, reportId, opts);
}

export default {
  id: 'detailed',
  label: 'Detailed Experience',
  noInstitute: false,
  reports: REPORTS,
  renderRowCells,
  buildCSVRow,
  buildPrintHTML,
  renderAggregateTable,
  downloadDOCX,
};
