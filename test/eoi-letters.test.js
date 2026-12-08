import { describe, it, expect } from 'vitest';
import { draftLetter, bidderNames, letterDate, lettersFor, parseBody, FIRM_FORMATS, formatOf } from '../src/utils/eoiLetters.js';

const tender = { title: 'Skill Training (Package 2)', package_no: 'DoLID/RCIP-AF/CSDT-02/082/083', published_date: '2026-05-01', client_full_name: 'DoLID, RCIP' };
const A = { name: 'Tradelink Technical Training Institute Pvt. Ltd.', acronym: 'TLTTI', signatory: 'Achyut Nepal', designation: 'Managing Director' };
const B = { name: 'Action for Development Pvt. Ltd.', acronym: 'AFD' };

describe('EOI letters', () => {
  it('formats dates in each house style', () => {
    expect(letterDate('2026-05-22', 'long')).toBe('May 22, 2026');
    expect(letterDate('2026-05-12', 'ordinal')).toBe('12th May, 2026');
    expect(letterDate('2026-05-23', 'ordinal')).toBe('23rd May, 2026');
    expect(letterDate('', 'long')).toBe('');
  });
  it('names a JV with every partner', () => {
    expect(bidderNames([A, B]).short).toBe('TLTTI – AFD JV');
    expect(bidderNames([A]).joint).toBe(false);
  });
  it('words a solo POA and a joint POA differently', () => {
    expect(draftLetter('poa', tender, [A]).subject).toBe('Re: Power of Attorney');
    const j = draftLetter('poa', tender, [A, B]);
    expect(j.subject).toBe('Power of Attorney (Jointly)');
    expect(j.body).toContain('Achyut Nepal, Managing Director');
    expect(j.body).toContain('DoLID/RCIP-AF/CSDT-02/082/083');
  });
  it('carries the notice date into declarations', () => {
    expect(draftLetter('sdBlacklist', tender, [A, B]).body).toContain('notice dated May 1, 2026');
  });
  it('parses paragraphs and bullets', () => {
    const p = parseBody(draftLetter('conduct', tender, [A]).body);
    expect(p.some(x => x.heading && x.head && x.bullets.length)).toBe(true);
  });
  it('gives each firm its own look', () => {
    expect(formatOf({ letterFormat: 'banner' }).toItalic).toBe(true);
    expect(formatOf({ letterFormat: 'plain' }).font).toBe('Times New Roman');
    expect(formatOf({}).font).toBe(FIRM_FORMATS.letterhead.font);
  });
  it('offers only the forms switched on', () => {
    const forms = [{ form_key: 'attorney', enabled: true }, { form_key: 'declaration', enabled: false }, { form_key: 'conduct' }];
    expect(lettersFor(forms, [A])).toEqual(['poa', 'conduct']);
    expect(lettersFor(forms, [])).toEqual([]);
  });
});

import { letterFor as _letterFor, templatize as _templatize } from '../src/utils/eoiLetters.js';
describe('a firm’s saved wording', () => {
  const tender = { title: 'Training', package_no: 'P1' };
  const firms = [{ name: 'Acme Training', acronym: 'ACME', letterTemplates: {} }];
  it('round-trips through templatize and letterFor', () => {
    const d = _letterFor('sdTor', tender, firms);
    const saved = { subject: _templatize(d.subject, tender, firms), body: _templatize(d.body, tender, firms) };
    expect(saved.body).toContain('{who}');
    const other = [{ name: 'Beta', acronym: 'BETA', letterTemplates: { sdTor: saved } }];
    const out = _letterFor('sdTor', tender, other);
    expect(out.fromFirm).toBe(true);
    expect(out.body).toContain('BETA');
    expect(out.body).not.toContain('ACME');
  });
});

import { addressee as _addressee } from '../src/utils/eoiLetters.js';
describe('who the letters are addressed to', () => {
  it('uses the notice’s position, office and address, and falls back to the Project Director and the client', () => {
    expect(_addressee({ client_full_name: 'Office of X' })).toEqual(['The Project Director', 'Office of X']);
    expect(_addressee({ letter_to_title: 'Chief Executive Officer', letter_to_office: 'Municipality Y', office_address: 'Bharatpur', client_full_name: 'Z' }))
      .toEqual(['Chief Executive Officer', 'Municipality Y', 'Bharatpur']);
  });
});
