import { describe, it, expect } from 'vitest';
import { annexItems, labelFor, numberText, THEME_KEYS, separatorHTML, sheetsFor, separatorsPrintHTML, annexTitles, DEFAULT_ANNEXES } from '../src/utils/separators.js';
import { buildSeparatorsDocx } from '../src/utils/separatorsDocx.js';

describe('annex separators', () => {
  it('has eleven designs, each drawn with the annex number, title and firm', () => {
    expect(THEME_KEYS).toHaveLength(11);
    for (const k of THEME_KEYS) {
      const h = separatorHTML(k, { number: 4, title: 'Tax clearance', firm: 'Pyramid Technical Institute' });
      expect(h).toContain(`sp-${k}`); expect(h).toContain('>4<'); expect(h).toContain('Tax clearance'); expect(h).toContain('Pyramid Technical Institute');
    }
  });
  it('escapes what is typed', () => {
    expect(separatorHTML('frame', { number: 1, title: '<img src=x onerror=1>', firm: 'A & B' })).not.toContain('<img');
  });
  it('makes one sheet per annex, with a standard list as the fallback', () => {
    expect(sheetsFor('band', ['One', 'Two'], 'F')).toHaveLength(2);
    expect(annexTitles([])).toEqual(DEFAULT_ANNEXES);
    expect(separatorsPrintHTML(sheetsFor('wave', null, 'F'))).toContain('@page{size:A4;margin:0}');
  });
  it('builds a Word file', async () => {
    const blob = await buildSeparatorsDocx({ theme: 'frame', titles: ['A', 'B'], firm: 'Firm' });
    expect(blob.size).toBeGreaterThan(1000);
  });

  it('numbers annexes and sub-annexes', () => {
    expect(annexItems(['One', '- One a', '- One b', 'Two', '- Two a']).map(i => i.number)).toEqual(['1', '1.1', '1.2', '2', '2.1']);
    expect(annexItems(['A', '- x', 'B'], 'alpha').map(i => i.number)).toEqual(['A', 'A.1', 'B']);
    expect(annexItems(['A', 'B', '- y'], 'roman').map(i => i.number)).toEqual(['I', 'II', 'II.1']);
    expect(numberText(27, 'alpha')).toBe('AA');
    expect(annexItems(['- first']).map(i => i.number)).toEqual(['1']);
  });
  it('words the sheet as Annex, Annexure, or "Annex N to the assignment"', () => {
    expect(labelFor('3', { style: 'annexure' }).word).toBe('Annexure');
    expect(labelFor('3', { style: 'annexTo' }, 'EOI for “X”').toLine).toBe('to EOI for “X”');
    expect(labelFor('3', { style: 'annex' }, 'EOI for “X”').toLine).toBe('');
    const html = sheetsFor('frame', ['T'], 'F', '', { style: 'annexureTo' }, 'EOI for “X”')[0];
    expect(html).toContain('Annexure'); expect(html).toContain('to EOI for');
  });
});
