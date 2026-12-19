import { useState, useEffect, useCallback } from 'react';
import { ErrorBanner } from '../ui/Modal.jsx';
import { Btn } from '../../md.jsx';
import { confirmDialog, toast } from '../ui/Feedback.jsx';
import { formatCvDate, todayISO } from '../../reports/cvDate.js';
import { getSession } from '../../utils/auth.js';
import { api } from '../../utils/api.js';
import cv from '../../reports/cv.jsx';
import { defaultFamilyFor } from '../../reports/catalog.js';
import { STATUSES, BLANK_TENDER, noticeOf, teamProgress } from './common.js';
import NoticeStep from './NoticeStep.jsx';
import RequirementsStep from './RequirementsStep.jsx';
import TenderSummary from './TenderSummary.jsx';
import BidderSettings from './BidderSettings.jsx';
import TenderFiles from './TenderFiles.jsx';
import ChecklistHome from './ChecklistHome.jsx';
import BiddersStep from './BiddersStep.jsx';
import TeamStep from './TeamStep.jsx';
import SubmitStep from './SubmitStep.jsx';
import CopyTender from './CopyTender.jsx';
import FormsPack from './FormsPack.jsx';
import EoiLetters from './EoiLetters.jsx';
import TenderHistory from './TenderHistory.jsx';
import { bidderParts, partsDone, PART_KEYS, bidderSteps } from './bidderFlow.js';
import { letterSections, lettersHTML, combinePrint } from './bidderPdf.js';
import { fitSections } from '../../utils/eoiLettersPrint.js';
import { stepSlug, bidderSlugs, bidderFromKey, partFromSlug, PART_URL, tenderPath, BIDDER_STEPS, bidderStepSlug, tabFromSlug } from './addresses.js';
import { parseDeadline } from './kpis.js';
import { buildPackZip } from './packZip.js';
import { submitProblems, packNote } from './pack.js';
import { saveAs } from 'file-saver';
import DocumentsStep from './DocumentsStep.jsx';
import { DOCS_STEP, checklistFigures } from './checklistStatus.js';
import BidderStepBar from './BidderStepBar.jsx';
import FirmDataCheck, { tenderGapCount, bidderFirms } from './FirmDataCheck.jsx';
import { useFirmFacts } from '../../utils/useFirmFacts.js';
import Select from '../ui/Select.jsx';
import { openPendingWindow, showHtml, printWhenReady } from '../../utils/safeWindow.js';

/**
 * One tender, worked through in the order the work happens.
 *
 * A page rather than a modal: a bid is worked on for days, across five kinds
 * of question, and a dialog stacked on a list made every one of them feel like
 * a detour. The rail says which step is in hand and what each still needs; the
 * panel shows only that step.
 */
