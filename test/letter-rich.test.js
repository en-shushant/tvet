// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { blocksOf, sanitize } from '../src/utils/letterRich.js';
import { letterDate } from '../src/utils/eoiLetters.js';

describe('letter wording', () => {
  it('reads the old plain text as paragraphs and bullets', () => {
    const b = blocksOf('First para.\n\nSecond:\n- one\n- two');
    expect(b.map(x => x.li)).toEqual([false, false, true, true]);
  });
  it('keeps bold, colour and alignment and drops everything else', () => {
    const out = sanitize('<div style="text-align:center"><b>Hi</b> <span style="color:rgb(192,0,0)">red</span><script>x()</script></div>');
    expect(out).toContain('text-align:center');
    expect(out).toContain('<b>Hi</b>');
    expect(out).toContain('color:#c00000');
    expect(out).not.toContain('script');
  });
  it('writes the letter date in BS on request', () => {
    expect(letterDate('2026-12-20', 'long', true)).toBe('Poush 5, 2083 BS');
    expect(letterDate('2026-12-20', 'long')).toBe('December 20, 2026');
  });
});
