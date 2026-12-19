import { describe, it, expect } from 'vitest';
import { defaultPrintMode, resolvePrintMode, printSplit } from '../src/components/tenders/printModes.js';
import { packNote } from '../src/components/tenders/pack.js';

describe('print modes', () => {
  it('prints originals and only checks renewals and date extensions', () => {
    for (const k of ['experience', 'nstb', 'tax_clearance', 'audit', 'ctevt', 'ocr', 'vat', 'other']) expect(defaultPrintMode(k)).toBe('print');
    for (const k of ['ocr_renewal', 'ctevt_renewal', 'local_renewal', 'vat_extension']) expect(defaultPrintMode(k)).toBe('check');
  });
  it('a saved choice wins over the default; an unknown one falls back', () => {
    expect(resolvePrintMode({ kind: 'ocr_renewal', print_mode: 'print' })).toBe('print');
    expect(resolvePrintMode({ kind: 'audit', print_mode: 'skip' })).toBe('skip');
    expect(resolvePrintMode({ kind: 'audit', print_mode: 'bogus' })).toBe('print');
    expect(resolvePrintMode({ kind: 'audit' })).toBe('print');
  });
  it('splits documents by what happens to them', () => {
    const s = printSplit([{ id: 1, kind: 'audit' }, { id: 2, kind: 'vat_extension' }, { id: 3, kind: 'audit', print_mode: 'skip' }]);
    expect(s.print.map(d => d.id)).toEqual([1]); expect(s.check.map(d => d.id)).toEqual([2]); expect(s.skip.map(d => d.id)).toEqual([3]);
  });
  it('the pack note lists what was left out', () => {
    expect(packNote({ title: 'T' }, [], [], ['a.pdf'], ['VAT ext (checked only)'])).toContain('Not in this pack');
    expect(packNote({ title: 'T' }, [], [], ['a.pdf'])).not.toContain('Not in this pack');
  });
});
