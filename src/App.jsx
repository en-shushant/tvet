import { prefetchPool } from './utils/poolCache.js';
import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
// Eager: needed for the very first paint on any visit — the logged-out entry,
// the default screen, and the chrome that is always mounted. Everything else is
// split out below, so a cold load no longer ships all sixteen screens at once.
import LoginPage from './components/LoginPage.jsx';
import Dashboard from './components/Dashboard.jsx';
import ChangePasswordModal from './components/ChangePasswordModal.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import { UserManagement } from './components/LoginPage.jsx';

// Lazy: reached only by navigating, so their cost belongs on that navigation
// rather than on first paint. One <Suspense> around the screen switch below
// covers all of them.
const ShortlistDashboard = lazyChunk(() => import('./components/ShortlistDashboard.jsx'));
const TrainerPool        = lazyChunk(() => import('./components/TrainerPool.jsx'));
const TendersView        = lazyChunk(() => import('./components/TendersView.jsx'));
const InstituteList      = lazyChunk(() => import('./components/InstituteList.jsx'));
const InstituteDetail    = lazyChunk(() => import('./components/InstituteDetail.jsx'));
const InstituteForm      = lazyChunk(() => import('./components/InstituteForm.jsx'));
const InsightsHub        = lazyChunk(() => import('./components/InsightsHub.jsx'));
const DocumentsCentre    = lazyChunk(() => import('./components/DocumentsCentre.jsx'));
const ClientsView        = lazyChunk(() => import('./components/ClientsView.jsx'));
const MasterData         = lazyChunk(() => import('./components/MasterData.jsx'));
const NSTBBulkPage       = lazyChunk(() => import('./components/NSTBForms.jsx').then(m => ({ default: m.NSTBBulkPage })));
// Design-system reference, reachable at #styleguide. Not in navigation.
const StyleGuide = lazyChunk(() => import('./components/StyleGuide.jsx'));
const ReportsView = lazyChunk(() => import('./components/ReportsView.jsx'));
const Shortlisting = lazyChunk(() => import('./components/Shortlisting.jsx'));
import { ErrorBanner } from './components/ui/Modal.jsx';
import StatusBadge from './components/ui/StatusBadge.jsx';
import { PROVINCES, OCCUPATIONS, FISCAL_YEARS, getAllDistricts, notifyMasterData } from './constants/data.js';
import { getNepaliDate } from './constants/nepali.js';

import { lazyChunk } from './utils/lazyChunk.js';
import { api, normInst, normClient, instToAPI, nstbToAPI } from './utils/api.js';
import { preloadLogos } from './utils/logoCache.js';
import { getSession, setSession as setSessionStorage, clearSession } from './utils/auth.js';
import SsoComplete from './components/SsoComplete.jsx';
import MaintenancePage from './components/MaintenancePage.jsx';
import IdleWarning from './components/IdleWarning.jsx';
import { useMaintenance } from './utils/useMaintenance.js';
import { useIdleLogout, IDLE_MINUTES } from './utils/useIdleLogout.js';
import { isBlocked } from './utils/maintenance.js';
import { currentPath, go, onRoute, linkTo, setFirmNames } from './utils/route.js';

// ─── APP ─────────────────────────────────────────────────────────────────────

const INST_KEY = 'tvettrack_institutes';
const CLIENT_KEY = 'tvettrack_clients';

