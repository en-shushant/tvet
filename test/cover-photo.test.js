import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { coverThemeOf, coverSvg, COVER_LAYOUTS, MODERN_LAYOUTS, COVER_ICONS } from '../src/reports/coverDesign.js';
import { coverHTML, coverModel } from '../src/reports/coverPage.js';

const require = createRequire(import.meta.url);
const { cleanCoverStyle, LAYOUTS, ICONS } = require('../backend/lib/coverStyle.js');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('the cover style the server keeps', () => {
  it('accepts every layout the cover pickers offer, so a chosen design is not dropped', () => {
    expect(COVER_LAYOUTS.map(l => l.id).sort()).toEqual([...LAYOUTS].sort());
    for (const l of COVER_LAYOUTS) expect(JSON.parse(cleanCoverStyle({ layout: l.id })).layout).toBe(l.id);
  });
  it('keeps a small photo and a known icon, and drops anything else', () => {
    const kept = JSON.parse(cleanCoverStyle({ image: PNG, icon: 'cap' }));
    expect(kept.image).toBe(PNG); expect(kept.icon).toBe('cap');
    expect(cleanCoverStyle({ image: 'https://x.test/a.png', icon: 'rocket' })).toBeNull();
    expect(cleanCoverStyle({ image: `data:image/png;base64,${'A'.repeat(160000)}` })).toBeNull();
    expect(cleanCoverStyle({ image: 'data:text/html;base64,AAAA' })).toBeNull();
  });
  it('knows the same icons as the pickers', () => {
    expect(COVER_ICONS.map(i => i.id).sort()).toEqual([...ICONS].sort());
  });
});

describe('photo and icon on the modern designs', () => {
  it('puts the photo and the icon into each modern design', () => {
    for (const layout of MODERN_LAYOUTS) {
      const svg = coverSvg(coverThemeOf({ id: 1, coverStyle: { layout, image: PNG, icon: 'gear' } }));
      expect(svg).toContain(PNG); expect(svg).toContain('clip-path'); expect(svg).toContain('<circle');
    }
  });
  it('leaves other designs and unset covers unchanged', () => {
    expect(coverSvg(coverThemeOf({ id: 1, coverStyle: { layout: 'ribbon', image: PNG, icon: 'cap' } }))).not.toContain(PNG);
    expect(coverSvg(coverThemeOf({ id: 1, coverStyle: { layout: 'swoosh' } }))).not.toContain('cvphoto');
  });
  it('ignores an image that is not a PNG or JPEG data address', () => {
    expect(coverThemeOf({ id: 1, coverStyle: { layout: 'swoosh', image: 'javascript:alert(1)' } }).image).toBe('');
  });
  it('prints in the cover page', () => {
    const m = coverModel([{ inst: { id: 1, name: 'A', coverStyle: { layout: 'facets', image: PNG } } }], { tender: { title: 'T', stage: 'EOI', client: {} } });
    expect(coverHTML(m)).toContain(PNG);
  });
});
