import { describe, it, expect } from 'vitest';
import { bidderSteps } from '../src/components/tenders/bidderFlow.js';
import { tabFromSlug, bidderStepSlug } from '../src/components/tenders/addresses.js';
import { addressee, withSignerEdits, addresseeParts } from '../src/utils/eoiLetters.js';

const bidder = (over = {}) => ({ id: 7, firms: [{ institute_id: 1, name: 'WLTTI' }], settings: {}, status: 'Preparing', ...over });
const tender = (over = {}) => ({ id: 1, stage: 'EOI', positions: [], people: [], ...over });
const keys = (s) => s.map(x => x.key);

describe('the steps of a bidder\'s page', () => {
  it('runs in the order the work is done', () => {
    expect(keys(bidderSteps(tender(), bidder()))).toEqual(['team', 'cvs', 'details', 'cover', 'annex', 'letters', 'doc', 'submit']);
  });
  it('asks for the signatory of a single firm but not of a joint venture', () => {
    expect(bidderSteps(tender(), bidder()).gaps.some(g => g.step === 'details')).toBe(true);
    const jv = bidder({ firms: [{ institute_id: 1, name: 'A' }, { institute_id: 2, name: 'B' }] });
    expect(bidderSteps(tender(), jv).gaps.some(g => g.step === 'details')).toBe(false);
  });
  it('counts a letter as missing until it is approved', () => {
    const forms = [{ form_key: 'attorney', enabled: true }];
    const open = bidderSteps(tender(), bidder(), [], forms);
    expect(open.gaps.map(g => g.text)).toContain('Power of attorney is not approved');
    const done = bidderSteps(tender(), bidder({ settings: { letters: { poa: { body: 'x' } } } }), [], forms);
    expect(done.gaps.map(g => g.text)).not.toContain('Power of attorney is not approved');
  });
  it('wants the stage\'s document saved, but no saved CVs', () => {
    const t = tender({ people: [{ bidder_id: 7 }, { bidder_id: 7 }] });
    const docs = [{ bidder_id: 7, kind: 'CV' }, { bidder_id: 7, kind: 'EOI' }];
    const s = bidderSteps(t, bidder(), docs, []);
    expect(s.gaps.some(g => g.step === 'cvs')).toBe(false);
    expect(s.gaps.some(g => g.step === 'doc')).toBe(false);
  });
  it('never locks Download, and says how much is missing', () => {
    const s = bidderSteps(tender(), bidder());
    expect(s.find(x => x.key === 'submit').locked).toBeFalsy();
    expect(s.find(x => x.key === 'submit').summary).toBe(`${s.gaps.length} missing`);
  });
  it('takes the signatory from the firm when the bid names nobody', () => {
    const own = bidder({ firms: [{ institute_id: 1, name: 'A', signatory: 'Ram', designation: 'MD' }] });
    expect(bidderSteps(tender(), own).gaps.some(g => g.step === 'details')).toBe(false);
  });
  it('treats the cover page and annex design as optional', () => {
    const s = bidderSteps(tender(), bidder());
    expect(s.gaps.some(g => g.step === 'cover' || g.step === 'annex')).toBe(false);
  });
});

describe('addresses of the steps', () => {
  it('opens the older addresses at the step they became', () => {
    expect(tabFromSlug('settings')).toBe('details');
    expect(tabFromSlug('documents', 'forms')).toBe('letters');
    expect(tabFromSlug('documents', 'eoi-rfp')).toBe('doc');
    expect(tabFromSlug('documents', 'pack')).toBe('submit');
    expect(tabFromSlug('review')).toBe('submit');
    expect(tabFromSlug(undefined)).toBe('team');
    expect(tabFromSlug('cover-page')).toBe('cover');
    expect(bidderStepSlug('doc')).toBe('eoi-rfp');
    expect(bidderStepSlug('docs')).toBe('letters');
  });
});

describe('what can be changed in a letter', () => {
  const tdr = { client_full_name: 'Nepal Skill Board', office_address: 'Kathmandu' };
  it('uses the notice\'s recipient until the letter has its own', () => {
    expect(addresseeParts(tdr)).toEqual(['The Project Director', 'Nepal Skill Board', 'Kathmandu']);
    expect(addressee(tdr, ['Chief Executive', 'The Board'])).toEqual(['Chief Executive', 'The Board']);
    expect(addressee(tdr, [])).toEqual(['The Project Director', 'Nepal Skill Board', 'Kathmandu']);
  });
  it('lays typed signatory names over the firms\' own', () => {
    const base = [{ firm: 'A', name: 'Ram', designation: 'MD' }, { firm: 'B', name: 'Sita', designation: 'CEO' }];
    expect(withSignerEdits(base, [{ name: 'Hari', designation: '' }]).map(s => [s.name, s.designation])).toEqual([['Hari', ''], ['Sita', 'CEO']]);
    expect(withSignerEdits(base, null)).toBe(base);
  });
});

