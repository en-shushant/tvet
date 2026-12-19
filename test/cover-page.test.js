import { describe, it, expect } from 'vitest';
import * as D from 'docx';
import { coverModel, coverHTML, coverDocx, clientLinesOf, imageSize } from '../src/reports/coverPage.js';
import { coverThemeOf, coverSvg, COVER_LAYOUTS, COVER_PALETTES, COVER_FONTS } from '../src/reports/coverDesign.js';
import bolpatra from '../src/reports/bolpatra.jsx';

const tender = {
  title: 'Vocational Skill Development Training for Nepali Youths', reference: 'NYC-2081/082-VSDT-01', stage: 'EOI',
  submissionDate: '10-04-2025', submissionTime: '12:00',
  client: { fullName: 'National Youth Council', address: 'Sanothimi, Bhaktapur', gon: true },
};
const firm = (name, extra = {}) => ({ inst: { id: name, name, address: 'Kathmandu', phone: '01-4000000', email: 'a@b.np', ...extra }, exps: [] });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

describe('cover page content', () => {
  it('puts the client first, then the work, then the bidder', () => {
    const m = coverModel([firm('Alpha Training')], { tender });
    expect(m.kind).toBe('Expression of Interest');
    expect(m.client.lines.slice(0, 2)).toEqual(['Government of Nepal', 'National Youth Council']);
    expect(m.refLabel).toBe('EOI No.');
    expect(m.by.name).toBe('Alpha Training');
    expect(m.by.lines).toContain('Kathmandu');
  });

  it('follows the stage unless the export says otherwise', () => {
    expect(coverModel([firm('A')], { tender: { ...tender, stage: 'RFP' } }).kind).toBe('Technical Proposal');
    const m = coverModel([firm('A')], { tender, cover: { kind: 'Financial Proposal', copy: 'Original' } });
    expect([m.kind, m.copy, m.refLabel]).toEqual(['Financial Proposal', 'Original', 'RFP No.']);
  });

  it('prints "do not open before" only when asked, or for a proposal, and only with a deadline', () => {
    expect(coverModel([firm('A')], { tender }).doNotOpen).toBe('');
    expect(coverModel([firm('A')], { tender, cover: { doNotOpen: true } }).doNotOpen).toBe('Do not open before 10-04-2025, 12:00');
    expect(coverModel([firm('A')], { tender: { ...tender, stage: 'RFP' } }).doNotOpen).toContain('Do not open before');
    expect(coverModel([firm('A')], { tender: { ...tender, stage: 'RFP', submissionDate: '', submissionTime: '' } }).doNotOpen).toBe('');
  });

  it('shows a joint venture with each member and its own address', () => {
    const m = coverModel([firm('Alpha'), firm('Beta', { address: 'Pokhara' })], { tender });
    expect(m.by.name).toBe('Alpha – Beta JV');
    expect(m.by.members.map(x => x.name)).toEqual(['Alpha', 'Beta']);
    expect(m.by.members[1].lines).toContain('Pokhara');
  });

  it('takes package lines, client lines and the branch office from what was given', () => {
    const m = coverModel([firm('A', { coverStyle: { branch: 'Nawalpur' } })], { tender, cover: { lines: 'Package 1\nBuilding Electrician', clientLines: 'Line A\nLine B' } });
    expect(m.extras).toEqual(['Package 1', 'Building Electrician']);
    expect(m.client.lines).toEqual(['Line A', 'Line B']);
    expect(m.by.branch).toBe('Nawalpur');
    expect(clientLinesOf({ fullName: 'X' })).toEqual(['X']);
  });

  it('leaves out what it was not given instead of inventing it', () => {
    const html = coverHTML(coverModel([firm('Alpha')], {}));
    expect(html).not.toContain('Submitted to');
    expect(html).not.toContain('No.');
    expect(html).toContain('Alpha');
  });

  it('escapes what it prints', () => {
    const html = coverHTML(coverModel([firm('A & <b>B</b>')], { tender }));
    expect(html).not.toContain('<b>B</b>');
    expect(html).toContain('A &amp; &lt;b&gt;B');
  });
});

