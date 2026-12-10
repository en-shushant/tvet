import { packFigures } from './pack.js';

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
