import { describe, it, expect } from 'vitest';
import { toRows, fromRows, filled, rowNumbers, notListed } from '../src/utils/annexRows.js';

describe('annex rows', () => {
  it('keeps the stored "-" form for sub-annexes', () => {
    const list = ['Registration', '-Renewal', 'VAT'];
    expect(fromRows(toRows(list))).toEqual(list);
    expect(rowNumbers(toRows(list))).toEqual(['1', '1.1', '2']);
    expect(rowNumbers(toRows(list), 'alpha')).toEqual(['A', 'A.1', 'B']);
  });
  it('never makes the first row a sub-annex, and drops blank rows', () => {
    expect(filled(['-Renewal', '', '-', 'VAT '])).toEqual(['Renewal', 'VAT']);
  });
  it('offers only the checklist lines not listed yet', () => {
    expect(notListed(['VAT registration'], ['vat registration', 'Tax clearance', 'Tax clearance'])).toEqual(['Tax clearance']);
  });
});