import { combinePrint } from '../src/components/tenders/bidderPdf.js';
describe('one PDF from several print documents', () => {
  it('keeps the first document\'s page margin and gives the letters a page of their own', () => {
    const cv = '<html><head><style>@page { size: A4; margin: 16mm; } .cv{color:red}</style></head><body><section class="cv">CV</section></body></html>';
    const lt = '<html><head><style>@page{size:A4;margin:0}.lt{width:210mm}</style></head><body><section class="lt">Letter</section></body></html>';
    const out = combinePrint([cv, lt]);
    expect(out.match(/margin: 16mm/g)).toHaveLength(1);
    expect(out).not.toContain('margin:0}.lt{width');
    expect(out).toContain('page:bundle-letter');
    expect(out.indexOf('CV')).toBeLessThan(out.indexOf('Letter'));
  });
});

import { coverModel } from '../src/reports/coverPage.js';
describe('the cover design picked for a bid', () => {
  const firm = { inst: { id: 4, name: 'WLTTI' } };
  it('lays the bid\'s choices over the firm\'s own look', () => {
    const own = coverModel([firm], { tender: {} }).theme;
    const picked = coverModel([firm], { tender: {}, cover: { design: { layout: 'plain', palette: 'navy', font: 'sans' } } }).theme;
    expect([picked.layout, picked.palette, picked.font.id]).toEqual(['plain', 'navy', 'sans']);
    expect(coverModel([firm], { tender: {}, cover: {} }).theme.layout).toBe(own.layout);
  });
  it('keeps the firm\'s own for anything not picked', () => {
    const own = coverModel([firm], { tender: {} }).theme;
    const t = coverModel([firm], { tender: {}, cover: { design: { palette: 'maroon' } } }).theme;
    expect([t.layout, t.font.id]).toEqual([own.layout, own.font.id]);
  });
});

import { fitSections, letterPrintHTML } from '../src/utils/eoiLettersPrint.js';
describe('a letter fitting its letterhead', () => {
  const firms = [{ id: 1, name: 'WLTTI', letterhead: 'data:image/png;base64,AAAA', letterTopMargin: 45, letterBottomPadding: 30 }];
  const html = (body) => letterPrintHTML({ letter: { kind: 'conduct', subject: 'S', body }, tender: { title: 'T' }, firms, date: '2026-12-10' });
  it('puts the letterhead behind the page, not as one picture on the first page only', () => {
    const h = html('Hello');
    expect(h).toContain('repeat-y');
    expect(h).not.toContain('class="lh"');
    expect(h).toContain('data-fit');
  });
  it('counts one page when nothing needs fitting', () => {
    document.body.innerHTML = html('Short');
    expect(fitSections(document)).toBe(1);
  });
});

import { letterPrintHTML as _lp } from '../src/utils/eoiLettersPrint.js';
describe('letterhead toggle', () => {
  const args = { letter: { kind: 'poa', subject: 's', body: '<p>x</p>' }, tender: { title: 't' }, firms: [{ name: 'F', letterFormat: 'letterhead', letterhead: 'data:image/png;base64,AA' }], date: '2026-01-01' };
  it('draws the letterhead, or hides it and keeps the margins', () => {
    const on = _lp(args), off = _lp({ ...args, showHead: false });
    expect(on).toContain('repeat-y');
    expect(off).not.toContain('repeat-y');
    expect(off.match(/data-top="\d+/)[0]).toBe(on.match(/data-top="\d+/)[0]);
  });
});

describe('subject style and signer firm', () => {
  const a = { letter: { kind: 'poa', subject: 'S', body: '<p>x</p>', subjectAlign: 'right', subjectColor: 'aa0000', signers: [{ name: 'N', designation: 'D', firm: 'Edited Firm' }] }, tender: { title: 't' }, firms: [{ name: 'F', signatory: 'X' }], date: '2026-01-01' };
  it('draws the subject where and in the colour chosen, and the firm line as edited', () => {
    const h = _lp(a);
    expect(h).toMatch(/color:#aa0000;text-align:right/);
    expect(h).toContain('Edited Firm');
    expect(_lp({ ...a, letter: { ...a.letter, subjectColor: 'zz', subjectAlign: 'x' } })).not.toMatch(/color:#zz/);
  });
});

describe('power of attorney signatures and their placement', () => {
  const firms = [{ name: 'F', signatory: 'A. Person', designation: 'Director' }];
  it('has two signature blocks, the second the attorney’s acceptance', async () => {
    const { signersOf } = await import('../src/utils/eoiLetters.js');
    const s = signersOf('poa', firms);
    expect(s).toHaveLength(2);
    expect(s[1].label).toBe('Accepted by the attorney');
    expect(s[1].name).toBe('A. Person');
    expect(signersOf('sdTor', firms)).toHaveLength(1);
  });
  it('draws each block where it was placed', () => {
    const h = _lp({ letter: { kind: 'poa', subject: 's', body: '<p>x</p>', signers: [{ align: 'left' }, { align: 'right' }] }, tender: {}, firms, date: '2026-01-01' });
    expect(h).toMatch(/data-sig="0" style="text-align:left"/);
    expect(h).toMatch(/data-sig="1" style="text-align:right"/);
    expect(h).toContain('Accepted by the attorney');
  });
});
