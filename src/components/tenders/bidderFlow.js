import { packFigures, FORM_LABELS } from './pack.js';
import { lettersFor, LETTER_KINDS } from '../../utils/eoiLetters.js';
import { teamProgress } from './common.js';

/**
 * The parts of one bidder's documents flow, in the order they are done, and how far each is.
 * Pure, so the rail, the sub-steps and the tests read the same figures.
 *
 *   forms  the notice's forms and the letters: all switched-on forms approved
 *   cvs    somebody proposed for this bidder
 *   doc    this stage's document (EOI or RFP) saved for the bidder
 *   pack   a result recorded: the bid has gone out and come back
 *
 * A bidder marked Submitted (or any later result) by hand counts as finished: every part is done.
 */
export const PART_KEYS = ['forms', 'cvs', 'doc', 'pack'];

export function bidderParts(tender, bidder, docs = [], forms = []) {
  const stage = tender.stage === 'RFP' ? 'RFP' : 'EOI';
  const fig = packFigures(forms, []);
  const people = (tender.people || []).filter(p => p.bidder_id === bidder.id).length;
  const saved = docs.filter(d => d.bidder_id === bidder.id && d.kind === stage).length;
  const result = !!bidder.status && bidder.status !== 'Preparing';
  return [
    { key: 'forms', label: 'Forms and letters', done: result || (fig.formsOn > 0 && fig.formsApproved >= fig.formsOn),
      summary: fig.formsOn ? `${fig.formsApproved} of ${fig.formsOn} approved` : 'None asked for' },
    { key: 'cvs', label: 'CVs', done: result || people > 0, summary: people ? `${people} proposed` : 'Nobody proposed' },
    { key: 'doc', label: stage, done: result || saved > 0, summary: saved ? `${saved} saved` : 'Not built yet' },
    { key: 'pack', label: 'Review and pack', done: result, summary: result ? bidder.status : 'Not submitted' },
  ];
}

export const partsDone = (parts) => parts.filter(p => p.done).length;

/**
 * The steps of one bidder's page, in the order they are done, each with what is still missing.
 * Pure, so the step bar, the Review step and the tests read the same figures.
 *
 *   details  who signs (a joint venture keeps each firm's own signatory, so it is not asked here)
 *   cover    a cover page style saved (optional)
 *   annex    the annex separator design saved (optional)
 *   letters  every letter this notice needs approved, and every other switched-on form approved
 *   team     every required post filled
 *   cvs      each proposed person's CV saved
 *   doc      this stage's EOI or RFP saved
 *   submit   download, with what is still missing; done once the bidder is marked Submitted
 */
export const LETTER_FORM_KEYS = ['attorney', 'declaration', 'conduct'];

export function bidderSteps(tender, bidder, docs = [], forms = []) {
  const set = bidder.settings || {};
  const stage = tender.stage === 'RFP' ? 'RFP' : 'EOI';
  const firms = bidder.firms || [];
  const mine = (kind) => docs.filter(d => d.bidder_id === bidder.id && d.kind === kind).length;
  const people = (tender.people || []).filter(p => p.bidder_id === bidder.id).length;
  const tp = teamProgress(tender.positions || [], tender.people || [], bidder.id);
  const result = !!bidder.status && bidder.status !== 'Preparing';
  const submitted = !!bidder.status && !['Preparing'].includes(bidder.status);

  const detailGaps = [];
  // The firm's contact person signs unless this bid names someone else.
  const signatory = String(set.signatory || firms[0]?.signatory || '').trim();
  const designation = String(set.designation || firms[0]?.designation || '').trim();
  if (firms.length < 2) {
    if (!signatory) detailGaps.push('Signatory is not set');
    if (!designation) detailGaps.push('Signatory’s designation is not set');
  }

  const kinds = lettersFor(forms, firms);
  const letterGaps = kinds.filter(k => !set.letters?.[k]).map(k => `${LETTER_KINDS[k].name} is not approved`);
  for (const f of forms.filter(x => x.enabled !== false && !LETTER_FORM_KEYS.includes(x.form_key) && x.status !== 'Approved')) {
    letterGaps.push(`${FORM_LABELS[f.form_key]?.name || f.name || f.form_key} is not approved`);
  }

  const teamGaps = [];
  if (tp.needed && tp.filled < tp.needed) teamGaps.push(`${tp.needed - tp.filled} of ${tp.needed} posts have nobody`);
  else if (!tp.needed && !people) teamGaps.push('Nobody is on the team');

  // CVs are built when the pack is downloaded, so nothing has to be saved first.
  const docGaps = mine(stage) ? [] : [`The ${stage} is not built and saved`];

  const steps = [
    { key: 'team', label: 'Team', gaps: teamGaps, summary: tp.needed ? `${tp.filled} of ${tp.needed} posts` : `${people} proposed` },
    { key: 'cvs', label: 'CVs', optional: true, gaps: [], done: people > 0, summary: people ? `${people} ready` : 'Nobody yet' },
    { key: 'details', label: 'Bid details', gaps: detailGaps, summary: detailGaps.length ? 'Who signs' : (firms.length > 1 ? 'Each firm signs' : signatory) },
    { key: 'cover', label: 'Cover page', optional: true, gaps: [], done: !!set.cover, summary: set.cover ? 'Chosen' : 'Optional' },
    { key: 'annex', label: 'Annex design', optional: true, gaps: [], done: !!bidder.separators?.theme, summary: bidder.separators?.theme ? 'Saved' : 'Optional' },
    { key: 'letters', label: 'Letters', gaps: letterGaps, summary: kinds.length || letterGaps.length ? `${kinds.length - kinds.filter(k => !set.letters?.[k]).length} of ${kinds.length} approved` : 'None asked for' },
    { key: 'doc', label: stage === 'RFP' ? 'RFP' : 'EOI', gaps: docGaps, summary: mine(stage) ? 'Saved' : 'Not built' },
  ];
  for (const s of steps) if (s.done === undefined) s.done = !s.gaps.length;
  const gaps = steps.filter(s => !s.optional).flatMap(s => s.gaps.map(text => ({ step: s.key, label: s.label, text })));
  // Downloading is never locked: what is missing is listed there, each with a way to fix it.
  steps.push({ key: 'submit', label: 'Download', gaps: [], done: submitted, summary: submitted ? bidder.status : gaps.length ? `${gaps.length} missing` : 'Ready' });
  steps.gaps = gaps;
  void result;
  return steps;
}
