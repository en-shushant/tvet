import { describe, it, expect } from 'vitest';
import { THEME_KEYS, separatorHTML, sheetsFor, separatorsPrintHTML, annexTitles, DEFAULT_ANNEXES } from '../src/utils/separators.js';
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
});
