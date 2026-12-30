/**
 * The Tenders page: the list with its figures, and opening a tender from it.
 *
 * Opening a tender swaps the list for the workspace inside the same component,
 * so every hook has to run on both renders. A hook placed after that swap
 * crashed the page to a white screen on the first "Open" — and nothing rendered
 * this screen to notice. These tests do.
 */
import { describe, it, beforeEach, afterEach, expect } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { assertNoConsoleErrors } from './setup.js';
import { installFetchStub, institutes, clients, occupations } from './fixtures.js';
import { SESSION_KEY } from '../src/utils/auth.js';
import TendersView from '../src/components/TendersView.jsx';

let container, root;

const stage = (o) => ({
  id: 1, title: 'Skill training, Budhanilkantha', stage: 'EOI', status: 'Preparing', reference_no: 'BNP-1',
  submission_date: '', parent_tender_id: null, bidders: [{ id: 5, display_name: 'WLTTI', firms: [{ institute_id: 1, name: 'WLTTI', role: 'Lead' }] }],
  proposed_count: 0, ...o,
});
const list = [
  stage({ id: 1 }),
  stage({ id: 2, title: 'Awarded one', status: 'Awarded' }),
  stage({ id: 3, title: 'Lost one', status: 'Lost' }),
  stage({ id: 4, title: 'Submitted one', status: 'Submitted' }),
];
let savedDocs = [];
const detail = (id) => ({
  ...list.find(t => t.id === id), occupations: [], positions: [], people: [], led_to: [], came_from: null,
  bidders: list.find(t => t.id === id).bidders.map(b => ({ ...b, status: 'Preparing' })),
});

beforeEach(() => {
  window.history.replaceState(null, '', '/tenders');   // an open tender lives in the address; start each test on the list
  window.scrollTo = () => {};          // jsdom does not implement it; the steps scroll to the top
  globalThis.localStorage = {
    _m: new Map([[SESSION_KEY, JSON.stringify({ role: 'superadmin', token: 't', canAccessTenders: true })]]),
    getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }, setItem(k, v) { this._m.set(k, String(v)); }, removeItem(k) { this._m.delete(k); },
  };
  installFetchStub();
  const inner = globalThis.fetch;
  globalThis.fetch = (url, opts) => {
    const u = String(url);
    const json = (b) => Promise.resolve(new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const one = u.match(/\/tenders\/(\d+)(?:\?|$)/);
    if (one) return json(detail(Number(one[1])));
    const docs = u.match(/\/tenders\/(\d+)\/documents(\?|$)/);
    if (docs) return json(savedDocs);
    if (u.includes('/tenders/cv-variants')) return json([]);
    if (/\/tenders(\?|$)/.test(u)) return json(list);
    return inner(url, opts);
  };
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  container.remove();
  delete globalThis.localStorage;
});

const flush = async () => {
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};
async function mount() {
  await act(async () => {
    root = createRoot(container);
    root.render(<TendersView institutes={institutes} clients={clients} occupations={occupations} />);
  });
  await flush(); await flush(); await flush();
}
const click = async (el) => { await act(async () => { el.click(); }); await flush(); await flush(); };
// The bidder page shows three stages; a step's pill is visible once its stage is open.
const pill = (re) => [...container.querySelectorAll('.bs-step')].find(b => re.test(b.textContent));
const openPart = async (re) => {
  if (!pill(re)) {
    for (const st of [...container.querySelectorAll('.k-step')]) { await click(st); if (pill(re)) break; }
  }
  return click(pill(re));
};
const buttons = (text) => [...container.querySelectorAll('button, [role=button], [data-md]')].filter(b => b.textContent.trim() === text);

beforeEach(() => { savedDocs = []; });

describe('the list and its figures', () => {
  it('shows the four figures from every bid', async () => {
    await mount();
    const cards = [...container.querySelectorAll('.tw-kpis .kpi-card')].map(c => c.textContent);
    expect(cards).toHaveLength(4);
    expect(cards.join('|')).toMatch(/Being prepared/);
    expect(cards.join('|')).toMatch(/Awarded/);
    assertNoConsoleErrors();
  });
});