describe('cover page design', () => {
  it('gives the same firm the same look every time', () => {
    const a = coverThemeOf({ id: 7, name: 'X' }), b = coverThemeOf({ id: 7, name: 'X' });
    expect([a.layout, a.palette, a.font.id]).toEqual([b.layout, b.palette, b.font.id]);
  });

  it('gives different firms different looks', () => {
    const looks = new Set(Array.from({ length: 24 }, (_, i) => { const t = coverThemeOf({ id: i + 1 }); return `${t.layout}/${t.palette}/${t.font.id}`; }));
    expect(looks.size).toBeGreaterThan(20);
    const layouts = new Set(Array.from({ length: 24 }, (_, i) => coverThemeOf({ id: i + 1 }).layout));
    // Only the first five are given automatically, so a firm's cover never changes when new looks are added.
    expect(layouts.size).toBe(5);
    expect([...layouts].every(l => COVER_LAYOUTS.slice(0, 5).some(x => x.id === l))).toBe(true);
  });

  it('keeps what a firm pinned and leaves the rest automatic', () => {
    const t = coverThemeOf({ id: 3, coverStyle: { layout: 'wave', accent: '#336699' } });
    expect(t.layout).toBe('wave');
    expect(t.accent).toBe('#336699');
    expect(t.auto).toEqual({ layout: false, palette: false, font: true });
    expect(coverThemeOf({ id: 3, coverStyle: JSON.stringify({ font: 'sans' }) }).font.id).toBe('sans');
    expect(coverThemeOf({ id: 3, coverStyle: { layout: 'nope' } }).layout).toBeTruthy();
  });

  it('draws a background for every layout', () => {
    for (const l of COVER_LAYOUTS) {
      const svg = coverSvg(coverThemeOf({ id: 1, coverStyle: { layout: l.id } }), 'data:image/png;base64,AA');
      expect(svg.startsWith('<svg')).toBe(true);
    }
  });

  it('is readable on every palette', () => {
    for (const p of COVER_PALETTES) {
      const t = coverThemeOf({ id: 1, coverStyle: { palette: p.id, layout: 'frame' } });
      expect(['#FFFFFF', '#111111']).toContain(t.onBg);
    }
  });
});

describe('cover page in print and Word', () => {
  const firms = [firm('Alpha', { logo: 'data:image/png;base64,AA' })];

  it('opens the complete EOI, and only that, with the cover', () => {
    const full = bolpatra.buildMultiPrintHTML(firms, [], 'full', null, { tender });
    expect(full.indexOf('class="cover')).toBeGreaterThan(-1);
    expect(full.indexOf('class="cover')).toBeLessThan(full.indexOf('Letter of Application'));
    expect(bolpatra.buildMultiPrintHTML(firms, [], '2', null, { tender })).not.toContain('class="cover');
    expect(bolpatra.buildMultiPrintHTML(firms, [], 'full', null, { tender, cover: { include: false } })).not.toContain('class="cover');
  });

  for (const layout of COVER_LAYOUTS.map(l => l.id)) {
    for (const members of [1, 2]) {
      it(`packs the ${layout} cover into Word (${members} firm${members > 1 ? 's' : ''})`, async () => {
        const fs = Array.from({ length: members }, (_, i) => firm(`F${i}`, { coverStyle: { layout }, logo: 'x' }));
        const m = coverModel(fs, { tender, cover: { kind: 'Technical Proposal', copy: 'Original', lines: 'Package 1' } });
        const img = { data: PNG, type: 'png' };
        const doc = new D.Document({ sections: [{ children: coverDocx(D, m, { bg: img, crest: img, logos: [img] }) }] });
        const buf = await D.Packer.toBuffer(doc);
        expect(buf.length).toBeGreaterThan(3000);
      });
    }
  }

  it('reads the size of a PNG', () => { expect(imageSize(PNG)).toEqual({ w: 1, h: 1 }); });
});

describe('every typeface has a Word name', () => {
  it('lists them', () => { expect(COVER_FONTS.every(f => f.docx && f.css)).toBe(true); });
});
