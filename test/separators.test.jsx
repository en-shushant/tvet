import { describe, it, expect } from 'vitest';
import { shown, annexItems, labelFor, numberText, THEME_KEYS, separatorHTML, sheetsFor, separatorsPrintHTML, annexTitles, DEFAULT_ANNEXES } from '../src/utils/separators.js';
import { buildSeparatorsDocx } from '../src/utils/separatorsDocx.js';

describe('annex separators', () => {
  it('has seventeen designs, each drawn with the annex number, title and firm', () => {
    expect(THEME_KEYS).toHaveLength(17);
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

  it('can leave the firm name or the assignment name off the sheet', () => {
    const on = sheetsFor('frame', ['T'], 'Firm Ltd', '15 days Skill Development Training', { style: 'annexTo' }, 'EOI for “X”')[0];
    expect(on).toContain('Firm Ltd'); expect(on).toContain('15 days Skill'); expect(on).toContain('to EOI for');
    const noFirm = sheetsFor('frame', ['T'], 'Firm Ltd', '15 days Skill Development Training', { showFirm: false }, '')[0];
    expect(noFirm).not.toContain('Firm Ltd'); expect(noFirm).toContain('15 days Skill');
    const noAsg = sheetsFor('frame', ['T'], 'Firm Ltd', '15 days Skill Development Training', { style: 'annexTo', showAssignment: false }, 'EOI for “X”')[0];
    expect(noAsg).toContain('Firm Ltd'); expect(noAsg).not.toContain('15 days Skill'); expect(noAsg).not.toContain('to EOI');
    expect(sheetsFor('frame', ['T'], 'F', 'A', { showFirm: false, showAssignment: false }, '')[0]).not.toContain('class="sp-f"');
    expect(shown({}, 'F', 'T', 'A')).toEqual({ firm: 'F', tender: 'T', assignment: 'A' });
  });
});