function loadData(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function saveData(key, data) {
  try { localStorage.setItem(key, JSON.stringify(data)); } catch(e) { console.error('Storage error', e); }
}

/** Every screen id the shell can show; anything else in the address gets the "page does not exist" view. */
const KNOWN_SCREENS = ['dashboard', 'institutes', 'detail', 'nstbAdd', 'clients', 'tenders', 'hr', 'shortlisting', 'documents',
  'renewals', 'quality', 'summary', 'comparison', 'compliance', 'reports', 'master', 'users', 'styleguide'];

// "g" then the letter opens the screen (see the keydown handler).
const GO_KEYS = { d: 'dashboard', i: 'institutes', c: 'clients', t: 'tenders', h: 'hr', s: 'shortlisting', r: 'renewals', m: 'master' };
const NAV_KEY = Object.fromEntries(Object.entries(GO_KEYS).map(([k, id]) => [id, k]));

function App() {
  const [session, setSession] = useState(() => getSession());

  // Path routing: /screen or /detail/instituteId (older #links are converted when the page loads)
  const parseHash = () => {
    const h = currentPath();
    if (!h) return { screen: 'dashboard', instId: null };
    const parts = h.split('/');
    // The sign-in pages are not screens.
    if (parts[0] === 'login' || parts[0] === 'auth') return { screen: 'dashboard', instId: null };
    // Old #quotations links open the Contracts & quotations tab of Shortlisting.
    if (parts[0] === 'quotations') return { screen: 'shortlisting', instId: 'contracts' };
    if (parts[0] === 'office') return { screen: 'master', instId: 'office' };
    return { screen: parts[0] || 'dashboard', instId: parts[1] || null };
  };
  const [screen, setScreen] = useState(() => {
    const s = parseHash().screen;
    // shortlist role: allow dashboard, institutes, detail, shortlisting; default to dashboard
    if (session?.role === 'shortlist' && !['dashboard','institutes','detail','shortlisting','quotations'].includes(s)) return 'dashboard';
    return s;
  });
  // A nav id may carry a sub-route, e.g. 'master/tools'. The hash already
  // splits on '/', so this needs no new routing — only somewhere to keep it.
  //
  // Must stay up here with the other hooks: this component early-returns for
  // the login, loading and api-error states below, so a hook declared after
  // those returns changes the hook count between renders and crashes React
  // ("Rendered fewer hooks than expected") the moment the app moves between
  // those states — which is what it does on every cold load.
  const [subRoute, setSubRoute] = useState(() => parseHash().instId);
  const [selectedInstitute, setSelectedInstitute] = useState(null);
  const [nstbAddInstitute, setNstbAddInstitute] = useState(null);
  const [institutes, setInstitutes] = useState([]);
  // Firms are named in the address by their short name; keep the names current as firms are added or renamed.
  useEffect(() => { setFirmNames(institutes); }, [institutes]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState('');
  const [showAddInstitute, setShowAddInstitute] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [jumpToTab, setJumpToTab] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // Collapsed sidebar: an instant label beside the hovered/focused icon. Drawn
  // outside the sidebar (fixed) so its overflow cannot clip it; the native
  // title tooltip waits about a second, which is too slow for scanning icons.
  const [navTip, setNavTip] = useState(null);
  const showTip = (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (!el) { setNavTip(null); return; }
    const r = el.getBoundingClientRect();
    setNavTip({ text: el.dataset.tip, kbd: el.dataset.tipKbd, y: r.top + r.height / 2 });
  };
  const hideTip = () => setNavTip(null);
  useEffect(() => { setNavTip(null); }, [sidebarCollapsed, screen]);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showChangePwd, setShowChangePwd] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Why the last session ended, shown on the sign-in page; and whether an administrator chose to sign in during maintenance.
  const [signedOutNote, setSignedOutNote] = useState('');
  const [adminSignIn, setAdminSignIn] = useState(false);
  const maint = useMaintenance();

  // Idle sign-out: 15 minutes without use ends the session. Written once, so the timer is not reset by re-renders.
  const idleOut = useCallback(() => {
    const t = getSession()?.token;
    if (t) api('POST', '/auth/logout', null, t).catch(() => {});
    clearSession();
    setSession(null);
    setSignedOutNote(`You were signed out after ${IDLE_MINUTES} minutes of inactivity. Please sign in again.`);
    go('');
  }, []);
  const idle = useIdleLogout({ active: !!session?.token, token: session?.token, onTimeout: idleOut });

  const isSuperAdmin = session?.role === 'superadmin';
  const isAdmin = session?.role === 'admin' || isSuperAdmin;
  const isEditor = session?.role === 'editor';
  const isShortlistOnly = session?.role === 'shortlist';
  /**
   * The human resource pool holds citizenship numbers, addresses and CVs, so it
   * is opened per user rather than by role. A superadmin is admitted without a
   * grant because they administer the grants. This only decides whether the nav
   * item appears — the server re-reads the grant on every request, so a stale
   * session cannot get at the data.
   */
  const canAccessHr = isSuperAdmin || !!session?.canAccessHr;
  // Tenders have their own grant. A session from before it existed carries
  // no flag; it falls back to the pool grant, which is what used to open
  // tenders — the server re-checks the real grant on every request anyway.
  const canAccessTenders = isSuperAdmin
    || (session?.canAccessTenders !== undefined ? !!session.canAccessTenders : !!session?.canAccessHr);

  const token = session?.token;

  // Clear sessions from old localStorage format (no JWT token)
  useEffect(() => {
    if (session && !session.token) {
      clearSession();
      setSession(null);
    }
  }, []);

  // Bridges the command palette calls when a result is chosen.
  useEffect(() => {
    window.__paletteGo = (id) => handleNavigate(id);
    // A tab may come with it, e.g. searching "WLTTI documents".
    window.__paletteOpenInstitute = (inst, tab) =>
      handleSelectInstitute(inst).then(() => { if (tab) setJumpToTab(tab); });
    return () => { delete window.__paletteGo; delete window.__paletteOpenInstitute; };
  });

  // ⌘K / Ctrl-K opens global search from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(o => !o);
        return;
      }
      // Linear-style: "g" then a letter goes to a screen; "/" jumps to search.
      // Ignored while typing, with a modifier held, or with a dialog open.
      const el = e.target;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || /^md-/i.test(el.tagName))) return;
      if (document.querySelector('[role="dialog"], dialog[open]')) return;
      const k = e.key.toLowerCase();
      if (goKey.armed) {
        goKey.armed = false; clearTimeout(goKey.t);
        const id = GO_KEYS[k];
        const btn = id && document.querySelector(`.nav-item[data-nav="${id}"]`);
        if (btn) { e.preventDefault(); btn.click(); }
        return;
      }
      if (k === 'g') { goKey.armed = true; clearTimeout(goKey.t); goKey.t = setTimeout(() => { goKey.armed = false; }, 1200); return; }
      if (k === '/') {
        const box = document.querySelector('main input[type="search"], main input[placeholder*="earch"]');
        e.preventDefault();
        if (box) box.focus(); else setPaletteOpen(true);
      }
    };
    const goKey = { armed: false, t: 0 };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Listen for session-expired events from the api() helper (401 responses)
  useEffect(() => {
    const handler = (e) => {
      setSession(null);
      if (e?.detail?.reason === 'idle') setSignedOutNote(`You were signed out after ${IDLE_MINUTES} minutes of inactivity. Please sign in again.`);
      else setApiError('Your session expired. Please sign in again.');
    };
    window.addEventListener('tvettrack:session-expired', handler);
    return () => window.removeEventListener('tvettrack:session-expired', handler);
  }, []);

  // Sync screen state with browser back/forward and with go()
  useEffect(() => {
    const onHashChange = () => {
      const { screen: s, instId } = parseHash();
      setScreen(s || 'dashboard');
      setSubRoute(instId || null);
      if (s === 'detail' && instId) {
        // If we already have this institute loaded, restore it without a fetch
        setSelectedInstitute(prev => {
          if (prev && String(prev.id) === String(instId)) return prev;
          // Otherwise fetch (navigated via browser back to a different detail)
          api('GET', `/institutes/${instId}`, null, getSession()?.token)
            .then(full => setSelectedInstitute(normInst(full)))
            .catch(() => { go('institutes'); setScreen('institutes'); });
          return prev; // keep showing old while loading
        });
      }
    };
    return onRoute(onHashChange);
  }, []);

  const clientImagesRef = useRef(new Map());

  // Load institutes and clients — stale-while-revalidate from sessionStorage cache
  useEffect(() => {
    // Never leave the spinner latched on if we bail out before fetching
    if (!session || !token) { setLoading(false); return; }
    setApiError('');

    const CACHE_KEY = 'tvettrack_cache_v1';
    let cached = null;
    try { cached = JSON.parse(sessionStorage.getItem(CACHE_KEY)); } catch {}

    // The list arrives without the base64 logos/letterheads; keep the ones fetched separately so a refresh
    // of the list does not blank them.
    const withClientImages = (c) => {
      const img = clientImagesRef.current.get(c.id);
      return img ? { ...c, logo: img.logo, letterhead: img.letterhead } : c;
    };
    const applyData = (insts, cls, occs, locs, fromCache) => {
      const normed = insts.map(normInst);
      setFirmNames(normed);
      setInstitutes(normed);
      preloadLogos(normed.map(i => i.logo).filter(Boolean));
      setClients(cls.map(normClient).map(withClientImages));
      OCCUPATIONS.splice(0, OCCUPATIONS.length, ...occs);
      if (locs?.length) {
        PROVINCES.length = 0;
        locs.forEach(p => PROVINCES.push({
          id: p.id, name: p.name,
          districts: (p.districts||[]).map(d => ({
            id: d.id, name: d.name,
            local_levels: (d.local_levels||[]).map(ll => ({name: ll.name, type: ll.type}))
          }))
        }));
      }
      // Both arrays were just replaced wholesale; tell subscribers once.
      notifyMasterData();
      if (!fromCache) {
        try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ insts, cls, occs, locs, ts: Date.now() })); } catch {}
      }
    };

    const restoreRoute = () => {
      const { screen: s, instId } = parseHash();
      if (s === 'detail' && instId) {
        api('GET', `/institutes/${instId}`, null, token)
          .then(full => { setSelectedInstitute(normInst(full)); setScreen('detail'); go(currentPath(), { replace: true }); })
          .catch(() => { go('institutes'); setScreen('institutes'); });
      } else if (s && s !== 'dashboard') {
        setScreen(s);
      }
    };

    const fetchAll = () => Promise.all([
      api('GET', '/institutes', null, token),
      api('GET', '/clients', null, token),
      api('GET', '/occupations', null, token).catch(() => []),
      api('GET', '/locations', null, token).catch(() => []),
    ]);

    // A corrupt/outdated cache entry must never be able to wedge the app
    const applyCached = () => {
      if (!cached) return false;
      try {
        applyData(cached.insts, cached.cls, cached.occs || [], cached.locs || [], true);
        return true;
      } catch {
        try { sessionStorage.removeItem(CACHE_KEY); } catch {}
        return false;
      }
    };

    // If cache is fresh (< 5 min), show it instantly and skip the loading spinner
    const cacheAge = cached ? Date.now() - (cached.ts || 0) : Infinity;
    if (cached && cacheAge < 5 * 60 * 1000 && applyCached()) {
      setLoading(false);
      restoreRoute();
      // Refresh in background silently
      fetchAll()
        .then(([insts, cls, occs, locs]) => applyData(insts, cls, occs, locs, false))
        .catch(() => {});
    } else {
      setLoading(true);
      fetchAll()
        .then(([insts, cls, occs, locs]) => {
          applyData(insts, cls, occs, locs, false);
          restoreRoute();
        })
        .catch(err => {
          // Fall back to stale cache if the network/API fails
          if (applyCached()) restoreRoute();
          else setApiError(err.message || 'Could not load data.');
        })
        // Runs even if applyData/restoreRoute above threw, so the spinner
        // can never latch on permanently.
        .finally(() => setLoading(false));
    }
  }, [session]);

  /**
   * Logos, fetched separately and merged in once the list is already on screen.
   *
   * They are base64 data URIs (uploads go through FileReader.readAsDataURL), so
   * they are the blobs GET /institutes deliberately strips to stay fast. Asking
   * for them in their own request keeps the list quick while still getting logos
   * rendered — previously an institute only showed one after its detail page had
   * been visited and merged one into the row.
   *
   * Deliberately not written to the sessionStorage cache: a couple of dozen
   * base64 images would blow the quota and wedge caching for everything else.
   */
  useEffect(() => {
    if (!session || !token) return;
    let alive = true;
    api('GET', '/institutes/logos', null, token)
      .then(rows => {
        if (!alive || !rows?.length) return;
        const byId = new Map(rows.map(r => [r.id, r.logo]));
        setInstitutes(insts => insts.map(i => byId.has(i.id) ? { ...i, logo: byId.get(i.id) } : i));
      })
      .catch(() => {}); // Avatars fall back to initials; nothing else depends on this.
    return () => { alive = false; };
  }, [session, token]);

  // The trainer pool is the heaviest list; start fetching it once the app has settled so it opens ready.
  useEffect(() => {
    if (session && token) prefetchPool(token);
  }, [session, token]);

  // Client logos and letterheads, same idea as the institute logos above.
  useEffect(() => {
    if (!session || !token) return;
    let alive = true;
    api('GET', '/clients/logos', null, token)
      .then(rows => {
        if (!alive || !rows?.length) return;
        clientImagesRef.current = new Map(rows.map(r => [r.id, { logo: r.logo || null, letterhead: r.letterhead || null }]));
        setClients(cs => cs.map(c => {
          const img = clientImagesRef.current.get(c.id);
          return img ? { ...c, logo: img.logo, letterhead: img.letterhead } : c;
        }));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [session, token]);

  if (window.location.pathname === '/auth/sso-complete') {
    return <SsoComplete onLogin={(s) => setSession(s)} />;
  }
  // Maintenance mode: held at the maintenance page unless a superadmin or someone with the bypass code.
  if (isBlocked(maint.status, session, maint.pass)) {
    if (!session && adminSignIn) return <LoginPage notice="" onLogin={(s) => { setSession(s); setAdminSignIn(false); }} />;
    return (
      <MaintenancePage status={maint.status} signedIn={!!session}
        onPass={(p) => maint.givePass(p)}
        onAdminSignIn={() => setAdminSignIn(true)}
        onSignOut={() => { clearSession(); setSession(null); }} />
    );
  }
  if (!session) {
    return <LoginPage notice={signedOutNote} onLogin={(s) => { setSignedOutNote(''); setSession(s); }} />;
  }

  if (loading) {
    return (
      <div style={{minHeight:'100vh',display:'flex',alignItems:'center',justifyContent:'center',flexDirection:'column',gap:16,background:'var(--bg)'}}>
        <div style={{width:56,height:56,borderRadius:14,background:'var(--primary)',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 8px 24px rgba(93,135,255,0.35)'}}>
          <span className="material-icons-round spin" style={{fontSize:28,color:'#fff'}}>sync</span>
        </div>
        <div style={{fontSize:14,fontWeight:600,color:'var(--text2)'}}>Loading registry…</div>
        <div style={{fontSize:13,color:'var(--text3)'}}>Fetching institute data</div>
      </div>
    );
  }

  if (apiError) {
    return (
      <div style={{minHeight:'100vh',display:'flex',alignItems:'center',justifyContent:'center',flexDirection:'column',gap:16,background:'var(--bg)',padding:24}}>
        <div style={{width:64,height:64,borderRadius:16,background:'var(--error-light)',display:'flex',alignItems:'center',justifyContent:'center'}}>
          <span className="material-icons-round" style={{fontSize:32,color:'var(--error)'}}>cloud_off</span>
        </div>
        <div style={{fontSize:18,fontWeight:700,color:'var(--text)'}}>Could not connect</div>
        <div style={{fontSize:13,color:'var(--text3)',maxWidth:380,textAlign:'center'}}>{apiError}</div>
        <div style={{display:'flex',gap:10,marginTop:4}}>
          <button className="btn btn-primary" onClick={() => { setApiError(''); setLoading(true); Promise.all([api('GET','/institutes',null,token),api('GET','/clients',null,token),api('GET','/occupations',null,token).catch(()=>[])]).then(([i,c,o])=>{setInstitutes(i.map(normInst));setClients(c.map(normClient));OCCUPATIONS.splice(0,OCCUPATIONS.length,...o);notifyMasterData();setLoading(false);}).catch(e=>{setApiError(e.message);setLoading(false);}); }}>
            <span className="material-icons-round" style={{fontSize:16}}>refresh</span> Retry
          </button>
          <button className="btn btn-secondary" onClick={() => { clearSession(); setSession(null); setApiError(''); }}>
            <span className="material-icons-round" style={{fontSize:16}}>logout</span> Sign out
          </button>
        </div>
        <div style={{fontSize:12,color:'var(--text3)',maxWidth:360,textAlign:'center'}}>
          Open DevTools (F12) → Console for details, or try disabling browser extensions.
        </div>
      </div>
    );
  }

  const handleLogout = async () => {
    // The server ends an SSO session's record and, if it was one, says where
    // to send the browser so Authentik's session ends too.
    let idpLogout = '';
    try { idpLogout = (await api('POST', '/auth/logout', null, token))?.idp_logout_url || ''; } catch { /* still log out here */ }
    clearSession();
    setSession(null);
    if (idpLogout.startsWith('https://')) { window.location.assign(idpLogout); return; }
    go('');
    setScreen('dashboard');
  };

  /** A one-shot address (#hr/new, #tenders/new…) is spent once its screen has acted on it, so the same search action works again. */
  const viewHandled = () => {
    setSubRoute(null);
    go(currentPath().split('/')[0], { replace: true });
  };

  const handleNavigate = (rawId) => {
    // Quotations is now the Contracts & quotations tab of Shortlisting.
    const [id, sub] = String(rawId) === 'quotations' ? ['shortlisting', 'contracts']
      : String(rawId) === 'office' ? ['master', 'office'] : String(rawId).split('/');
    setSubRoute(sub || null);
    if (isShortlistOnly && id !== 'shortlisting' && id !== 'quotations' && id !== 'dashboard' && id !== 'institutes' && id !== 'detail' && id !== 'documents') return;
    if (id === 'master' && !isAdmin && !isEditor) return;
    if (id === 'users' && !isAdmin) return;
    if ((id === 'summary' || id === 'comparison' || id === 'compliance') && isEditor) return;
    go(sub ? `${id}/${sub}` : id);
    setScreen(id);
    if (id === 'institutes') setSelectedInstitute(null);
    setMobileSidebarOpen(false);
  };

  // Grouped so the rail reads in clusters rather than one long list. Ids, icons
  // and role gating are unchanged — only presentation and order.
  const navItems = [
    {id:'dashboard', icon:'dashboard', label:'Dashboard', group:'Main'},
    {id:'institutes', icon:'account_balance', label:'Institutes', group:'Main'},
    {id:'clients', icon:'apartment', label:'Clients', group:'Main', shortlistHidden: true},
    // The work: bids, the people who go in them, and the lists that feed them.
    {id:'tenders', icon:'gavel', label:'Tenders', group:'Work', tendersOnly: true},
    {id:'hr', icon:'co_present', label:'Human Resources', group:'Work', hrOnly: true},
    {id:'shortlisting', icon:'playlist_add_check', label:'Shortlisting', group:'Work'},
    // Only the shortlisting role sees this on its own; everyone else finds
    // Documents as a tab of Compliance & Reports.
    {id:'documents', icon:'folder_shared', label:'Documents', group:'Work', shortlistOnly: true},
    // One entry for Renewals, Documents, Data quality, Reports, Summary,
    // Comparison and Project match. The screen id stays whichever tab is open,
    // so each keeps its hash and role rules; see InsightsHub.
    {id:'renewals', icon:'insights', label:'Compliance & Reports', group:'Insights', shortlistHidden: true},
    // Master data holds the lists everything else picks from: clients,
    // trades, tools, office setup, training types, years, locations.
    {id:'master', icon:'category', label:'Master Data', group:'System', adminOnly: false, editorHidden: false, shortlistHidden: true},
    {id:'master/tools', icon:'construction', label:'Tools', group:'System', shortlistHidden: true},
    {id:'master/office', icon:'business', label:'Office Setup', group:'System', shortlistHidden: true},
    {id:'users', icon:'manage_accounts', label:'User Management', group:'System', adminOnly: true, shortlistHidden: true},
  ];
  const NAV_GROUPS = ['Main', 'Work', 'Insights', 'System'];
  // Section labels in the reference's style: what the group is for.
  const NAV_GROUP_LABELS = { Main: 'Main', Work: 'Work', Insights: 'Insights', System: 'Setup' };
  // The breadcrumb's first step is shorter, as in the reference's "Overview / Dashboard".
  const CRUMB_GROUP = { Main: 'Overview', Work: 'Work', Insights: 'Insights', System: 'Setup' };
  const HUB_SCREENS = ['renewals', 'quality', 'summary', 'comparison', 'compliance', 'documents', 'reports'];
  const navActive = (id) => id.startsWith('master/') ? (screen === 'master' && subRoute === id.slice(7))
    : (id === 'master' && screen === 'master' && ['tools', 'office'].includes(subRoute)) ? false : screen === id || (screen === 'detail' && id === 'institutes')
    || (id === 'renewals' && HUB_SCREENS.includes(screen) && !isShortlistOnly) || (screen === 'nstbAdd' && id === 'institutes');
  const currentNav = navItems.find(i => navActive(i.id));
  // Screens that do not print their own title get one from the shell, with
  // the line of context the old top bar used to squeeze in beside it.
  const SHELL_TITLED = {
    users: 'Who can sign in, what they can do, and which institutes they see.',
  };
  const visibleNav = navItems.filter(item =>
    (!item.shortlistOnly || isShortlistOnly) && (!item.adminOnly || isAdmin) && (!item.editorHidden || !isEditor)
    && (!item.shortlistHidden || !isShortlistOnly) && (!item.hrOnly || canAccessHr) && (!item.tendersOnly || canAccessTenders));

  const handleSelectInstitute = async (inst) => {
    // Show immediately if we already have full data (has experience array)
    if (inst.experience !== undefined) {
      setSelectedInstitute(inst);
      go(`detail/${inst.id}`);
      setScreen('detail');
    }
    try {
      const full = await api('GET', `/institutes/${inst.id}`, null, token);
      const normalized = normInst(full);
      setSelectedInstitute(normalized);
      setInstitutes(insts => insts.map(i => i.id === normalized.id ? normalized : i));
      go(`detail/${inst.id}`);
      setScreen('detail');
    } catch (err) {
      if (inst.experience === undefined) {
        setApiError('Failed to load institute: ' + err.message);
      }
    }
  };

  const handleRefreshInstitute = async (id) => {
    try {
      const full = await api('GET', `/institutes/${id}`, null, token);
      const normalized = normInst(full);
      setInstitutes(insts => insts.map(i => i.id === normalized.id ? normalized : i));
      setSelectedInstitute(normalized);
    } catch (err) {
      setApiError('Failed to refresh institute: ' + err.message);
    }
  };

  const handleUpdateInstitute = (updated) => {
    setInstitutes(insts => insts.map(i => i.id === updated.id ? updated : i));
    setSelectedInstitute(updated);
    invalidateCache();
  };

  const handleAddInstitute = async (form) => {
    try {
      const created = await api('POST', '/institutes', instToAPI(form), token);
      const normalized = normInst(created);
      setInstitutes(i => [...i, {...normalized, experience:[], nstb:[], taxClearance:[], affiliation:[]}]);
      setShowAddInstitute(false);
    } catch (err) {
      setApiError('Failed to add institute: ' + err.message);
    }
  };

  const handleDeleteInstitute = (id) => {
    setInstitutes(insts => insts.filter(i => i.id !== id));
    setSelectedInstitute(null);
    invalidateCache();
    go('institutes');
    setScreen('institutes');
  };

  const invalidateCache = () => { try { sessionStorage.removeItem('tvettrack_cache_v1'); } catch {} };

  const handleUpdateClients = (updated) => { setClients(updated); invalidateCache(); };

  const pageTitles = {
    dashboard: 'Dashboard',
    institutes: 'Institutes',
    detail: selectedInstitute?.name,
    nstbAdd: 'Add NSTB Records',
    summary: 'Compliance & Analytics',
    comparison: 'Compliance & Analytics',
    shortlisting: 'Shortlisting',
    renewals: 'Compliance & Analytics',
    documents: 'Documents',
    clients: 'Clients',
    quality: 'Compliance & Analytics',
    reports: 'Reports',
    master: 'Master data',
    users: 'User management',
    compliance: 'Compliance & Analytics',
    tenders: 'Tenders',
    hr: 'Human Resources',
    styleguide: 'Style guide',
  };

  return (
    <>
    <a href="#main" className="skip-link">Skip to main content</a>
    {maint.status?.on && isSuperAdmin && (
      <div className="mt-bar" role="status">
        <span className="material-icons-round" aria-hidden="true" style={{ fontSize: 16 }}>construction</span>
        Maintenance mode is on: only superadmins and people with the bypass code can use the app.
        <a href="/users" onClick={linkTo('users')}>Settings</a>
      </div>
    )}
    {idle.secondsLeft !== null && (
      <IdleWarning secondsLeft={idle.secondsLeft} onStay={idle.stay} onSignOut={idleOut} />
    )}
    <div className="app-shell">
      {/* The navy band runs over the sidebar too, so the logo sits in it, not in the white card. */}
      <div className={`sb-bar${sidebarCollapsed?' collapsed':''}`}>
        {!sidebarCollapsed && <img src="/logo.png" alt="TVET Track — Provider Information Management & Reporting Platform" className="sb-bar-logo"/>}
        <button type="button" className="sb-collapse" onClick={()=>setSidebarCollapsed(c=>!c)}
            aria-label={sidebarCollapsed?'Expand sidebar':'Collapse sidebar'}
            data-tip={sidebarCollapsed?'Expand sidebar':undefined}
            title={sidebarCollapsed?undefined:'Collapse sidebar'}>
            <span className="material-icons-round" style={{fontSize:18}}>{sidebarCollapsed?'left_panel_open':'left_panel_close'}</span>
          </button>
      </div>
      {/* Sidebar */}
      {mobileSidebarOpen && <div className="mobile-backdrop" onClick={()=>setMobileSidebarOpen(false)}/>}
      <div className={`sidebar${sidebarCollapsed?' collapsed':''}${mobileSidebarOpen?' mobile-open':''}`}
        onMouseOver={sidebarCollapsed ? showTip : undefined} onFocus={sidebarCollapsed ? showTip : undefined}
        onMouseLeave={hideTip} onBlur={hideTip}>
        <div className="sb-brand">
          {sidebarCollapsed
            ? <img src="/favicon.png" alt="TVET Track" className="sb-brand-mark"/>
            : <span className="sb-brand-word"><img src="/logo.png" alt="TVET Track — Provider Information Management & Reporting Platform" className="sb-brand-logo"/></span>}
        </div>
        <button type="button" className="sb-search" onClick={() => setPaletteOpen(true)}
          aria-label="Search anything" data-tip="Search" data-tip-kbd="⌘K">
          <span className="material-icons-round">search</span>
          <span className="sb-search-text">Search anything</span>
          <kbd>{'⌘ K'}</kbd>
        </button>
        <nav className="sidebar-nav" aria-label="Main">
          {NAV_GROUPS.map(group => {
            const items = visibleNav.filter(i => i.group === group);
            if (!items.length) return null;
            return (
              <div key={group} className="nav-group">
                <div className="nav-section-label">{NAV_GROUP_LABELS[group] || group}</div>
                {items.map(item => {
                  const active = navActive(item.id);
                  return (
                    <button
                      key={item.id}
                      className={`nav-item${active ? ' active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => handleNavigate(item.id)}
                      data-tip={item.label}
                      data-nav={item.id}
                    >
                      <span className="nav-icon material-icons-round">{item.icon}</span>
                      <span className="nav-label">{item.label}</span>
                      {NAV_KEY[item.id] && <kbd className="nav-kbd" aria-hidden="true">G {NAV_KEY[item.id].toUpperCase()}</kbd>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-footer">
          <div className="sb-brand-eco">App from <a href="https://shushant.com.np" target="_blank" rel="noopener noreferrer">Shushant&rsquo;s App Ecosystem</a></div>
          <div className="sb-user" data-tip={`${session.fullName||session.email} · ${session.role}`}>
            {session.photo
              ? <img src={session.photo} alt="" className="sb-avatar"/>
              : <div className="sb-avatar" aria-hidden="true">{(session.fullName||session.email||'?').slice(0,2).toUpperCase()}</div>}
            <div className="sb-user-text">
              <div className="sb-user-name">{session.fullName||session.email}</div>
              <div className="sb-user-role">{session.role}</div>
            </div>
            <div className="sb-user-actions">
              <button type="button" className="sb-icon-btn" title="Change password" aria-label="Change password" onClick={()=>setShowChangePwd(true)}>
                <span className="material-icons-round">lock</span>
              </button>
              <button type="button" className="sb-icon-btn is-danger" title="Sign out" aria-label="Sign out" onClick={handleLogout}>
                <span className="material-icons-round">logout</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {navTip && sidebarCollapsed && (
        <div className="nav-tip" role="tooltip" style={{ top: navTip.y }}>
          {navTip.text}{navTip.kbd && <kbd>{navTip.kbd}</kbd>}
        </div>
      )}

      {/* Main */}
      <div className="main" id="main" role="main">
        <div className="topbar">
          <button className="topbar-hamburger" onClick={()=>setMobileSidebarOpen(o=>!o)}
            aria-label={mobileSidebarOpen?'Close menu':'Open menu'}
            aria-expanded={mobileSidebarOpen}>
            <span className="material-icons-round" style={{fontSize:22}}>menu</span>
          </button>
          {/* A quiet breadcrumb, as in the reference: where you are, not a
              second copy of the page's own title. */}
          <nav className="crumbs" aria-label="Breadcrumb">
            <span className="material-icons-round" aria-hidden="true">{currentNav?.icon || 'dashboard'}</span>
            {screen === 'detail' && selectedInstitute ? (<>
              <button type="button" className="crumb-group-btn"
                onClick={()=>{ go('institutes'); setScreen('institutes'); }}>Institutes</button>
              <span className="crumb-sep">/</span>
              <span className="crumb-page">{selectedInstitute.acronym || selectedInstitute.name}</span>
            </>) : (<>
              <span className="crumb-group">{CRUMB_GROUP[currentNav?.group] || currentNav?.group || 'TVETtrack'}</span>
              <span className="crumb-sep">/</span>
              <span className="crumb-page" aria-current="page">{pageTitles[screen] || currentNav?.label}</span>
            </>)}
          </nav>
          <div className="topbar-actions">
            {/* Only where the page has no Add of its own — Institutes carries
                one in its header, so offering it here too showed it twice. */}
            {((screen === 'dashboard' && (isAdmin || isShortlistOnly)) || (screen === 'shortlisting' && isShortlistOnly)) && (
              <button className="btn btn-primary btn-sm" onClick={()=>setShowAddInstitute(true)}>
                <span className="material-icons-round">add</span>
                Add institute
              </button>
            )}
            <button type="button" className="tb-icon-btn" title="Search  (⌘K)" aria-label="Search" onClick={()=>setPaletteOpen(true)}>
              <span className="material-icons-round">search</span>
            </button>
          </div>
        </div>

        <div className="page-content">
          {SHELL_TITLED[screen] && (
            <header className="shell-head">
              <div style={{flex:1, minWidth:0}}>
                <h1 className="page-title">{pageTitles[screen]}</h1>
                <div className="shell-head-sub">{SHELL_TITLED[screen]}</div>
              </div>
            </header>
          )}
          {/* One boundary for every lazily-loaded screen below, so navigating
              shows a single consistent placeholder instead of each screen
              inventing its own. */}
          <Suspense fallback={
            <div style={{display:'flex',alignItems:'center',justifyContent:'center',gap:10,padding:'56px 24px',color:'var(--text3)'}}>
              <span className="material-icons-round spin" style={{fontSize:20}}>sync</span>
              <span style={{fontSize:14}}>Loading…</span>
            </div>
          }>
          {screen === 'dashboard' && !isShortlistOnly && <Dashboard institutes={institutes} isEditor={isEditor} onNavigate={(s, inst, tab)=>{ if(inst) handleSelectInstitute(inst).then(()=>{ if(tab) setJumpToTab(tab); }); else setScreen(s); }}/>}
          {screen === 'dashboard' && isShortlistOnly && <ShortlistDashboard institutes={institutes} onNavigate={(inst) => { handleSelectInstitute(inst); }}/>}
          {screen === 'institutes' && <InstituteList institutes={(isShortlistOnly ? institutes : isAdmin ? institutes : institutes.filter(i => !i.isShortlistingOnly))} onSelect={handleSelectInstitute} onAdd={(isAdmin || isShortlistOnly) ? ()=>setShowAddInstitute(true) : null} initialSearch={globalSearch} isShortlistOnly={isShortlistOnly}/>}
          {screen === 'detail' && selectedInstitute && (
            <InstituteDetail
              key={selectedInstitute.id}
              institute={selectedInstitute}
              clients={clients}
              onUpdateClients={handleUpdateClients}
              onBack={()=>{ go('institutes'); setScreen('institutes'); setJumpToTab(null); }}
              onUpdate={handleUpdateInstitute}
              onRefresh={handleRefreshInstitute}
              onDelete={handleDeleteInstitute}
              token={token}
              isAdmin={isAdmin}
              isEditor={isEditor}
              isSuperAdmin={isSuperAdmin}
              isShortlistOnly={isShortlistOnly}
              jumpToTab={jumpToTab}
              onAddNSTB={()=>{ setNstbAddInstitute(selectedInstitute); go(`nstbAdd/${selectedInstitute.id}`); setScreen('nstbAdd'); }}
            />
          )}
          {screen === 'nstbAdd' && nstbAddInstitute && (
            <NSTBBulkPage
              instituteName={nstbAddInstitute.name}
              onSave={async (rows) => {
                await Promise.all(rows.map(row => api('POST', '/nstb', nstbToAPI(row, nstbAddInstitute.id), token)));
                await handleRefreshInstitute(nstbAddInstitute.id);
                go(`detail/${nstbAddInstitute.id}`); setScreen('detail');
              }}
              onBack={()=>{ go(`detail/${nstbAddInstitute.id}`); setScreen('detail'); }}
            />
          )}
          {HUB_SCREENS.includes(screen) && !isShortlistOnly && (
            <InsightsHub tab={screen} onTab={handleNavigate} clients={clients}
              institutes={institutes}
              checkInstitutes={isAdmin ? institutes : institutes.filter(i => !i.isShortlistingOnly)}
              showAnalytics={!isEditor}
              docInstitutes={isAdmin ? institutes : institutes.filter(i => !i.isShortlistingOnly)} token={token}
              onOpenInstitute={handleSelectInstitute}
              onOpenInstituteAt={(inst, t) => handleSelectInstitute(inst).then(() => { if (t) setJumpToTab(t); })}/>
          )}
          {screen === 'documents' && isShortlistOnly && (
            <DocumentsCentre
              institutes={isShortlistOnly ? institutes : isAdmin ? institutes : institutes.filter(i => !i.isShortlistingOnly)}
              token={token}
              onOpenInstitute={(inst, t) => handleSelectInstitute(inst).then(() => { if (t) setJumpToTab(t); })}/>
          )}
          {screen === 'clients' && (
            <ClientsView clients={clients} token={token}
              onGoToMasterData={() => handleNavigate('master')}/>
          )}
          {screen === 'shortlisting' && <Suspense fallback={<div style={{padding:40,textAlign:'center',color:'var(--text3)'}}>Loading…</div>}><Shortlisting institutes={institutes} clients={clients} isAdmin={isAdmin} isEditor={isEditor} isShortlistOnly={isShortlistOnly} isSuperAdmin={isSuperAdmin} token={token} tab={subRoute === 'contracts' ? 'contracts' : 'lists'} onTab={(t) => handleNavigate(t === 'contracts' ? 'shortlisting/contracts' : 'shortlisting')}/></Suspense>}
          {screen === 'master' && (isAdmin || isEditor) && <MasterData institutes={institutes} initialTab={subRoute} onViewHandled={viewHandled} onTabChange={(t)=>handleNavigate(t==='clients'?'master':'master/'+t)} onGoToClients={()=>handleNavigate('clients')} clients={clients} onUpdateClients={handleUpdateClients} token={token} isAdmin={isAdmin} isEditor={isEditor} isSuperAdmin={isSuperAdmin}/>}
          {screen === 'master' && !isAdmin && !isEditor && (
            <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',height:'60%',gap:12,color:'var(--text3)'}}>
              <span className="material-icons-round" style={{fontSize:40, color:'var(--text3)', opacity:.5}}>lock</span>
              <div style={{fontSize:16,fontWeight:600,color:'var(--text2)'}}>Access restricted</div>
              <div style={{fontSize:13}}>Admin role required to manage master data.</div>
            </div>
          )}
          {screen === 'styleguide' && <Suspense fallback={<div style={{padding:40}}/>}><StyleGuide/></Suspense>}
          {screen === 'tenders' && canAccessTenders && (
            <TendersView institutes={institutes} clients={clients} canAccessPool={canAccessHr} onGoToReports={() => handleNavigate('reports')}/>
          )}
          {screen === 'tenders' && !canAccessTenders && (
            <div className="empty-state">
              <div className="empty-state-icon">
                <span className="material-icons-round" style={{fontSize:42, color:'var(--text3)', opacity:.4}}>lock</span>
              </div>
              <div className="empty-state-title">Tenders are not open to you</div>
              <div className="empty-state-body">
                Bids, pricing and proposed teams are shown only to people given access.
                Ask an administrator to enable it for your account.
              </div>
            </div>
          )}
          {screen === 'hr' && canAccessHr && <TrainerPool isAdmin={isAdmin} isSuperAdmin={isSuperAdmin} initialView={subRoute} onViewHandled={viewHandled}/>}
          {screen === 'hr' && !canAccessHr && (
            <div className="empty-state">
              <div className="empty-state-icon">
                <span className="material-icons-round" style={{fontSize:42, color:'var(--text3)', opacity:.4}}>lock</span>
              </div>
              <div className="empty-state-title">The trainer pool is not open to you</div>
              <div className="empty-state-body">
                It holds citizenship numbers, addresses and CVs, so access is granted per person.
                Ask an administrator to enable it for your account.
              </div>
            </div>
          )}
          {screen === 'users' && isAdmin && <UserManagement institutes={institutes} isSuperAdmin={isSuperAdmin}/>}
          {screen === 'users' && !isAdmin && (
            <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',height:'60%',gap:12,color:'var(--text3)'}}>
              <span className="material-icons-round" style={{fontSize:40, color:'var(--text3)', opacity:.5}}>lock</span>
              <div style={{fontSize:16,fontWeight:600,color:'var(--text2)'}}>Access restricted</div>
              <div style={{fontSize:13}}>Admin role required to manage users.</div>
            </div>
          )}
          {!KNOWN_SCREENS.includes(screen) && (
            <div className="empty-state">
              <div className="empty-state-icon">
                <span className="material-icons-round" style={{fontSize:42, color:'var(--text3)', opacity:.4}}>explore_off</span>
              </div>
              <div className="empty-state-title">That page does not exist</div>
              <div className="empty-state-body">
                The address <code>/{screen}</code> is not part of TVET Track. It may have been typed wrongly or the link is out of date.
              </div>
              <button className="btn btn-primary" onClick={() => handleNavigate('dashboard')}>Go to the dashboard</button>
            </div>
          )}
          </Suspense>
        </div>
      </div>

      {/* Global modals. The form is a lazy chunk and sits outside the page's
          <Suspense>, so opening it before its code had loaded — Add institute
          on the Dashboard, first thing after signing in — suspended with no
          boundary, and React unmounted the whole app to a blank page. */}
      {showAddInstitute && (
        <Suspense fallback={null}>
          <InstituteForm onSave={handleAddInstitute} onClose={()=>setShowAddInstitute(false)} isSuperAdmin={isAdmin}/>
        </Suspense>
      )}
      {showChangePwd && <ChangePasswordModal onClose={()=>setShowChangePwd(false)}/>}
      {/* Bridged through window rather than props so the palette stays decoupled
          from this component's navigation internals. */}
      <CommandPalette
        open={paletteOpen}
        onClose={()=>setPaletteOpen(false)}
        institutes={institutes}
        clients={clients}
        actions={[
          // Every screen the current role can reach, plus the Master data tabs,
          // which are otherwise two clicks deep and unsearchable. `keywords`
          // exist so people can type what they call the thing — "eoi",
          // "bolpatra", "renewal", "vat" — rather than the label we chose.
          ...((isAdmin || isShortlistOnly) ? [{ id:'a-inst', label:'Add institute', icon:'add_business',
            group:'Create', keywords:'new firm add register',
            run:()=>setShowAddInstitute(true) }] : []),
          ...((isAdmin || isEditor) ? [{ id:'a-newclient', label:'Add client', icon:'person_add',
            group:'Create', keywords:'new client employer organisation ministry board add register',
            run:()=>handleNavigate('master/newclient') }] : []),
          ...((canAccessTenders && !isShortlistOnly) ? [{ id:'a-newtender', label:'New tender', icon:'post_add',
            group:'Create', keywords:'new bid eoi rfp notice proposal start create',
            run:()=>handleNavigate('tenders/new') }] : []),
          ...(canAccessHr && (isAdmin || isEditor) ? [{ id:'a-newperson', label:'Add trainer or staff', icon:'person_add_alt',
            group:'Create', keywords:'new person trainer staff support cv hr pool add register enter',
            run:()=>handleNavigate('hr/new') }] : []),

          { id:'a-dash',  label:'Dashboard',  icon:'dashboard',       group:'Go to',
            keywords:'home overview start', run:()=>handleNavigate('dashboard') },
          { id:'a-insts', label:'Institutes', icon:'account_balance', group:'Go to',
            keywords:'firms companies training centers providers', run:()=>handleNavigate('institutes') },
          ...(!isShortlistOnly ? [
            { id:'a-clients', label:'Clients', icon:'apartment', group:'Go to',
              keywords:'organisations organizations donors employers engagement',
              run:()=>handleNavigate('clients') },
          ] : []),
          ...(!isEditor && !isShortlistOnly ? [
            { id:'a-summary', label:'Compliance & Reports — Summary', icon:'insights', group:'Go to',
              keywords:'statistics totals figures trainees', run:()=>handleNavigate('summary') },
            { id:'a-compare', label:'Compliance & Reports — Comparison', icon:'compare_arrows', group:'Go to',
              keywords:'compare side by side jv joint venture', run:()=>handleNavigate('comparison') },
          ] : []),
          ...(!isShortlistOnly ? [
            { id:'a-reports', label:'Reports', icon:'description', group:'Go to',
              keywords:'eoi bolpatra docx export generate helvetas enssure tools consumables',
              run:()=>handleNavigate('reports') },
            { id:'a-renewals', label:'Compliance & Reports — Renewals', icon:'insights', group:'Go to',
              keywords:'renewal expiry overdue tax clearance nstb affiliation lapsed',
              run:()=>handleNavigate('renewals') },
          ] : []),
          { id:'a-docs', label:'Documents', icon:'folder_shared', group:'Go to',
            keywords:'ocr vat ctevt registration paperwork files uploads',
            run:()=>handleNavigate('documents') },
          ...(!isEditor && !isShortlistOnly ? [
            { id:'a-projcomp', label:'Compliance & Reports — Project match', icon:'fact_check', group:'Go to',
              keywords:'project compliance match firms criteria eligibility bid shortlist jv',
              run:()=>handleNavigate('compliance') },
          ] : []),
          { id:'a-shortlist', label:'Shortlisting', icon:'playlist_add_check', group:'Go to',
            keywords:'standing list nea letters roster', run:()=>handleNavigate('shortlisting') },
          { id:'a-quotes', label:'Contracts & quotations', icon:'request_quote', group:'Go to',
            keywords:'quote quotations bid price contract award', run:()=>handleNavigate('shortlisting/contracts') },
          ...(!isShortlistOnly ? [{ id:'a-quality', label:'Compliance & Reports — Data quality', icon:'rule', group:'Go to',
            keywords:'missing gaps incomplete blank problems', run:()=>handleNavigate('quality') }] : []),
          ...(canAccessTenders ? [
            { id:'a-tenders', label:'Tenders', icon:'gavel', group:'Go to',
              keywords:'bid eoi rfp notice bidder joint venture proposal', run:()=>handleNavigate('tenders') },
          ] : []),
          ...(canAccessHr ? [
            { id:'a-pool', label:'Human Resources', icon:'co_present', group:'Go to',
              keywords:'trainers staff people cv nstb tot hr human resources', run:()=>handleNavigate('hr') },
            { id:'a-pool-rules', label:'Qualification rules', icon:'rule_folder', group:'Go to',
              keywords:'rules degree diploma grants trades qualify nstb tot level who can train', run:()=>handleNavigate('hr/rules') },
            // Reviewing is an admin job; the queue is the pool filtered to people waiting.
            ...(isAdmin ? [{ id:'a-pool-verify', label:'Verify trainers', icon:'verified_user', group:'Go to',
              keywords:'verify review trainees trainers staff pending waiting approve confirm check sign off queue',
              run:()=>handleNavigate('hr/review') }] : []),
          ] : []),
          ...((isAdmin || isEditor) ? [{ id:'a-master', label:'Master data', icon:'category', group:'Go to',
            keywords:'lists settings setup', run:()=>handleNavigate('master') }] : []),
          ...((isAdmin || isEditor) ? [{ id:'m-office', label:'Office setup', icon:'business', group:'Master data',
            keywords:'premises equipment infrastructure 4b furniture', run:()=>handleNavigate('master/office') }] : []),
          ...(isAdmin ? [{ id:'a-users', label:'User Management', icon:'manage_accounts', group:'Go to',
            keywords:'accounts roles permissions access', run:()=>handleNavigate('users') }] : []),

          ...((isAdmin || isEditor) ? [
            { id:'m-tools', label:'Tools & consumables', icon:'construction', group:'Master data',
              keywords:'tools consumables equipment materials stationery safety',
              run:()=>handleNavigate('master/tools') },
            { id:'m-occ', label:'Occupations', icon:'work', group:'Master data',
              keywords:'trades courses skills sectors levels', run:()=>handleNavigate('master/occupations') },
            { id:'m-cli', label:'Client records', icon:'contact_page', group:'Master data',
              keywords:'add edit client organisation', run:()=>handleNavigate('master/clients') },
            { id:'m-tt', label:'Training types', icon:'school', group:'Master data',
              keywords:'short term long term type', run:()=>handleNavigate('master/training_types') },
            ...(isSuperAdmin ? [
              { id:'m-fy', label:'Fiscal years', icon:'event', group:'Master data',
                keywords:'fy year bikram sambat current', run:()=>handleNavigate('master/fiscal_years') },
              { id:'m-loc', label:'Locations', icon:'place', group:'Master data',
                keywords:'province district palika local level municipality',
                run:()=>handleNavigate('master/locations') },
            ] : []),
          ] : []),
          { id:'u-pwd', label:'Change password', icon:'lock', group:'Account',
            keywords:'password security sign in change reset', run:()=>setShowChangePwd(true) },
          { id:'u-out', label:'Sign out', icon:'logout', group:'Account',
            keywords:'log out logout exit leave', run:()=>handleLogout() },
        ]}
      />
    </div>
    </>
  );
}

export default App;
