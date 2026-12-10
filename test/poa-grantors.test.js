import { describe, it, expect } from 'vitest';
import { draftLetter, signersOf, specimenOf, letterFor, templatize, fillTemplate } from '../src/utils/eoiLetters.js';
import { letterPrintHTML } from '../src/utils/eoiLettersPrint.js';

const tender = { title: 'Skill Training', reference_no: 'X/1' };
const firm = (extra = {}) => ({ name: 'Inclusive Consultants Pvt. Ltd', acronym: 'IC', signatory: 'Anil Neupane', designation: 'Managing Director', sign: 'data:image/png;base64,AAA', stamp: 'data:image/png;base64,BBB', ...extra });
const grantors = [{ name: 'Anju Neupane', designation: 'Director' }, { name: 'Manil Neupane', designation: 'Director' }];

describe('power of attorney with authorising people', () => {
  it('is unchanged when the firm names none', () => {
    const d = draftLetter('poa', tender, [firm()]);
    expect(d.subject).toBe('Power of Attorney');
    expect(signersOf('poa', [firm()]).map(s => s.name)).toEqual(['Anil Neupane', 'Anil Neupane']);   // the company's signature and the attorney's acceptance: one person, shown in both
    expect(specimenOf('poa', [firm()])).toBeNull();
  });
  it('is worded as "We" with every grantor, and the attorney named', () => {
    const f = firm({ poaGrantors: grantors });
    const d = draftLetter('poa', tender, [f]);
    expect(d.body).toMatch(/^We, Anju Neupane, Director and Manil Neupane, Director of /);
    expect(d.body).toContain('Anil Neupane, Managing Director to represent');
  });
  it('says "I" for one grantor', () => {
    const d = draftLetter('poa', tender, [firm({ poaGrantors: [grantors[1]] })]);
    expect(d.body.startsWith('I, Manil Neupane, Director')).toBe(true);
  });
  it('has the grantors sign, the stamp once, and the attorney give a specimen', () => {
    const f = firm({ poaGrantors: grantors });
    const s = signersOf('poa', [f]);
    expect(s.map(x => x.name)).toEqual(['Anju Neupane', 'Manil Neupane']);
    expect(s.map(x => !!x.stamp)).toEqual([true, false]);
    expect(specimenOf('poa', [f])).toMatchObject({ name: 'Anil Neupane', sign: f.sign });
    expect(specimenOf('sdTor', [f])).toBeNull();
  });
  it('draws the specimen in the print and keeps other letters plain', () => {
    const f = firm({ poaGrantors: grantors });
    const html = letterPrintHTML({ letter: { kind: 'poa', ...draftLetter('poa', tender, [f]) }, tender, firms: [f], date: '2026-12-09' });
    expect(html).toContain('Specimen signature of the attorney');
    const other = letterPrintHTML({ letter: { kind: 'sdTor', ...draftLetter('sdTor', tender, [f]) }, tender, firms: [f], date: '2026-12-09' });
    expect(other).not.toContain('Specimen signature');
  });
  it('lets a saved wording use {grantors} and {attorney}', () => {
    const f = firm({ poaGrantors: grantors, letterTemplates: { poa: { subject: 'POA', body: '{grantors} authorise {attorney}.' } } });
    expect(letterFor('poa', tender, [f]).body).toBe('Anju Neupane, Director and Manil Neupane, Director authorise Anil Neupane, Managing Director.');
    expect(templatize(`${'Anju Neupane, Director and Manil Neupane, Director'} authorise Anil Neupane, Managing Director.`, tender, [f])).toBe('{grantors} authorise {attorney}.');
    expect(fillTemplate('{attorney}', tender, [f])).toBe('Anil Neupane, Managing Director');
  });
});

import { fontOf } from '../src/utils/eoiLetters.js';
describe('a firm’s typeface', () => {
  it('is its own choice, else its letter style’s', () => {
    expect(fontOf({ letterFont: 'Cambria', letterFormat: 'letterhead' })).toBe('Cambria');
    expect(fontOf({ letterFormat: 'banner' })).toBe('Times New Roman');
    expect(fontOf({})).toBe('Arial');
  });
  it('sets the printed letter in it', () => {
    const f = { name: 'UTTE', acronym: 'UTTE', signatory: 'A', letterFont: 'Tahoma', letterFormat: 'banner' };
    const html = letterPrintHTML({ letter: { kind: 'sdTor', ...draftLetter('sdTor', { title: 'T' }, [f]) }, tender: { title: 'T' }, firms: [f], date: '2026-12-09' });
    expect(html).toContain("font-family:'Tahoma',sans-serif");
  });
});

import { sizeOfFirm, fontScale } from '../src/utils/eoiLetters.js';
describe('type size per typeface', () => {
  it('matches Arial 11 across typefaces', () => {
    expect(sizeOfFirm({ letterFont: 'Arial' })).toBe(11);
    expect(sizeOfFirm({ letterFont: 'Times New Roman' })).toBe(12);
    expect(sizeOfFirm({ letterFont: 'Verdana' })).toBe(10);
    expect(sizeOfFirm({ letterFormat: 'banner' })).toBe(12);   // no typeface chosen: the style's own size
    expect(fontScale('Arial')).toBeCloseTo(11 / 12);
    expect(fontScale(undefined)).toBe(1);
  });
});
