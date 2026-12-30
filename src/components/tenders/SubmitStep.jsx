import { useState } from 'react';
import PrintPack from './PrintPack.jsx';
import Modal, { ErrorBanner } from '../ui/Modal.jsx';
import { Btn, MdTextField, MdSelect, MdOption } from '../../md.jsx';
import REPORT_CATALOG from '../../reports/catalog.js';
import { BIDDER_STATUSES, leadOf } from './common.js';
import Select from '../ui/Select.jsx';
import { CV_FORMATS } from '../../reports/cv.jsx';
import { todayISO, formatCvDate } from '../../reports/cvDate.js';
import { bidderParts, partsDone } from './bidderFlow.js';
import { BIDDER_STEPS } from './addresses.js';
import { submitProblems, packFigures } from './pack.js';
import InlineReport from './InlineReport.jsx';
import CvPeople from './CvPeople.jsx';
import TenderCover from './TenderCover.jsx';
import TenderSeparators from './TenderSeparators.jsx';
import AdDateBox from '../ui/AdDateBox.jsx';

const FIELD_TAG = { detailed_tasks: 'Tasks', key_qualifications: 'Qualifications', adequacy: 'Adequacy', activities: 'Activities' };

/**
 * Step 5 — each bidder's documents, and how it fared.
 *
 * One card per bidder, one row per document. The result sits on the same card
 * because it is what decides the next document: an EOI bidder marked
 * Shortlisted is the one invited to propose.
 */