// Team and Documents are a bidder's own page, opened from the Bidders step.
const openBidderDocs = async () => {
  await click([...container.querySelectorAll('.k-stepper .k-step')].find(b => /Bidders/.test(b.textContent) && !/Print/.test(b.textContent)));
  await click([...container.querySelectorAll('.tw-bidder-head > *')].find(b => /Prepare bid →/.test(b.textContent)));
};

describe('opening a tender', () => {

  it('shows the workspace instead of a white screen, with its step bar', async () => {
    await mount();
    await click(buttons('Open')[0]);
    expect(container.textContent).toContain('Skill training, Budhanilkantha');
    expect(container.querySelector('.k-stepper')).not.toBeNull();
    expect([...container.querySelectorAll('.k-stepper .k-step-label')].map(e => e.textContent))
      .toEqual(['Basics', 'Requirements', 'Bidders', 'Documents']);
    assertNoConsoleErrors();
  });

  it('keeps the open tender and its step in the address, and a reload comes back to it', async () => {
    await mount();
    await click(buttons('Open')[0]);
    expect(window.location.pathname).toMatch(/^\/tenders\/1-skill-training-budhanilkantha(\/[a-z]+)?$/);
    const step = [...container.querySelectorAll('.k-stepper .k-step')].find(e => !e.disabled && /Requirements/.test(e.textContent));
    await click(step);
    expect(window.location.pathname).toBe('/tenders/1-skill-training-budhanilkantha/requirements');
    await act(async () => { root.unmount(); });          // a reload: nothing held but the address
    await mount();
    expect(container.querySelector('.k-stepper')).not.toBeNull();
    expect(container.textContent).toContain('Skill training, Budhanilkantha');
  });

  it('opens every step without an error, and comes back to the list', async () => {
    await mount();
    await click(buttons('Open')[0]);
    const labels = [...container.querySelectorAll('.k-stepper .k-step')].map(e => e.textContent);
    for (let i = 0; i < labels.length; i++) {
      const step = [...container.querySelectorAll('.k-stepper .k-step')][i];
      if (!step || step.disabled) continue;
      await click(step);
      expect(container.textContent.length).toBeGreaterThan(200);
      // Team, forms and the print pack are a bidder's own page, with the same steps and a way back to the tender.
      if (/\/bidders\//.test(window.location.pathname)) {
        expect(window.location.pathname).toMatch(/^\/tenders\/1-skill-training-budhanilkantha\/bidders\/wltti/);
        expect(container.querySelector('.k-stepper')).not.toBeNull();
        await click(container.querySelector('.tw-back'));
      }
      expect(container.querySelector('.k-stepper')).not.toBeNull();
    }
    await click([...container.querySelectorAll('button')].find(b => /All tenders/.test(b.textContent)));
    expect(container.querySelector('.tw-kpis')).not.toBeNull();
    assertNoConsoleErrors();
  });
});

