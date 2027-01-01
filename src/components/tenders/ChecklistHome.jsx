/**
 * Where a tender stands, in plain words: each of the five jobs, whether it is
 * done, and what is left to do in it. Opening a tender lands here instead of
 * on one long step, and every line goes straight to its own step.
 */
import { Btn } from '../../md.jsx';
import { need, teamProgress } from './common.js';
import { bidderSteps } from './bidderFlow.js';

/** What is still missing in each step, as short sentences. */
export function todosFor(t, railSteps) {
  const bidders = t.bidders || [];
  const positions = t.positions || [];
  const people = t.people || [];
  const left = [[], [], [], [], []];
  if (!t.id) { left[0].push('Give the tender a title and save it.'); return left; }
  if (!t.submission_date) left[0].push('Add the submission deadline.');
  if (!t.reference_no) left[0].push('Add the notice’s reference number.');
  if (!(t.occupations || []).length && !positions.length) left[1].push('List the trades and posts the notice asks for.');
  if (!bidders.length) left[2].push('Choose who is bidding — one firm, or a joint venture.');
  for (const b of bidders) {
    for (const pos of positions) {
      const have = people.filter(p => p.bidder_id === b.id && p.position_id === pos.id).length;
      const more = need(pos) - have;
      if (more > 0) left[3].push(`${bidders.length > 1 ? `${b.display_name}: ` : ''}${pos.title}${(pos.occupation_display || pos.occupation_name) ? ` · ${pos.occupation_display || pos.occupation_name}` : ''} — ${more} more to pick`);
    }
    if (!positions.length && !people.some(p => p.bidder_id === b.id)) left[3].push(`${b.display_name}: add the people you are proposing.`);
  }
  for (const b of bidders) if (!b.status || b.status === 'Preparing') { left[4].push(`${b.display_name}: build the documents, then record the result.`); break; }
  return left;
}

const PLAIN = { Notice: 'The notice', Requirements: 'What it asks for', Bidders: 'Who is bidding', Team: 'Pick the people', Submit: 'Get the documents' };

export default function ChecklistHome({ tender, steps, onOpen, advanced, onAdvanced, problems: openProblems = [], docs = [], forms = [], onOpenBidder }) {
  const todos = todosFor(tender, steps);
  // Once every bidder has a result recorded the bid is out: what the document pack lacked no longer blocks anything.
  const sent = (tender.bidders || []).length > 0 && (tender.bidders || []).every(b => b.status && b.status !== 'Preparing');
  const problems = sent ? [] : openProblems;
  // The first step that is open to work on and still has something to do.
  const nextIdx = steps.findIndex((s, i) => !s.locked && (!s.done || todos[i].length));
  const next = nextIdx >= 0 ? steps[nextIdx] : null;
  return (
    <>
      {/* One action when there is a next step: the step bar above already says where things stand. */}
      <h2 className={next ? 'tw-panel-title sr-only' : 'tw-panel-title'}>{next ? `Next: ${PLAIN[next.label] || next.label}` : problems.length ? 'Details are in; documents are not ready' : sent ? 'The bid is out' : 'Everything is in place'}</h2>
      {!next && problems.length > 0 && (
        <ul className="tw-check-todos tw-open-problems">
          {problems.map(x => <li key={x}>{x}</li>)}
        </ul>
      )}

      <div className="tw-home-actions">
        {next
          ? <Btn className="btn btn-primary" onClick={() => onOpen(nextIdx + 1)}>Continue — {(PLAIN[next.label] || next.label).toLowerCase()} →</Btn>
          : <Btn className="btn btn-primary" onClick={() => onOpen(steps.length)}>{problems.length ? 'Finish the documents →' : 'Go to Submit →'}</Btn>}
        <label className="tw-hint tw-adv" title="Qualification rules, CV wording, per-person settings">
          <input type="checkbox" checked={!!advanced} onChange={e => onAdvanced(e.target.checked)} />
          Show all options
        </label>
      </div>

      {onOpenBidder && (tender.bidders || []).length > 0 && (
        <ul className="tw-quick-bidders" aria-label="Bidders">
          {tender.bidders.map(b => {
            const team = teamProgress(tender.positions || [], tender.people || [], b.id);
            const missing = bidderSteps(tender, b, docs, forms).gaps.length;
            const result = b.status && b.status !== 'Preparing' ? b.status : null;
            return (
              <li key={b.id}>
                <button type="button" className="tw-quick-name" onClick={() => onOpenBidder(b, 'team')}>{b.display_name}</button>
                <span className="tw-hint">
                  {team.needed ? `Team ${team.filled} of ${team.needed}` : `${team.people} proposed`}
                  {' · '}{result || (missing ? `${missing} missing` : 'Ready to download')}
                </span>
                <Btn className="btn btn-secondary btn-sm" onClick={() => onOpenBidder(b, 'team')}>Team</Btn>
                <Btn className="btn btn-secondary btn-sm" onClick={() => onOpenBidder(b, 'letters')}>Letters</Btn>
                <Btn className="btn btn-secondary btn-sm" onClick={() => onOpenBidder(b, 'submit')}>Download</Btn>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