/** The files already built and saved for one bidder, newest first. */
function SavedDocs({ docs, bidderId, kind, onDownload, onRemove }) {
  const mine = docs.filter(d => d.bidder_id === bidderId && d.kind === kind);
  const [all, setAll] = useState(false);
  if (!mine.length) return null;
  const shown = all ? mine : mine.slice(0, 2);
  const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const size = (n) => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`;
  return (
    <ul className="tw-saved" aria-label={`Saved ${kind} files`}>
      {shown.map((d, i) => (
        <li key={d.id}>
          <span className="material-icons-round" aria-hidden="true">description</span>
          <span className="tw-saved-name">{d.file_name}</span>
          <span className="tw-hint">{i === 0 && !all ? 'Latest · ' : ''}saved {when(d.created_at)}{d.created_by_name ? ` by ${d.created_by_name}` : ''} · {size(d.file_size)}</span>
          <span className="tw-saved-actions">
            <button type="button" className="tw-link" onClick={() => onDownload(d)}>Download</button>
            <button type="button" className="tw-link tw-link-danger" onClick={() => onRemove(d)}>Remove</button>
          </span>
        </li>
      ))}
      {mine.length > 2 && (
        <li><button type="button" className="tw-link" onClick={() => setAll(a => !a)}>
          {all ? 'Show fewer' : `${mine.length - 2} earlier version${mine.length - 2 === 1 ? '' : 's'}`}</button></li>
      )}
    </ul>
  );
}

export default function SubmitStep({ tender, token, busy, variants, advanced = false, docFamily, setDocFamily,
                                     onPrepareReport, onMakeCVs, onSetBidderStatus, docs = [], onDownloadDoc, onRemoveDoc,
                                     onAdvance, onOpenStage, onSaveVariant, onReloadDocs, canWrite, footer, formsPack, history, onDownloadPack,
                                     activeBidder, setActiveBidder, part, setPart, forms = [], reqs = [], firmCheck,
                                     view = null, gaps = [], onStep, onLettersPdf, onCombinedPdf, onCvsPdf, institutes = [], clients = [], printDocs = [] }) {
  // The report builder opens here, inside the tender, for one document of one bidder.
  const [building, setBuilding] = useState(null);
  const openBuilder = (t, kind, b, family) => setBuilding({ kind, bidder: b, family });
  const bidders = tender.bidders || [];
  const isEOI = tender.stage === 'EOI';
  const shortlisted = bidders.filter(b => b.status === 'Shortlisted');
  const [variantModal, setVariantModal] = useState(null);
  // One format for the whole stage, chosen on the Notice step.
  const formatLabel = (CV_FORMATS.find(f => f.id === tender.cv_format)
    || CV_FORMATS.find(f => f.id === (tender.stage === 'RFP' ? 'ppmo_rfp' : 'ppmo_eoi'))).label;
  // The date printed on every CV's signature line: picked per bidder, today until changed.
  const [cvDate, setCvDate] = useState({});
  const [cvDateStyle, setCvDateStyle] = useState('bs');
  const dateOf = (b) => cvDate[b.id] === undefined ? todayISO() : cvDate[b.id];
  // Experience letters follow each CV unless switched off for a bidder.
  const [noLetters, setNoLetters] = useState({});
  const cvCount = (b) => (tender.people || []).filter(p => p.bidder_id === b.id).length;

  /**
   * Whether this bidder can be sent an RFP.
   *
   * On an EOI, only once it is marked Shortlisted — a proposal is invited from
   * a bidder that got through. On an RFP stage it always can: the only bidders
   * there are the ones carried forward because they were shortlisted, and
   * asking for the mark again would lock the very document the stage is for.
   */
  const rfpOpen = (b) => !isEOI || b.status === 'Shortlisted';

  // One bidder at a time: with several, a tab picks whose documents are shown, so a block is never another bidder's.
  const current = bidders.find(b => b.id === activeBidder) || bidders[0];
  const shownBidders = bidders.length > 1 && current ? [current] : bidders;

  const firmIds = [...new Set(bidders.flatMap(b => (b.firms || []).map(f => f.institute_id)))];
  const firmName = (id) => bidders.flatMap(b => b.firms || []).find(f => f.institute_id === id);
  const library = variants.filter(v => !v.institute_id || firmIds.includes(v.institute_id));

  return (
    <div className="jx jx-docs">
      <h2 className="tw-panel-title sr-only">{view ? (BIDDER_STEPS.find(x => x.key === view)?.label || 'Submit') : 'Submit'}</h2>
      {shownBidders.map(b => {
        const lead = leadOf(b);
        const n = cvCount(b);
        const parts = bidderParts(tender, b, docs, forms);
        // Opens on the first part still to do, unless one was chosen (or is in the address).
        const firstOpen = parts.find(x => !x.done && (x.key !== 'forms' || packFigures(forms, []).formsOn > 0))?.key || 'pack';
        const VIEW_PART = { letters: 'forms', cvs: 'cvs', doc: 'doc', cover: 'cover', annex: 'annex', review: 'review', submit: 'submit' };
        const here = view ? VIEW_PART[view] : (parts.some(x => x.key === part) ? part : firstOpen);
        const stageSaved = docs.some(d => d.bidder_id === b.id && d.kind === tender.stage);
        return (
          <div key={b.id} className="tw-bidder">
            {!view && <div className="tw-bidder-head">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="tw-bidder-name">{b.display_name}</div>
                <div className="tw-bidder-firms">
                  {b.firms.length > 1 ? `Joint venture led by ${lead?.name} · ` : ''}{partsDone(parts)} of {parts.length} done
                </div>
              </div>
              <span className="tw-hint">Result</span>
              <Select className="tw-in" style={{ width: 'auto', minWidth: 150 }} aria-label={`Result for ${b.display_name}`}
                value={b.status || 'Preparing'} disabled={busy}
                onChange={e => onSetBidderStatus(b, e.target.value)}>
                {BIDDER_STATUSES.map(st => <option key={st} value={st}>{st}</option>)}
              </Select>
            </div>}

            {!view && <div className="tw-seg jx-parts" role="group" aria-label="Parts of this bidder’s documents">
              {parts.map(x => (
                <button key={x.key} type="button" aria-pressed={x.key === here} onClick={() => setPart?.(x.key)}>
                  {x.done && <span className="material-icons-round" aria-hidden="true" style={{ fontSize: 14, marginRight: 4 }}>check</span>}
                  {x.label}<span className="tw-seg-n">{x.summary}</span>
                </button>
              ))}
            </div>}

            {here === 'forms' && formsPack}
            {here === 'cover' && <TenderCover tender={tender} bidder={b} token={token} canWrite={canWrite !== false} />}
            {here === 'annex' && <TenderSeparators bidder={b} lead={lead} tender={tender} token={token} checklist={reqs.map(r => r.label)} />}

            {here === 'cvs' && (
              <>
                <div className="tw-doc">
                  <span className="tw-doc-name">CV pack</span>
                  <span className="tw-doc-what">
                    {n ? `${n} CV${n === 1 ? '' : 's'} from the Team step${b.firms.length > 1 ? `, in ${lead?.acronym || lead?.name}’s wording` : ''}.`
                      : 'Nobody on this bidder’s team yet.'}
                  </span>
                  <Btn className="btn btn-secondary btn-sm" disabled={busy || !n} onClick={() => onMakeCVs(b, 'print', !noLetters[b.id], { date: dateOf(b), style: cvDateStyle })}>
                    Print</Btn>
                  <Btn className="btn btn-secondary btn-sm" disabled={busy || !n} onClick={() => onMakeCVs(b, 'word', !noLetters[b.id], { date: dateOf(b), style: cvDateStyle })}>
                    Word</Btn>
                </div>
                <div className="tw-opts-body" style={{ marginTop: 8 }}>
                  <span className="tw-hint" title="Set on the Notice step">{formatLabel}</span>
                  <label className="tw-hint" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
                    title="Printed on the signature line of every CV in the pack. Clear it to leave the line blank.">
                    CV date
                    <AdDateBox ariaLabel={`CV date for ${b.display_name}`}
                      value={dateOf(b)} onChange={v => setCvDate(d => ({ ...d, [b.id]: v }))} />
                    <Select className="tw-in" style={{ width: 'auto' }} aria-label="How the CV date is written"
                      value={cvDateStyle} onChange={e => setCvDateStyle(e.target.value)}>
                      <option value="bs">BS</option>
                      <option value="ad">AD</option>
                    </Select>
                    {dateOf(b) && <span style={{ color: 'var(--text3)' }}>→ {formatCvDate(dateOf(b), cvDateStyle)}</span>}
                  </label>
                  <label className="tw-hint" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}
                    title="Each CV followed by the experience letter of each firm of ours it lists">
                    <input type="checkbox" checked={!noLetters[b.id]} onChange={e => setNoLetters(x => ({ ...x, [b.id]: !e.target.checked }))} />
                    Experience letters
                  </label>
                </div>
                <CvPeople tender={tender} bidder={b} token={token} docs={docs} canWrite={canWrite !== false} onSaved={onReloadDocs}
                  signing={{ date: dateOf(b), style: cvDateStyle }}
                  renderSaved={(kind) => <SavedDocs docs={docs} bidderId={b.id} kind={kind} onDownload={onDownloadDoc} onRemove={onRemoveDoc} />} />
              </>
            )}

            {here === 'doc' && building && (
              <InlineReport tender={tender} bidder={building.bidder} kind={building.kind} familyId={building.family} institutes={institutes} clients={clients}
                onClose={() => setBuilding(null)} onSaved={() => { setBuilding(null); onReloadDocs?.(); }} />
            )}

            {here === 'doc' && !building && (
              <>
                <div className="tw-section-head" style={{ marginBottom: 10 }}>
                  <label htmlFor="tender-doc-format" className="tw-section-title" style={{ fontWeight: 600 }}>
                    Format the client asks for</label>
                  {/* The client dictates the format, so it is chosen rather than fixed by
                      the stage — the same choice the Reports menu offers. */}
                  <Select id="tender-doc-format" className="tw-in" style={{ width: 'auto', minWidth: 240 }}
                    value={docFamily} onChange={e => setDocFamily(e.target.value)}>
                    {REPORT_CATALOG.map(fam => <option key={fam.id} value={fam.id}>{fam.label}</option>)}
                  </Select>
                </div>
                {isEOI && (
                  <div className="tw-doc">
                    <span className="tw-doc-name">EOI</span>
                    <span className="tw-doc-what">
                      {b.firms.length > 1
                        ? 'Built from every partner’s experience, lead first.'
                        : `Built from ${lead?.acronym || lead?.name || 'the firm'}’s experience.`}
                    </span>
                    <Btn className={`btn btn-sm ${docs.some(d => d.bidder_id === b.id && d.kind === 'EOI') ? 'btn-secondary' : 'btn-primary'}`}
                      onClick={() => openBuilder(tender, 'EOI', b, docFamily)}>
                      {docs.some(d => d.bidder_id === b.id && d.kind === 'EOI') ? 'Build it again →' : 'Build the EOI →'}</Btn>
                  </div>
                )}
                {isEOI && <SavedDocs docs={docs} bidderId={b.id} kind="EOI" onDownload={onDownloadDoc} onRemove={onRemoveDoc} />}

                {rfpOpen(b) ? (
                  <div className="tw-doc">
                    <span className="tw-doc-name">RFP</span>
                    <span className="tw-doc-what">
                      {isEOI ? 'The technical proposal, set up the same way.' : 'The technical proposal, set up for this bidder.'}
                    </span>
                    <Btn className={`btn btn-sm ${isEOI ? 'btn-secondary' : 'btn-primary'}`}
                      onClick={() => openBuilder(tender, 'RFP', b, docFamily)}>
                      {docs.some(d => d.bidder_id === b.id && d.kind === 'RFP') ? 'Build it again →' : 'Build the RFP →'}</Btn>
                  </div>
                ) : <p className="tw-hint" style={{ margin: '6px 0' }}>The RFP opens once this bidder is marked Shortlisted.</p>}
                <SavedDocs docs={docs} bidderId={b.id} kind="RFP" onDownload={onDownloadDoc} onRemove={onRemoveDoc} />

                <div className="tw-doc">
                  <span className="tw-doc-name">Reports</span>
                  <span className="tw-doc-what">Open another report for this bidder, set up from this notice.</span>
                  <Btn className="btn btn-secondary btn-sm" onClick={() => openBuilder(tender, tender.stage, b, 'detailed')}>Detailed experience</Btn>
                  <Btn className="btn btn-secondary btn-sm" onClick={() => openBuilder(tender, tender.stage, b, 'firmwise')}>Firm-wise summary</Btn>
                </div>
                {!view && <TenderCover tender={tender} bidder={b} token={token} canWrite={canWrite !== false} />}
                {!view && <TenderSeparators bidder={b} lead={lead} tender={tender} token={token} checklist={reqs.map(r => r.label)} collapsed />}
              </>
            )}

            {here === 'review' && (
              <>
                <h3 className="tw-section-title" style={{ margin: '4px 0 8px' }}>What is still missing for {b.display_name}</h3>
                {gaps.length === 0
                  ? <p className="tw-hint" style={{ margin: '4px 0 12px' }}>Nothing is missing. Everything this bid needs is ready: open Download and submit.</p>
                  : (
                    <ul className="lt-gaps" style={{ listStyle: 'none', margin: '0 0 12px', padding: 0 }}>
                      {gaps.map((g, i) => (
                        <li key={`${g.step}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: i ? '1px solid var(--border)' : 0 }}>
                          <span className="material-icons-round" aria-hidden="true" style={{ color: 'var(--amber)', fontSize: 18 }}>error_outline</span>
                          <span style={{ flex: 1 }}>{g.text}</span>
                          <span className="tw-hint">{g.label}</span>
                          <Btn className="btn btn-secondary btn-sm" onClick={() => onStep?.(g.step)}>Fix →</Btn>
                        </li>
                      ))}
                    </ul>
                  )}
                {typeof firmCheck === 'function' ? firmCheck(b) : firmCheck}
              </>
            )}

            {here === 'submit' && (
              <>
                <h3 className="tw-section-title" style={{ margin: '4px 0 8px' }}>Download</h3>
                <div className="tw-doc">
                  <span className="tw-doc-name">Everything, one zip</span>
                  <span className="tw-doc-what">The CVs and the saved {tender.stage} as separate files, with a note of where each form stands.</span>
                  <Btn className="btn btn-primary btn-sm" disabled={busy} onClick={() => onDownloadPack(b)}>Download zip</Btn>
                </div>
                <div className="tw-doc">
                  <span className="tw-doc-name">Everything, one PDF</span>
                  <span className="tw-doc-what">The letters and the CVs together. The {tender.stage} is a Word file and stays out of the PDF; it is in the zip.</span>
                  <Btn className="btn btn-primary btn-sm" disabled={busy} onClick={() => onCombinedPdf?.(b, { date: dateOf(b), style: cvDateStyle })}>Open as PDF</Btn>
                </div>
                <div className="tw-section-head" style={{ marginTop: 14 }}><span className="tw-section-title">One file for each type</span></div>
                <div className="tw-doc">
                  <span className="tw-doc-name">CVs</span>
                  <span className="tw-doc-what">With the experience letters, as the Team step set them.</span>
                  <Btn className="btn btn-secondary btn-sm" disabled={busy || !n} onClick={() => onCvsPdf?.(b, { date: dateOf(b), style: cvDateStyle })}>PDF</Btn>
                  <Btn className="btn btn-secondary btn-sm" disabled={busy || !n} onClick={() => onMakeCVs(b, 'word', !noLetters[b.id], { date: dateOf(b), style: cvDateStyle })}>Word</Btn>
                </div>
                <div className="tw-doc">
                  <span className="tw-doc-name">Letters</span>
                  <span className="tw-doc-what">Every approved letter in one PDF. Word versions are on the Letters step.</span>
                  <Btn className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onLettersPdf?.(b)}>PDF</Btn>
                </div>
                <SavedDocs docs={docs} bidderId={b.id} kind={tender.stage} onDownload={onDownloadDoc} onRemove={onRemoveDoc} />

                <h3 className="tw-section-title" style={{ margin: '18px 0 8px' }}>Submit</h3>
                <div className="tw-doc">
                  <span className="tw-doc-name">Result</span>
                  <span className="tw-doc-what">{b.status && b.status !== 'Preparing' ? `Marked ${b.status}.` : 'Mark it submitted once the pack has gone out.'}</span>
                  {(!b.status || b.status === 'Preparing') && (
                    <Btn className="btn btn-primary btn-sm" disabled={busy} onClick={() => onSetBidderStatus(b, 'Submitted')}>Mark as submitted</Btn>
                  )}
                  <Select className="tw-in" style={{ width: 'auto', minWidth: 150 }} aria-label={`Result for ${b.display_name}`}
                    value={b.status || 'Preparing'} disabled={busy} onChange={e => onSetBidderStatus(b, e.target.value)}>
                    {BIDDER_STATUSES.map(st => <option key={st} value={st}>{st}</option>)}
                  </Select>
                </div>
                {isEOI && (
                  <section className="tw-section" style={{ marginTop: 20 }}>
                    <div className="tw-section-head">
                      <h3 className="tw-section-title">After the shortlist</h3>
                      <span className="tw-hint">All bidders of this tender, not only {b.display_name}</span>
                    </div>
                    {tender.led_to?.length > 0 ? (
                      <div className="tw-hint" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        This EOI has already gone to RFP.
                        {tender.led_to.map(c => (
                          <Btn key={c.id} className="btn btn-secondary btn-sm" onClick={() => onOpenStage(c.id)}>Open the {c.stage} →</Btn>
                        ))}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Btn className="btn btn-primary btn-sm" disabled={busy || !shortlisted.length} onClick={onAdvance}>
                          {shortlisted.length ? `Take ${shortlisted.length === 1 ? shortlisted[0].display_name : `the ${shortlisted.length} shortlisted bidders`} to RFP →` : 'Take the shortlisted bidders to RFP →'}</Btn>
                        <span className="tw-hint">{shortlisted.length ? 'Creates the RFP stage with the same notice, trades, posts and teams. The EOI stays as submitted.' : 'Mark a bidder Shortlisted first.'}</span>
                      </div>
                    )}
                  </section>
                )}
              </>
            )}

            {here === 'pack' && (
              <>
                {typeof firmCheck === 'function' ? firmCheck(b) : firmCheck}
                {(() => {
                  const open = submitProblems(forms, reqs);
                  return open.length
                    ? <div aria-label="Still open" style={{ margin: '8px 0' }}>
                        <div className="tw-hint" style={{ fontWeight: 600 }}>Still open for the whole tender, not only {b.display_name}:</div>
                        <ul className="tw-hint" style={{ margin: '2px 0 0' }}>{open.map(x => <li key={x}>{x}</li>)}</ul>
                      </div>
                    : <p className="tw-hint" style={{ margin: '8px 0' }}>Nothing open: every switched-on form is approved and every mandatory item is met.</p>;
                })()}
                <PrintPack docs={printDocs} />
                <div className="tw-doc">
                  <span className="tw-doc-name">Pack</span>
                  <span className="tw-doc-what">
                    The CV pack and the saved {tender.stage}{stageSaved ? '' : ' (not built yet)'}, with a note of where each form stands, as one zip.
                  </span>
                  <Btn className="btn btn-primary btn-sm" disabled={busy} onClick={() => onDownloadPack(b)}>Download pack (zip)</Btn>
                </div>
                {isEOI && (
                  <section className="tw-section" style={{ marginTop: 20 }}>
                    <div className="tw-section-head">
                      <h3 className="tw-section-title">After the shortlist</h3>
                      <span className="tw-hint">All bidders of this tender, not only {b.display_name}</span>
                    </div>
                    {tender.led_to?.length > 0 ? (
                      <div className="tw-hint" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        This EOI has already gone to RFP.
                        {tender.led_to.map(c => (
                          <Btn key={c.id} className="btn btn-secondary btn-sm" onClick={() => onOpenStage(c.id)}>
                            Open the {c.stage} →</Btn>
                        ))}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Btn className="btn btn-primary btn-sm" disabled={busy || !shortlisted.length} onClick={onAdvance}>
                          {shortlisted.length
                            ? `Take ${shortlisted.length === 1 ? shortlisted[0].display_name : `the ${shortlisted.length} shortlisted bidders`} to RFP →`
                            : 'Take the shortlisted bidders to RFP →'}</Btn>
                        <span className="tw-hint">
                          {shortlisted.length
                            ? 'Creates the RFP stage with the same notice, trades, posts and teams. The EOI stays as submitted.'
                            : 'Mark a bidder Shortlisted above first.'}
                        </span>
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </div>
        );
      })}

      {advanced && (!view || view === 'cvs') && <details className="tw-more" style={{ marginTop: 10 }}>
        <summary>CV wording library{library.length ? ` (${library.length})` : ''}</summary>
        <p className="tw-hint" style={{ marginTop: 0 }}>
          Each firm&apos;s own wording for the CV&apos;s &ldquo;Tasks assigned&rdquo;, &ldquo;Key
          qualifications&rdquo; and &ldquo;Adequacy for the assignment&rdquo;. A firm&apos;s wording for a post is
          used automatically for anyone proposed in that post; pick another per person on the Team step.
          In a joint venture every CV uses the lead firm&apos;s wording.
        </p>
        {library.length === 0
          ? <div className="tw-empty">No wording saved yet.</div>
          : (
            <div className="tw-picker-list" style={{ maxHeight: 'none' }}>
              {library.map(v => (
                <div key={v.id} className="tw-cand" style={{ background: 'var(--bg)' }}>
                  <span className="tw-tag gray">{FIELD_TAG[v.field] || v.field}</span>
                  <span className="tw-cand-main">{v.label}
                    <span className="tw-cand-sub">
                      {' · '}{v.institute_id ? (firmName(v.institute_id)?.acronym || firmName(v.institute_id)?.name) : 'shared'}
                    </span>
                  </span>
                  <Btn className="btn btn-ghost btn-sm" onClick={() => setVariantModal({ data: v })}>Edit</Btn>
                </div>
              ))}
            </div>
          )}
        <Btn className="btn btn-secondary btn-sm" style={{ marginTop: 8 }}
          onClick={() => setVariantModal({ data: null })}><span className="material-icons-round">add</span>Add wording</Btn>
      </details>}

      {history}

      {footer({})}

      {variantModal && (
        <VariantForm variant={variantModal.data} firms={firmIds.map(id => firmName(id))}
          onClose={() => setVariantModal(null)}
          onSave={async (form) => { await onSaveVariant(form, variantModal.data); setVariantModal(null); }} />
      )}
    </div>
  );
}