describe('the summary above every step, and the saved EOI', () => {
  it('shows the bid at a glance on each step', async () => {
    await mount();
    await click(buttons('Open')[0]);
    const summary = container.querySelector('.tw-summary');
    expect(summary).not.toBeNull();
    await click(container.querySelector('.tw-summary-head .tw-link'));   // the summary starts as one line
    await click([...container.querySelectorAll('.tw-summary .tw-link')].find(b => /More detail/.test(b.textContent)));
    // each label is its icon's name followed by its words
    expect([...summary.querySelectorAll('.tw-tile-label')].map(e => e.textContent.replace(/^[a-z_0-9]+(?=[A-Z])/, '')))
      .toEqual(['Deadline', 'What it asks for', 'Bidders', 'Team', 'EOI document', 'Firm data']);
    await click(container.querySelector('.tw-summary-head .tw-link'));
    const count = container.querySelectorAll('.k-stepper .k-step').length;
    for (let i = 0; i < count; i++) {
      const step = [...container.querySelectorAll('.k-stepper .k-step')][i];
      if (!step.disabled) await click(step);
      if (!/\/bidders\//.test(window.location.pathname)) expect(container.querySelector('.tw-summary')).not.toBeNull();
      else await click(container.querySelector('.tw-back'));   // a bidder's own page: back to the tender
    }
    assertNoConsoleErrors();
  });

  it('lists a saved EOI under its bidder on the Submit step, newest first, and offers the file', async () => {
    savedDocs = [
      { id: 2, bidder_id: 5, kind: 'EOI', file_name: 'Bolpatra_EOI_v2.docx', file_size: 20480, created_at: '2026-10-30T07:34:00Z', created_by_name: 'Sushant' },
      { id: 1, bidder_id: 5, kind: 'EOI', file_name: 'Bolpatra_EOI_v1.docx', file_size: 18000, created_at: '2026-10-29T07:00:00Z', created_by_name: 'Sushant' },
    ];
    await mount();
    await click(buttons('Open')[0]);
    await openBidderDocs();
    await openPart(/EOI/);
    const rows = [...container.querySelectorAll('.tw-saved li')].map(l => l.textContent);
    expect(rows[0]).toContain('Bolpatra_EOI_v2.docx');
    expect(rows[0]).toContain('Latest');
    expect(rows[1]).toContain('Bolpatra_EOI_v1.docx');
    expect(container.textContent).toContain('Build it again');
    assertNoConsoleErrors();
  });

  it('keeps Build the EOI as the main action while nothing is saved', async () => {
    await mount();
    await click(buttons('Open')[0]);
    await openBidderDocs();
    await openPart(/EOI/);
    expect(container.querySelector('.tw-saved')).toBeNull();
    expect(container.textContent).toContain('Build the EOI');
  });

  it('gives each bidder its own page for its documents', async () => {
    const was = list[0].bidders;
    list[0].bidders = [...was, { id: 6, display_name: 'CHRA + IC (JV)', firms: [{ institute_id: 1, name: 'CHRA', role: 'Lead' }, { institute_id: 2, name: 'IC', role: 'JV Member' }] }];
    try {
      await mount();
      await click(buttons('Open')[0]);
      await openBidderDocs();
      expect(window.location.pathname).toMatch(/^\/tenders\/1-skill-training-budhanilkantha\/bidders\/wltti\/details/);
      expect(container.querySelector('.k-stepper')).not.toBeNull();
      expect(container.querySelector('.tw-title').textContent).toBe('WLTTI');
      expect([...container.querySelectorAll('.k-step-label')].map(x => x.textContent)).toEqual(['Team and CVs', 'Forms and letters', 'Print and submit']);
      expect(container.textContent).toContain('Generate all');
      await click(container.querySelector('.tw-back'));
      await click(container.querySelector('.tw-summary-head .tw-link'));   // away from the overview the summary is one line
      await click([...container.querySelectorAll('.tw-summary .tw-link')].find(b => /More detail/.test(b.textContent)));
      const lines = [...container.querySelectorAll('.tw-bidder-lines li')];
      await click(lines[1].querySelector('button'));
      expect(window.location.pathname).toMatch(/^\/tenders\/1-skill-training-budhanilkantha\/bidders\/chra-ic-jv\/letters/);
      expect(container.querySelector('.tw-title').textContent).toBe('CHRA + IC (JV)');
      expect(container.querySelector('.tw-head').textContent).toContain('joint venture: CHRA + IC');
      await openPart(/EOI/);
      expect(window.location.pathname).toBe('/tenders/1-skill-training-budhanilkantha/bidders/chra-ic-jv/eoi-rfp');
      expect(container.textContent).toContain('The RFP opens once this bidder is marked Shortlisted');
    } finally { list[0].bidders = was; }
  });

  it('lists each bidder’s progress in the summary, and the line opens that bidder’s documents', async () => {
    const was = list[0].bidders;
    list[0].bidders = [...was, { id: 6, display_name: 'CHRA + IC (JV)', firms: [{ institute_id: 1, name: 'CHRA', role: 'Lead' }, { institute_id: 2, name: 'IC', role: 'JV Member' }] }];
    try {
      await mount();
      await click(buttons('Open')[0]);
      await click(container.querySelector('.tw-summary-head .tw-link'));   // the summary starts as one line
      await click([...container.querySelectorAll('.tw-summary .tw-link')].find(b => /More detail/.test(b.textContent)));
      const lines = [...container.querySelectorAll('.tw-bidder-lines li')];
      expect(lines).toHaveLength(2);
      expect(lines[1].textContent).toContain('CHRA + IC (JV)');
      expect(lines[1].textContent).toContain('of 4 done');
      await click(lines[1].querySelector('button'));
      expect(window.location.pathname).toMatch(/^\/tenders\/1-skill-training-budhanilkantha\/bidders\/chra-ic-jv\/letters/);
    } finally { list[0].bidders = was; }
  });
});