export default function TenderWorkspace({ tenderId, startAt, bidderKey = null, bidderTab = 'team', onOpenBidder, clients, institutes, defaultFirmId = '', occupations, pool, canAccessPool = true, token,
                                          onBack, onOpen, onListChanged, onAddClient, onPrepareReport }) {
  const [tender, setTender] = useState(tenderId ? null : { ...BLANK_TENDER });
  const [variants, setVariants] = useState([]);
  // Which bidder's page the address names (a name, or an older numeric id), once the tender is loaded.
  const bidderId = bidderKey && tender ? (bidderFromKey(tender.bidders || [], String(bidderKey))?.id ?? null) : null;
  // Simple by default: the choices a first-time user can leave alone are tucked away.
  const [advanced, setAdvancedState] = useState(() => { try { return localStorage.getItem('tvettrack_advanced') === '1'; } catch { return false; } });
  const setAdvanced = (v) => { setAdvancedState(v); try { localStorage.setItem('tvettrack_advanced', v ? '1' : '0'); } catch { /* ignore */ } };
  const [step, setStep] = useState(1);
  // On a bidder's own page: team or documents (the address ends /docs or one of the document parts).
  const [bTab, setBTab] = useState(() => { const p = window.location.pathname.split('/'); return tabFromSlug(p[5], p[6]); });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeBidder, setActiveBidder] = useState(null);
  // Which part of the bidder's documents is open (forms, cvs, doc, pack); null = the first one still to do.
  const [part, setPart] = useState(null);
  // One format per notice: every bidder answers it in the format the client set.
  const [docFamily, setDocFamily] = useState(null);
  const [copying, setCopying] = useState(false);
  // The EOIs and RFPs built for this tender and saved to it.
  const [docs, setDocs] = useState([]);
  // The forms the notice asks for and its requirements checklist.
  const { facts: firmFacts } = useFirmFacts(token);
  const [forms, setForms] = useState([]);
  const [reqs, setReqs] = useState([]);
  const [reqDocs, setReqDocs] = useState([]);
  const [events, setEvents] = useState([]);
  const [templates, setTemplates] = useState([]);
  const canWrite = ['admin', 'editor', 'superadmin', 'shortlist'].includes(getSession()?.role);
  const loadPack = useCallback(async (id) => {
    try { setForms(await api('GET', `/tenders/${id}/forms`, null, token) || []); } catch { setForms([]); }
    try { setReqs(await api('GET', `/tenders/${id}/requirements`, null, token) || []); } catch { setReqs([]); }
    try { setReqDocs(await api('GET', `/tenders/${id}/requirement-docs`, null, token) || []); } catch { setReqDocs([]); }
    try { setEvents(await api('GET', `/tenders/${id}/events`, null, token) || []); } catch { setEvents([]); }
    try { setTemplates(await api('GET', '/tenders/templates', null, token) || []); } catch { setTemplates([]); }
  }, [token]);
  /** Record something done on this tender, then refresh the history. */
  const logEvent = async (text) => {
    try { await api('POST', `/tenders/${tender.id}/events`, { text }, token); setEvents(await api('GET', `/tenders/${tender.id}/events`, null, token) || []); } catch { /* history is a convenience */ }
  };
  /** Stop and ask before a bid is marked submitted over open items. True to go on. */
  const okToSubmit = async (what) => {
    const problems = submitProblems(forms, reqs);
    if (!problems.length) return true;
    return confirmDialog({
      title: `Mark ${what} as submitted?`,
      message: `Still open: ${problems.join('; ')}. You can go on and mark it submitted anyway.`,
      confirmLabel: 'Mark submitted anyway',
    });
  };
  const saveTemplate = async (name) => {
    try { await api('POST', `/tenders/${tender.id}/save-as-template`, { name }, token); await loadPack(tender.id); toast('Saved as a template.'); }
    catch (e) { setErr(e.message || 'Could not save the template.'); }
  };
  const applyTemplate = async (id) => {
    try { const r = await api('POST', `/tenders/${tender.id}/apply-template`, { template_id: id }, token); await loadPack(tender.id); toast(`${r.added} checklist item${r.added === 1 ? '' : 's'} added.`); }
    catch (e) { setErr(e.message || 'Could not apply the template.'); }
  };
  /** Everything for one bidder in a single zip: the CV pack, the saved EOI/RFP, and a cover note. */
  const downloadPack = async (bidder) => {
    setBusy(true); setErr('');
    try {
      const files = [];
      const names = [];
      const pack = await api('GET', `/tenders/${tender.id}/cv?bidder_id=${bidder.id}`, null, token);
      if (pack.cvs.length) {
        pack.tender = { ...pack.tender, cv_date: formatCvDate(todayISO(), 'bs') };
        const made = await cv.downloadDOCX(pack, { letters: true, capture: true });
        files.push({ name: made.name, blob: made.blob }); names.push(made.name);
      }
      const mine = docs.filter(d => d.bidder_id === bidder.id && d.kind === tender.stage);
      if (mine[0]) {
        const res = await fetch(`/api/tenders/${tender.id}/documents/${mine[0].id}/download`, { headers: { Authorization: `Bearer ${token}` } });
        if (res.ok) { files.push({ name: mine[0].file_name, blob: await res.blob() }); names.push(mine[0].file_name); }
      }
      // The documents attached to the checklist, one folder per line, in checklist order.
      let n = 0;
      for (const r of reqs) {
        const mine = reqDocs.filter(d => d.requirement_id === r.id);
        if (!mine.length) continue;
        n++;
        for (const d of mine) {
          try {
            const res = await fetch(`/api/tenders/${tender.id}/requirement-docs/${d.id}/file?download=1`, { headers: { Authorization: `Bearer ${token}` } });
            if (!res.ok) continue;
            const path = `Documents/${String(n).padStart(2, '0')} ${r.label.slice(0, 60)}/${d.file_name || d.label}`;
            files.push({ name: path, blob: await res.blob(), folders: true }); names.push(path);
          } catch { /* a file that cannot be read is left out of the pack */ }
        }
      }
      if (!files.length) { setErr(`Nothing to put in a pack for ${bidder.display_name} yet: no team and no saved ${tender.stage}.`); return; }
      files.push({ name: 'Pack note.txt', text: packNote(tender, forms, reqs, names) });
      const zip = await buildPackZip(files);
      const base = `${(tender.title || 'tender').replace(/[^\w\s-]/g, '').trim().slice(0, 40) || 'tender'} — ${bidder.display_name} — ${tender.stage} pack.zip`;
      saveAs(zip, base);
      await logEvent(`Downloaded the ${tender.stage} pack for ${bidder.display_name} (${names.length} file${names.length === 1 ? '' : 's'})`);
    } catch (e) { setErr(e.message || 'Could not build the pack.'); }
    finally { setBusy(false); }
  };
  const changeForm = async (key, patch) => {
    try { await api('PUT', `/tenders/${tender.id}/forms/${key}`, patch, token); await loadPack(tender.id); }
    catch (e) { setErr(e.message || 'Could not save that form.'); }
  };
  const addReqs = async (items) => {
    try { await api('POST', `/tenders/${tender.id}/requirements`, { items }, token); await loadPack(tender.id); }
    catch (e) { setErr(e.message || 'Could not add that.'); }
  };
  const updateReq = async (rid, patch) => {
    try { await api('PUT', `/tenders/${tender.id}/requirements/${rid}`, patch, token); await loadPack(tender.id); }
    catch (e) { setErr(e.message || 'Could not save that.'); }
  };
  const removeReq = async (rid) => {
    try { await api('DELETE', `/tenders/${tender.id}/requirements/${rid}`, null, token); await loadPack(tender.id); }
    catch (e) { setErr(e.message || 'Could not remove that.'); }
  };
  const attachDocs = async (rid, items) => {
    setReqDocs(await api('POST', `/tenders/${tender.id}/requirements/${rid}/docs`, { items }, token) || []);
    await loadPack(tender.id);
  };
  const attachBidDocs = async (items) => {
    setReqDocs(await api('POST', `/tenders/${tender.id}/bid-docs`, { items }, token) || []);
    await loadPack(tender.id);
  };
  const setBidYears = async (years) => {
    try { const r = await api('PUT', `/tenders/${tender.id}/bid-years`, { years }, token); setTender(t => ({ ...t, bid_fiscal_years: r.years })); }
    catch (e) { setErr(e.message || 'Could not save the years.'); }
  };
  const detachDoc = async (docId) => {
    try { await api('DELETE', `/tenders/${tender.id}/requirement-docs/${docId}`, null, token); await loadPack(tender.id); }
    catch (e) { setErr(e.message || 'Could not detach that.'); }
  };
  const loadDocs = useCallback(async (id) => {
    try { setDocs(await api('GET', `/tenders/${id}/documents`, null, token) || []); } catch { setDocs([]); }
  }, [token]);

  const load = useCallback(async (id, { chooseStep = false } = {}) => {
    const t = await api('GET', `/tenders/${id}`, null, token);
    // Every bidding firm's wording plus the shared library, fetched once.
    const ids = [...new Set((t.bidders || []).flatMap(b => (b.firms || []).map(f => f.institute_id)))];
    const packs = await Promise.all(ids.length
      ? ids.map(i => api('GET', `/tenders/cv-variants?institute_id=${i}`, null, token))
      : [api('GET', '/tenders/cv-variants', null, token)]);
    const seen = new Map();
    for (const list of packs) for (const v of (list || [])) seen.set(v.id, v);
    setVariants([...seen.values()]);
    setTender(t);
    loadDocs(id);
    loadPack(id);
    setActiveBidder(a => (t.bidders || []).some(b => b.id === a) ? a : (t.bidders?.[0]?.id ?? null));
    setDocFamily(f => f || defaultFamilyFor(t.stage));
    // An existing tender opens on its checklist; where to go next is one click.
    if (chooseStep) setStep(0);
    return t;
  }, [token, loadDocs, loadPack]);

  useEffect(() => {
    if (!tenderId) { setTender({ ...BLANK_TENDER }); setStep(1); return; }
    setTender(null); setErr('');
    // Normally where the work stands; a fresh copy opens on its notice instead,
    // since its reference number and deadline are the first thing it lacks.
    load(tenderId, { chooseStep: !startAt && !bidderKey })
      .then((t) => {
        if (startAt) setStep(startAt);
        // /tenders/<id>/<step>/<bidder>: which bidder's flow the address points at.
        const inAddress = bidderFromKey(t?.bidders || [], bidderKey ? String(bidderKey) : '');
        if (inAddress) setActiveBidder(inAddress.id);
        const partFromAddress = partFromSlug(window.location.pathname.split('/')[6]);
        if (partFromAddress && PART_KEYS.includes(partFromAddress)) setPart(partFromAddress);
        // The numbered Team and Submit steps (an old link, a report's back button): a bidder's page now.
        if (!bidderKey && (startAt === 4 || startAt === 5) && (t?.bidders || []).length && onOpenBidder) {
          onOpenBidder(t.id, bidderSlugs(t.bidders).get(t.bidders[0].id), startAt === 5 ? 'docs' : 'team');
        }
      })
      .catch(e => setErr(e.message || 'Could not open the tender.'));
  }, [tenderId, startAt, load]);

  // A bidder's page shows that bidder's team or its documents, nothing else.
  useEffect(() => { if (bidderId) setBTab(bidderTab); }, [bidderId, bidderTab]);
  useEffect(() => { if (bidderId) { setActiveBidder(bidderId); setStep(4); } }, [bidderId, bTab]);

  // Keep the address on the step being worked on, so a reload comes back to it. Silent: it changes
  // this history entry, it does not add one, so Back still goes to the list.
  useEffect(() => {
    if (!tender?.id || !window.location.pathname.startsWith('/tenders')) return;
    if (bidderId) {
      const slug = bidderSlugs(tender.bidders || []).get(bidderId);
      const u = `${tenderPath(tender)}/bidders/${slug}/${bidderStepSlug(bTab)}`;
      if (u !== window.location.pathname) window.history.replaceState(window.history.state, '', u);
      return;
    }
    const url = step >= 1 ? `${tenderPath(tender)}/${stepSlug(step)}` : tenderPath(tender);
    if (url !== window.location.pathname) window.history.replaceState(window.history.state, '', url);
  }, [tender?.id, step, activeBidder, part, tender?.bidders, tender?.title, tender?.short_name, bidderId, bTab]);


  if (!tender) {
    return (
      <div className="fade-in">
        <button type="button" className="tw-back" onClick={onBack}>← All tenders</button>
        {err ? <ErrorBanner msg={err} onDismiss={() => setErr('')} /> : <div className="tw-empty">Opening…</div>}
      </div>
    );
  }

  const saved = !!tender.id;
  const bidders = tender.bidders || [];
  const reload = () => load(tender.id);

  /**
   * Save a slice of the tender.
   *
   * The base is the notice's own fields, never the whole object: the server
   * rewrites whichever child lists it is sent, and the detail response carries
   * all of them.
   */
  const patch = async (body, message) => {
    setBusy(true); setErr('');
    try {
      await api('PUT', `/tenders/${tender.id}`, { ...noticeOf(tender), ...body }, token);
      await reload();
      onListChanged();
      if (message) toast(message);
      return true;
    } catch (e) { setErr(e.message || 'Could not save.'); return false; }
    finally { setBusy(false); }
  };

  /** A new tender starts with the firm being worked as already bidding. */
  const startWithFirm = async (id) => {
    const t = await load(id);
    if (defaultFirmId && !(t.bidders || []).length) {
      await api('PUT', `/tenders/${id}`, { ...noticeOf(t), bidders: [{ firms: [{ institute_id: parseInt(defaultFirmId, 10), role: 'Lead' }] }] }, token);
      await load(id);
    }
  };

  const saveNotice = async (form) => {
    if (!saved) {
      const created = await api('POST', '/tenders', { ...form, id: undefined }, token);
      await startWithFirm(created.id);
      onListChanged(created.id);
      toast('Tender created. Next: what it asks for.');
    } else {
      await api('PUT', `/tenders/${tender.id}`, form, token);
      await reload();
      onListChanged();
      toast('Notice saved.');
    }
    setStep(2);
  };

  /** Autosave / Save progress: keeps the step open and demands nothing complete. */
  const saveNoticeProgress = async (form) => {
    if (!String(form.title || '').trim()) throw new Error('Add a title to save on the server — your changes are kept on this device.');
    if (!saved) {
      const created = await api('POST', '/tenders', { ...form, id: undefined }, token);
      await startWithFirm(created.id);
      onListChanged(created.id);
    } else {
      await api('PUT', `/tenders/${tender.id}`, form, token);
      onListChanged();
    }
  };
  const saveRequirementsProgress = async (body) => {
    await api('PUT', `/tenders/${tender.id}`, { ...noticeOf(tender), ...body }, token);
    return reload();
  };

  const saveRequirements = async (body) => {
    await api('PUT', `/tenders/${tender.id}`, { ...noticeOf(tender), ...body }, token);
    await reload();
    onListChanged();
    toast('Requirements saved.');
    setStep(3);
  };

  /** Sends the whole bidder list; the server updates in place and keeps ids. */
  const putBidders = (next, msg) => patch({ bidders: next.map(b => ({
    id: b.id, label: b.label || null, status: b.status || 'Preparing',
    firms: (b.firms || []).map(f => ({ institute_id: f.institute_id, role: f.role })),
  })) }, msg);

  const addBidder = (instIds) => putBidders(
    [...bidders, { firms: instIds.map((id, i) => ({ institute_id: id, role: i ? 'JV Member' : 'Lead' })) }],
    instIds.length > 1 ? 'Joint venture added.' : 'Bidder added.');

  const removeBidder = async (b) => {
    const team = (tender.people || []).filter(p => p.bidder_id === b.id).length;
    const ok = await confirmDialog({
      title: `Remove ${b.display_name}?`,
      message: team
        ? `Its team of ${team} is removed from this tender with it. The people stay in the pool.`
        : 'It has no team yet, so nothing else is lost.',
      confirmLabel: 'Remove', danger: true,
    });
    if (ok) putBidders(bidders.filter(x => x.id !== b.id), `${b.display_name} removed.`);
  };

  const setBidderStatus = async (b, status) => {
    if (status === 'Submitted' && b.status !== 'Submitted' && !(await okToSubmit(b.display_name))) return;
    await putBidders(bidders.map(x => x.id === b.id ? { ...x, status } : x), `${b.display_name}: ${status}.`);
    logEvent(`${b.display_name}: ${status}`);
  };

  const saveTeam = (bidderId, rows) =>
    patch({ people_bidder_id: bidderId, people: rows });

  const makeCVs = async (bidder, mode, letters = true, signing = {}) => {
    setBusy(true); setErr('');
    const w = mode === 'word' ? null : openPendingWindow();   // opened inside the click so it is not blocked
    try {
      const pack = await api('GET', `/tenders/${tender.id}/cv?bidder_id=${bidder.id}`, null, token);
      if (!pack.cvs.length) { w?.close(); setErr(`Nobody is on ${bidder.display_name}’s team yet.`); return; }
      // The signing date, picked in the Submit step, goes on every CV's "Date:" line.
      pack.tender = { ...pack.tender, cv_date: formatCvDate(signing.date, signing.style) };
      if (mode === 'word') { await cv.downloadDOCX(pack, { letters }); return; }
      if (w) { showHtml(w, cv.buildPrintHTML(pack, { letters })); printWhenReady(w); }
    } catch (e) { w?.close(); setErr(e.message || 'Could not build the CVs.'); }
    finally { setBusy(false); }
  };

  /** The bidder's letters as one PDF, from what was approved for this bid. */
  const lettersPdf = async (b) => {
    setBusy(true); setErr('');
    const w = openPendingWindow();
    try {
      const { sections } = await letterSections({ tender, bidder: b, forms, token });
      if (!sections.length) { w?.close(); setErr('This notice asks for no letters.'); return; }
      if (w) { showHtml(w, lettersHTML(sections, `Letters - ${b.display_name}`)); printWhenReady(w, 8000, fitSections); }
    } catch (e) { w?.close(); setErr(e.message || 'Could not build the letters.'); } finally { setBusy(false); }
  };
  const cvsPdf = (b, signing = { date: todayISO(), style: 'bs' }) => makeCVs(b, 'print', true, signing);
  /** The letters and the CVs in one PDF; the saved EOI or RFP is a Word file and is not in it. */
  const combinedPdf = async (b, signing = { date: todayISO(), style: 'bs' }) => {
    setBusy(true); setErr('');
    const w = openPendingWindow();
    try {
      const pack = await api('GET', `/tenders/${tender.id}/cv?bidder_id=${b.id}`, null, token);
      const parts = [];
      if (pack.cvs.length) { pack.tender = { ...pack.tender, cv_date: formatCvDate(signing.date, signing.style) }; parts.push(cv.buildPrintHTML(pack, { letters: true })); }
      const { sections } = await letterSections({ tender, bidder: b, forms, token });
      if (sections.length) parts.push(lettersHTML(sections, 'Letters'));
      if (!parts.length) { w?.close(); setErr('There are no CVs or letters to put in a PDF yet.'); return; }
      if (w) { showHtml(w, combinePrint(parts, `${b.display_name} - ${tender.stage}`)); printWhenReady(w, 8000, fitSections); }
      await logEvent(`Opened the ${tender.stage} PDF for ${b.display_name}`);
    } catch (e) { w?.close(); setErr(e.message || 'Could not build the PDF.'); } finally { setBusy(false); }
  };

  const advance = async () => {
    const short = bidders.filter(b => b.status === 'Shortlisted');
    const ok = await confirmDialog({
      title: 'Take this EOI to RFP?',
      message: `A new RFP stage is created with ${short.map(b => b.display_name).join(', ')}, carrying over `
        + 'the client, the trades, the posts and each team with its wording. The EOI is left exactly as '
        + 'submitted. Its reference number, dates and weights are not copied — those belong to the RFP notice.',
      confirmLabel: 'Create the RFP stage',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const next = await api('POST', `/tenders/${tender.id}/advance`, { stage: 'RFP' }, token);
      onListChanged(next.id);
      await openStage(next.id);
      setStep(1);
      toast('RFP stage created. Add its reference number and deadline.');
    } catch (e) { setErr(e.message || 'Could not create the RFP stage.'); }
    finally { setBusy(false); }
  };

  const openStage = async (id) => {
    setDocFamily(null);
    await load(id, { chooseStep: true });
    onListChanged(id);
  };

  const saveVariant = async (form, existing) => {
    const body = { ...form, institute_id: form.institute_id || null };
    if (existing?.id) await api('PUT', `/tenders/cv-variants/${existing.id}`, body, token);
    else await api('POST', '/tenders/cv-variants', body, token);
    await reload();
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: `Delete “${tender.title}”?`,
      message: 'The tender and everyone proposed on it go with it. The people themselves stay in the pool.',
      confirmLabel: 'Delete', danger: true,
    });
    if (!ok) return;
    try { await api('DELETE', `/tenders/${tender.id}`, null, token); onListChanged(); onBack(); }
    catch (e) { setErr(e.message); }
  };

  const downloadDoc = async (d) => {
    try {
      const res = await fetch(`/api/tenders/${tender.id}/documents/${d.id}/download`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error('Could not download that file.');
      const { saveAs } = await import('file-saver');
      saveAs(await res.blob(), d.file_name);
    } catch (e) { setErr(e.message); }
  };
  const removeDoc = async (d) => {
    const ok = await confirmDialog({ title: 'Remove this saved file?', message: `${d.file_name} is removed from this tender. The firm's records are not touched.`, confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    try { await api('DELETE', `/tenders/${tender.id}/documents/${d.id}`, null, token); await loadDocs(tender.id); toast('Removed.'); }
    catch (e) { setErr(e.message); }
  };

  const steps = railSteps(tender);
  const go = (n) => {
    // Team and Documents live on each bidder's own page.
    if ((n === 4 || n === 5) && !bidderId && saved && bidders.length && onOpenBidder && steps[n - 1] && !steps[n - 1].locked) {
      onOpenBidder(tender.id, bidderSlugs(bidders).get(activeBidder && bidders.some(b => b.id === activeBidder) ? activeBidder : bidders[0].id), n === 5 ? 'docs' : 'team');
      return;
    }
    if (n === 0 || (n === DOCS_STEP && saved) || (steps[n - 1] && !steps[n - 1].locked)) { setStep(n); window.scrollTo?.({ top: 0 }); }
  };
  /** Open a step, and with it whose flow: Team and Documents belong to one bidder each. */
  const goTo = (n, bidder) => {
    if (bidder && (n === 4 || n === 5) && !bidderId && onOpenBidder) { onOpenBidder(tender.id, bidderSlugs(bidders).get(bidder.id), n === 5 ? 'docs' : 'team'); return; }
    if (bidder) setActiveBidder(bidder.id);
    setPart(null); go(n);
  };
  const thisBidder = bidderId ? bidders.find(b => b.id === bidderId) : null;
  const bidderMode = !!thisBidder;
  const toTender = () => onOpen(tender.id, 3);
  const railItems = railItemsFor(tender, steps, docs, forms, activeBidder);

  /** The bar at the foot of every step: back, a note, and the way on. */
  const bSteps = bidderMode ? bidderSteps(tender, thisBidder, docs, forms) : [];
  const bIndex = Math.max(0, BIDDER_STEPS.findIndex(x => x.key === bTab));
  const toBStep = (key) => { setBTab(key); window.scrollTo?.({ top: 0 }); };
  const footer = ({ primary, primaryDisabled, note } = {}) => bidderMode ? (
    <div className="tw-foot">
      <Btn className="btn btn-ghost" onClick={bIndex === 0 ? toTender : () => toBStep(BIDDER_STEPS[bIndex - 1].key)}>{bIndex === 0 ? '← Tender' : `← ${BIDDER_STEPS[bIndex - 1].label}`}</Btn>
      <span className="tw-foot-note">{note}</span>
      {primary || (bIndex < BIDDER_STEPS.length - 1
        ? <Btn className="btn btn-primary" disabled={primaryDisabled || !!bSteps.find(x => x.key === BIDDER_STEPS[bIndex + 1].key)?.locked} onClick={() => toBStep(BIDDER_STEPS[bIndex + 1].key)}>{NEXT_BIDDER[BIDDER_STEPS[bIndex + 1].key] || `Continue to ${BIDDER_STEPS[bIndex + 1].label.toLowerCase()}`} →</Btn>
        : <Btn className="btn btn-primary" onClick={toTender}>Done — back to the tender</Btn>)}
    </div>
  ) : (
    <div className="tw-foot">
      {(step > 1 || (step === 1 && saved)) && <Btn className="btn btn-ghost" onClick={() => go(step === DOCS_STEP ? 3 : step - 1)}>{step === 1 ? '← Overview' : '← Back'}</Btn>}
      <span className="tw-foot-note">{note}</span>
      {primary || (step < steps.length
        ? <Btn className="btn btn-primary" disabled={primaryDisabled} onClick={() => go(step + 1)}>
            {NEXT_STEP[steps[step].label.toLowerCase()] || `Continue to ${steps[step].label.toLowerCase()}`} →</Btn>
        : <Btn className="btn btn-primary" onClick={onBack}>Done</Btn>)}
    </div>
  );

  const client = tender.client_full_name || tender.client_name_manual;
  const stageChain = [
    ...(tender.came_from ? [{ ...tender.came_from, here: false }] : []),
    { id: tender.id, stage: tender.stage, here: true },
    ...(tender.led_to || []).map(c => ({ ...c, here: false })),
  ];

  return (
    <div className="fade-in">
      <div className="tw-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          {bidderMode
            ? <button type="button" className="tw-back" onClick={toTender}>← {tender.title}</button>
            : <button type="button" className="tw-back" onClick={onBack}>← All tenders</button>}
          <h1 className="tw-title">{bidderMode ? thisBidder.display_name : saved ? tender.title : 'New tender'}</h1>
          {bidderMode && (
            <p className="tw-panel-lede" style={{ margin: '2px 0 0' }}>
              {tender.stage}{tender.reference_no ? ` · ${tender.reference_no}` : ''}
              {thisBidder.firms.length > 1 ? ` · joint venture: ${thisBidder.firms.map(f => f.name).join(' + ')}` : thisBidder.firms[0]?.name ? ` · ${thisBidder.firms[0].name}` : ''}
            </p>
          )}
          {saved && !bidderMode && stageChain.length > 1 && (
            <div className="tw-chain" aria-label="Stages of this bid">
              {stageChain.map((s, i) => (
                <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {i > 0 && <span style={{ color: 'var(--text3)' }}>→</span>}
                  <button type="button" className={`tw-stage${s.here ? ' is-here' : ''}`} disabled={s.here}
                    aria-current={s.here ? 'page' : undefined} onClick={() => openStage(s.id)}>
                    {s.stage}{s.here ? '' : s.reference_no ? ` · ${s.reference_no}` : ''}
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
        {bidderMode && (
          <div className="tw-head-actions">
            {bidders.length > 1 && (
              <Select className="tw-in" style={{ width: 'auto' }} aria-label="Another bidder of this tender" value={bidderId}
                onChange={e => onOpenBidder(tender.id, bidderSlugs(bidders).get(Number(e.target.value)), bTab)}>
                {bidders.map(b => <option key={b.id} value={b.id}>{b.display_name}</option>)}
              </Select>
            )}
            <Btn className="btn btn-primary btn-sm" disabled={busy} onClick={() => downloadPack(thisBidder)}
              title="One zip: this bidder's CVs and letters, its saved EOI or RFP, and a note of what is missing">
              <span className="material-icons-round" style={{ fontSize: 15, verticalAlign: 'middle', marginRight: 4 }}>download</span>Generate all</Btn>
          </div>
        )}
        {saved && !bidderMode && (
          <div className="tw-head-actions">
            <Select className="tw-in" style={{ width: 'auto' }} aria-label="Status of this tender"
              value={tender.status || 'Preparing'} disabled={busy}
              onChange={async e => {
                const next = e.target.value;
                if (next === 'Submitted' && tender.status !== 'Submitted' && !(await okToSubmit('this tender'))) return;
                await patch({ status: next }, `Marked ${next}.`);
                logEvent(`Tender marked ${next}`);
              }}>
              {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
            </Select>
            <Btn className="btn btn-secondary btn-sm" onClick={() => setCopying(true)}>
              <span className="material-icons-round" style={{ fontSize: 15, verticalAlign: 'middle', marginRight: 4 }}>
                content_copy</span>Copy</Btn>
            {getSession()?.role === 'superadmin' && (
              <button type="button" className="tw-x" aria-label="Delete this tender" title="Delete this tender"
                onClick={remove}>
                <span className="material-icons-round" style={{ fontSize: 19 }}>delete_outline</span>
              </button>
            )}
          </div>
        )}
      </div>

      {saved && !bidderMode && <TenderSummary compact={step !== 0} tender={tender} docs={docs} forms={forms} reqs={reqs} firmGaps={firmFacts && bidderFirms(tender, firmFacts).length ? tenderGapCount(tender, firmFacts) : null} onGo={(n, bidderId) => goTo(n, bidderId ? bidders.find(b => b.id === bidderId) : null)} />}

      {copying && (
        <CopyTender tender={tender} token={token} onClose={() => setCopying(false)}
          onCopied={(id) => { setCopying(false); onListChanged(); toast('Copied. Add the new notice’s reference number and deadline.'); onOpen(id, 1); }} />
      )}

      {bidderMode && <BidderStepBar steps={bSteps} current={bTab} onStep={toBStep} />}

      <div className={`tw${bidderMode ? ' tw-solo' : ''}`}>
        {!bidderMode && <ol className="tw-rail" aria-label="Steps">
          {saved && (
            <li><button type="button" className={`tw-step tw-step-home${step === 0 ? ' is-current' : ''}`} onClick={() => setStep(0)}
              aria-current={step === 0 ? 'page' : undefined}>
              <span className="tw-step-n"><span className="material-icons-round" style={{ fontSize: 15 }}>home</span></span>
              <span className="tw-step-label">Overview</span>
              <span className="tw-step-sum">What to do next</span>
            </button></li>
          )}
          {railItems.map((it, i) => {
            const { s, n, bidder } = it;
            if (n === 4 || n === 5) return null;   // Team and Documents belong to each bidder's own page, opened from the Bidders step
            const current = step === n && (!bidder || activeBidder === bidder.id);
            return (
              <li key={it.key} className={bidder ? 'tw-step-bidder' : undefined}>
                <button type="button" disabled={s.locked} onClick={() => goTo(n, bidder)}
                  className={`tw-step${current ? ' is-current' : ''}${s.done && !current ? ' is-done' : ''}`}
                  aria-current={current ? 'step' : undefined}
                  aria-label={`Step ${i + 1}, ${s.label}${s.done ? ', done' : ''}: ${s.locked ? s.lockedWhy : s.summary}`}
                  title={s.locked ? s.lockedWhy : `${s.label}: ${s.summary}`}>
                  <span className="tw-step-n">
                    {s.done && !current
                      ? <span className="material-icons-round" style={{ fontSize: 15 }}>check</span>
                      : i + 1}
                  </span>
                  <span className="tw-step-label">{s.label}</span>
                  <span className="tw-step-sum">{s.locked ? s.lockedWhy : s.summary}</span>
                </button>
              </li>
            );
          })}
          {saved && (() => {
            const f = checklistFigures(reqs, reqDocs, tender.submission_date);
            const current = step === DOCS_STEP;
            return (
              <li>
                <button type="button" onClick={() => go(DOCS_STEP)} className={`tw-step${current ? ' is-current' : ''}${f.total && !f.missing && !current ? ' is-done' : ''}`}
                  aria-current={current ? 'step' : undefined} aria-label={`Documents: ${f.text}`} title={`Documents: ${f.text}`}>
                  <span className="tw-step-n">{f.total && !f.missing && !current ? <span className="material-icons-round" style={{ fontSize: 15 }}>check</span> : railItems.filter(x => x.n !== 4 && x.n !== 5).length + 1}</span>
                  <span className="tw-step-label">Documents</span>
                  <span className="tw-step-sum">{f.text}</span>
                </button>
              </li>
            );
          })()}
        </ol>}


        <div className="tw-panel jx">
          {!bidderMode && bidders.length > 1 && (step === 4 || step === 5) && (
            <div className="tw-seg tw-bidder-bar" role="group" aria-label="Whose work" style={{ marginBottom: 14 }}>
              <span className="tw-hint" style={{ alignSelf: 'center', marginRight: 6 }}>Bidder</span>
              {bidderBar(tender, docs, forms).map(({ b, team, docs: d }) => (
                <button key={b.id} type="button" aria-pressed={b.id === (activeBidder ?? bidders[0]?.id)}
                  onClick={() => { setActiveBidder(b.id); setPart(null); }}>
                  {b.display_name}<span className="tw-seg-n">team {team} · docs {d}</span>
                </button>
              ))}
            </div>
          )}
          <ErrorBanner msg={err} onDismiss={() => setErr('')} />
          {step === 0 && saved && <ChecklistHome tender={tender} steps={steps} onOpen={go} advanced={advanced} onAdvanced={setAdvanced} problems={submitProblems(forms, reqs)} />}
          {step === 0 && saved && <TenderFiles tender={tender} token={token} canWrite={canWrite} />}
          {step === 1 && (
            <NoticeStep key="notice" tender={tender} clients={clients}
              onSave={saveNotice} onSaveProgress={saveNoticeProgress} onAddClient={onAddClient} footer={footer} />
          )}
          {step === 1 && (saved
            ? <TenderFiles tender={tender} token={token} canWrite={canWrite} />
            : <section className="tw-panel jx" aria-label="Tender documents" style={{ marginTop: 16 }}>
                <h2 className="tw-panel-title" style={{ margin: 0 }}>Bidding documents</h2>
                <p className="tw-panel-lede" style={{ marginTop: 6 }}>Save the notice first, then add the notice, bidding documents and addenda here.</p>
              </section>)}
          {step === 2 && saved && (
            <RequirementsStep key={tender.id} tender={tender} occupations={occupations} variants={variants} advanced={advanced}
              onSave={saveRequirements} onSaveProgress={saveRequirementsProgress} footer={footer} />
          )}
          {step === 3 && saved && (
            <BiddersStep tender={tender} institutes={institutes} busy={busy}
              onAddBidder={addBidder} onRemoveBidder={removeBidder} onOpenBidder={onOpenBidder ? (b, tab = 'team') => onOpenBidder(tender.id, bidderSlugs(bidders).get(b.id), tab) : null} footer={footer} />
          )}
          {step === DOCS_STEP && saved && !bidderMode && (
            <DocumentsStep reqs={reqs} canWrite={canWrite} onAdd={addReqs} onUpdate={updateReq} onRemove={removeReq} templates={templates} onSaveTemplate={saveTemplate} onApplyTemplate={applyTemplate}
              tenderId={tender.id} token={token} docs={reqDocs} deadline={tender.submission_date} onAttach={attachDocs} onAttachBid={attachBidDocs} years={tender.bid_fiscal_years || []} onYears={setBidYears} onRemoveDoc={detachDoc}
              footer={footer({ primary: <Btn className="btn btn-primary" disabled={!bidders.length} onClick={() => go(4)}>Fill the team →</Btn>, note: !bidders.length ? 'Add a bidder to go on to the team.' : null })} />
          )}
          {bidderMode && thisBidder && bTab === 'details' && (
            <BidderSettings key={thisBidder.id} tender={tender} bidder={thisBidder} token={token} canWrite={canWrite} footer={footer} />
          )}
          {bidderMode && thisBidder && bTab === 'team' && (
            <TeamStep tender={tender} pool={pool} canAccessPool={canAccessPool} variants={variants} token={token} busy={busy}
              institutes={institutes} advanced={advanced}
              activeBidder={activeBidder} setActiveBidder={setActiveBidder}
              onSaveTeam={saveTeam} footer={footer} />
          )}
          {bidderMode && thisBidder && !['details', 'team'].includes(bTab) && (
            <SubmitStep key={thisBidder.id} institutes={institutes} clients={clients} view={bTab} gaps={bSteps.gaps || []} onStep={toBStep}
              tender={tender} token={token} onReloadDocs={() => loadDocs(tender.id)} canWrite={canWrite} busy={busy} activeBidder={thisBidder.id} setActiveBidder={setActiveBidder}
              onDownloadPack={downloadPack} onLettersPdf={lettersPdf} onCombinedPdf={combinedPdf} onCvsPdf={cvsPdf}
              history={bTab === 'submit' ? <TenderHistory events={events} /> : null}
              formsPack={<><FormsPack forms={forms} canWrite={canWrite} onChange={changeForm} /><EoiLetters tender={tender} bidders={[thisBidder]} forms={forms} token={token} canWrite={canWrite} /></>}
              firmCheck={(b) => <FirmDataCheck tender={tender} facts={firmFacts} bidder={bidders.length > 1 ? b : null} />}
              part={part} setPart={setPart} forms={forms} reqs={reqs} variants={variants} advanced={advanced} docs={docs} onDownloadDoc={downloadDoc} onRemoveDoc={removeDoc}
              docFamily={docFamily || defaultFamilyFor(tender.stage)} setDocFamily={setDocFamily}
              onPrepareReport={onPrepareReport} onMakeCVs={makeCVs} onSetBidderStatus={setBidderStatus}
              onAdvance={advance} onOpenStage={openStage} onSaveVariant={saveVariant} footer={footer} />
          )}
        </div>
      </div>
    </div>
  );
}


/**
 * What the rail says about each step.
 *
 * A step is locked only when it has nothing to act on — requirements for a
 * tender that is not saved, a team for no bidder — never merely because an
 * earlier step looks incomplete: a notice with no posts listed can still take
 * bidders and staff.
 */
/** The primary button names what the next step lets you do, not just where it is. */
const NEXT_STEP = { requirements: 'Add what it asks for', bidders: 'Choose the bidders', team: 'Fill the team', submit: 'Prepare and download' };
const NEXT_BIDDER = { cover: 'Choose the cover page', annex: 'Design the annexes', letters: 'Prepare the letters', team: 'Fill the team', cvs: 'Prepare the CVs', doc: 'Build the EOI / RFP', review: 'Review before download', submit: 'Download the pack' };

export function railSteps(t) {
  const saved = !!t.id;
  const bidders = t.bidders || [];
  const positions = t.positions || [];
  const occs = t.occupations || [];
  const people = t.people || [];
  const needSaved = 'Create the tender first';
  const needBidder = 'Add a bidder first';

  const team = bidders.map(b => ({ b, ...teamProgress(positions, people, b.id) }));
  const teamDone = bidders.length > 0 && team.every(x => x.needed ? x.filled >= x.needed : x.people > 0);
  const results = bidders.filter(b => b.status && b.status !== 'Preparing');
  // What the notice still lacks before it counts as done: the three things every later step leans on.
  const noticeGaps = [!String(t.title || '').trim() && 'a title', !(t.client_id || String(t.client_name_manual || '').trim()) && 'a client', parseDeadline(t.submission_date) == null && 'a deadline'].filter(Boolean);

  return [
    { label: 'Notice', done: saved && (noticeGaps.length === 0 || results.length > 0),
      summary: !saved ? 'Title, client and deadline' : noticeGaps.length ? `Needs ${noticeGaps.join(', ')}` : `Due ${t.submission_date}` },
    { label: 'Requirements', done: occs.length > 0 || positions.length > 0, locked: !saved, lockedWhy: needSaved,
      summary: occs.length || positions.length
        ? [occs.length && `${occs.length} trade${occs.length === 1 ? '' : 's'}`,
           positions.length && `${positions.length} post${positions.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')
        : 'Trades and the team it wants' },
    // Your own firm is added when the tender is created, so a bidder alone proves nothing: done once the requirements are in too.
    { label: 'Bidders', done: bidders.length > 0 && (occs.length > 0 || positions.length > 0 || results.length > 0), locked: !saved, lockedWhy: needSaved,
      summary: bidders.length ? bidders.map(b => b.display_name).join(' · ') : 'Firms and joint ventures' },
    { label: 'Team', done: teamDone, locked: !saved || !bidders.length, lockedWhy: saved ? needBidder : needSaved,
      summary: !bidders.length ? 'Who fills each post'
        : team.map(x => x.needed ? `${x.b.display_name} ${x.filled}/${x.needed}` : `${x.b.display_name} ${x.people}`).join(' · ') },
    { label: 'Submit', done: bidders.length > 0 && results.length === bidders.length,
      locked: !saved || !bidders.length, lockedWhy: saved ? needBidder : needSaved,
      summary: !bidders.length ? 'Documents and results'
        : results.length ? `${results.length} of ${bidders.length} results in` : `${t.stage} and CV packs` },
  ];
}

/**
 * What the rail shows. One bidder: the five steps. Several: the three shared steps (Notice,
 * Requirements, Bidders), then a Team and a Documents step for each bidder, so each bidder
 * has its own flow instead of a switch inside a page.
 */
export function railItemsFor(t, steps, docs = [], forms = [], activeId = null) {
  const bidders = t.bidders || [];
  const plain = steps.map((s, i) => ({ key: s.label, n: i + 1, bidder: null, s }));
  if (bidders.length < 2) return plain;
  // Several bidders: the same five steps, but Team and Documents speak for the bidder chosen in the bar below.
  const b = bidders.find(x => x.id === activeId) || bidders[0];
  const tp = teamProgress(t.positions || [], t.people || [], b.id);
  const parts = bidderParts(t, b, docs, forms);
  const result = b.status && b.status !== 'Preparing';
  return [
    ...plain.slice(0, 3),
    { key: 'team', n: 4, bidder: b, s: { ...steps[3], done: tp.needed ? tp.filled >= tp.needed : tp.people > 0,
      summary: tp.needed ? `${tp.filled}/${tp.needed} posts filled` : `${tp.people} proposed` } },
    { key: 'docs', n: 5, bidder: b, s: { ...steps[4], label: 'Documents', done: !!result,
      summary: `${partsDone(parts)} of ${parts.length} done${result ? ` · ${b.status}` : ''}` } },
  ];
}

/** One line per bidder for the bar under the rail: its name and how far its team and documents are. */
export function bidderBar(t, docs = [], forms = []) {
  return (t.bidders || []).map(b => {
    const tp = teamProgress(t.positions || [], t.people || [], b.id);
    const parts = bidderParts(t, b, docs, forms);
    return { b, team: tp.needed ? `${tp.filled}/${tp.needed}` : `${tp.people}`, docs: `${partsDone(parts)}/${parts.length}` };
  });
}

/** Open a tender where its work actually stands, not always at the top. */
export function firstOpenStep(t) {
  const steps = railSteps(t);
  const i = steps.findIndex(s => !s.done && !s.locked);
  return i === -1 ? steps.length : i + 1;
}