function VariantForm({ variant, firms, onSave, onClose }) {
  const [form, setForm] = useState(() => ({
    field: 'detailed_tasks', label: '', position: '', person_type: '', body: '',
    ...(variant || {}), institute_id: variant?.institute_id ?? firms[0]?.institute_id ?? '',
  }));
  const [err, setErr] = useState('');
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  return (
    <Modal title={variant?.id ? 'Edit wording' : 'Add wording'} onClose={onClose} size="lg"
      footer={<>
        <Btn className="btn btn-secondary" onClick={onClose}>Cancel</Btn>
        <Btn className="btn btn-primary" onClick={async () => {
          if (!form.label.trim()) return setErr('Give this wording a label.');
          try { await onSave(form); } catch (e) { setErr(e.message); }
        }}>Save</Btn>
      </>}>
      <ErrorBanner msg={err} onDismiss={() => setErr('')} />
      <p className="tw-hint" style={{ margin: '0 0 12px' }}>
        Use <code>{'{firm}'}</code>, <code>{'{occupation}'}</code>, <code>{'{position}'}</code>,{' '}
        <code>{'{staffName}'}</code> and <code>{'{client}'}</code> — they are filled in when the CV is
        produced. Adequacy can also use <code>{'{events}'}</code>, <code>{'{clients}'}</code> and{' '}
        <code>{'{years}'}</code> from the person&apos;s jobs; a line whose value is missing is left out.
        Start a line with • for a bullet.
      </p>
      <div className="form-row form-row-2">
        <div className="form-group">
          <MdSelect label="Section" value={form.field} onChange={e => set('field', e.target.value)}>
            <MdOption value="detailed_tasks">Tasks assigned</MdOption>
            <MdOption value="key_qualifications">Key qualifications</MdOption>
            <MdOption value="adequacy">Adequacy for the assignment (prior work)</MdOption>
            <MdOption value="activities">Activities in a job (by the job’s position)</MdOption>
          </MdSelect>
        </div>
        <div className="form-group">
          <MdSelect label="Whose wording" value={String(form.institute_id || '')}
            onChange={e => set('institute_id', e.target.value)}>
            <MdOption value="">Shared by every firm</MdOption>
            {firms.filter(Boolean).map(f => (
              <MdOption key={f.institute_id} value={String(f.institute_id)}>{f.name}</MdOption>
            ))}
          </MdSelect>
        </div>
      </div>
      <div className="form-row form-row-2">
        <div className="form-group">
          <MdTextField label="Label *" value={form.label}
            onChange={e => set('label', e.target.value)} placeholder="e.g. Main Trainer — our wording" />
        </div>
        <div className="form-group">
          <MdTextField label="For which post" value={form.position || ''}
            onChange={e => set('position', e.target.value)} placeholder="e.g. Main Trainer" />
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="submit-body">Text</label>
        <textarea id="submit-body" rows={9} value={form.body || ''} onChange={e => set('body', e.target.value)}
          style={{ fontFamily: 'var(--font)', fontSize:13, lineHeight: 1.5 }} />
      </div>
    </Modal>
  );
}
