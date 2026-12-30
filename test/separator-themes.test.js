import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { THEME_KEYS } from '../src/utils/separators.js';

const { SEPARATOR_THEME_KEYS } = createRequire(import.meta.url)('../backend/lib/separatorThemes.js');

describe('separator designs', () => {
  it('the server accepts every design the screen offers', () => {
    expect(SEPARATOR_THEME_KEYS).toEqual(THEME_KEYS);
  });
});
