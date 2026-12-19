import { bidderSteps } from './bidderFlow.js';
import { BIDDER_STAGES } from './BidderStepBar.jsx';
import { checklistFigures, DOCS_STEP } from './checklistStatus.js';

/**
 * The one sequence a tender is made in, whichever page the work is on:
 * the three shared steps, the documents, then a bidder's team, forms and print pack.
 * Pure, so the stepper and the tests read the same figures.
 */
export const WIZARD = [
  { id: 'basics', label: 'Basics', tender: 1 },
  { id: 'asks', label: 'Requirements', tender: 2 },
  { id: 'bidders', label: 'Bidders', tender: 3 },
  { id: 'documents', label: 'Documents', tender: DOCS_STEP },
  { id: 'team', label: 'Team and CVs', stage: 'team' },
  { id: 'forms', label: 'Forms and letters', stage: 'forms' },
  { id: 'review', label: 'Print and submit', stage: 'review' },
];

/**
 * @param railList   railSteps(tender): Notice, Requirements, Bidders, ...
 * @param bSteps     bidderSteps(...) of the bidder being worked on, or null with no bidder
 * @param current    { step } on the tender page, { bTab } on a bidder page
 */
export function wizardItems({ railList, bSteps, reqs = [], reqDocs = [], deadline, current = {} }) {
  const fig = checklistFigures(reqs, reqDocs, deadline);
  return WIZARD.map((w, i) => {
    if (w.tender && w.id !== 'documents') {
      const s = railList[w.tender - 1];
      return { ...w, n: i + 1, done: !!s?.done, sum: s?.summary || '', locked: !!s?.locked, why: s?.lockedWhy,
        current: !current.bTab && current.step === w.tender };
    }
    if (w.id === 'documents') {
      return { ...w, n: i + 1, done: fig.total > 0 && !fig.missing, sum: fig.text, locked: false, current: !current.bTab && current.step === DOCS_STEP };
    }
    const stage = BIDDER_STAGES.find(g => g.id === w.stage);
    if (!bSteps) return { ...w, n: i + 1, done: false, sum: 'Add a bidder first', locked: true, why: 'Add a bidder first', current: false };
    const mine = stage.keys.map(k => bSteps.find(s => s.key === k)).filter(Boolean);
    const req = mine.filter(s => !s.optional);
    const fix = req.reduce((n, s) => n + (s.gaps?.length || 0), 0);
    const target = mine.find(s => !s.done && !s.locked && !s.optional) || mine.find(s => !s.locked) || mine[0];
    const sub = mine.find(s => s.key === 'submit');
    return { ...w, n: i + 1, done: req.length > 0 && req.every(s => s.done), keys: stage.keys, target: target?.key,
      sum: w.id === 'review' ? (sub?.locked ? sub.lockedWhy : sub?.summary || '') : fix ? `${fix} to fix` : 'All clear',
      locked: mine.length > 0 && mine.every(s => s.locked), current: !!current.bTab && stage.keys.includes(current.bTab) };
  });
}
