/**
 * A notice often names a trade differently from our standard list ("Bakery and
 * Pastry" for Baker). The documents for that bid use the client's word, while
 * choosing and matching trades still goes by the standard name.
 */
import { describe, it, expect } from 'vitest';
import bolpatra, { aliasedExps } from '../src/reports/bolpatra.jsx';
import { coverModel, tradeLines } from '../src/reports/coverPage.js';

const inst = { id: 1, name: 'Test Firm', infrastructure: [] };
const clients = [{ id: 1, fullName: 'NYC', shortName: 'NYC' }];
const occupations = [{ id: 10, name: 'Baker' }, { id: 20, name: 'Tailoring' }];
const tools = {
  10: [{ name: 'Oven', description: '', unit: 'pcs', quantity: 1, type: 'Tool' }],
  20: [{ name: 'Sewing machine', description: '', unit: 'pcs', quantity: 4, type: 'Tool' }],
};
const tender = { occupationAliases: { baker: 'Bakery and Pastry' } };
const render = (over = {}) => bolpatra.buildPrintHTML(inst, [], clients, '4b', null, {
  clients, occupations, bolpatraTools: tools, eoiToolsLevel: 'Level 1', selectedOccs: ['Baker', 'Tailoring'],
  eoiToolCols: ['sn', 'name', 'unit', 'quantity'], ...over,
});

describe('trade names as the client words them', () => {
  it('prints the client’s name on the 4(B) tools heading, and the standard one for the rest', () => {
    const html = render({ tender });
    expect(html).toContain('Tools and Equipment for Bakery and Pastry Training');
    expect(html).toContain('Tools and Equipment for Tailoring Training');
    expect(html).not.toContain('for Baker Training');
  });

  it('uses the standard name when the notice gave none', () => {
    expect(render()).toContain('Tools and Equipment for Baker Training');
  });

  it('carries the client’s name into the combined schedule', () => {
    expect(render({ tender, eoiCombineTools: true })).toContain('Bakery and Pastry');
  });

  it('renames a trade in the assignments but keeps its standard name for filtering', () => {
    const exp = { occupations: [{ ctevtOccupationId: 10, nameInLetter: 'Baker', trainees: 20 }, { ctevtOccupationId: 20, nameInLetter: 'Tailoring' }] };
    const [out] = aliasedExps([exp], { tender, occupations });
    expect(out.occupations[0].nameInLetter).toBe('Bakery and Pastry');
    expect(out.occupations[0].stdName).toBe('Baker');
    expect(out.occupations[1]).toBe(exp.occupations[1]);
    expect(exp.occupations[0].nameInLetter).toBe('Baker');
  });

  it('leaves the assignments alone when there is nothing to rename', () => {
    const exps = [{ occupations: [{ nameInLetter: 'Baker' }] }];
    expect(aliasedExps(exps, { tender: {} })).toBe(exps);
  });

  it('lists the trades on the cover, as the client names them, unless switched off or typed over', () => {
    const t = { title: 'T', reference: 'R', trades: ['Bakery and Pastry', 'Tailoring'] };
    const firms = [{ inst: { id: 1, name: 'A' }, exps: [] }];
    expect(coverModel(firms, { tender: t }).extras).toEqual(['Bakery and Pastry', 'Tailoring']);
    expect(coverModel(firms, { tender: t, cover: { trades: false } }).extras).toEqual([]);
    expect(coverModel(firms, { tender: t, cover: { lines: 'Package 1' } }).extras).toEqual(['Package 1']);
  });

  it('cuts a long trade list short on the cover', () => {
    const many = Array.from({ length: 12 }, (_, i) => `Trade ${i + 1}`);
    const out = tradeLines(many);
    expect(out).toHaveLength(9);
    expect(out[8]).toBe('and 4 more trades');
  });

  it('lists the 4(B) tools in the order the trades were selected, not the master list’s order', () => {
    const html = render({ selectedOccs: ['Tailoring', 'Baker'] });
    expect(html.indexOf('for Tailoring Training')).toBeGreaterThan(-1);
    expect(html.indexOf('for Tailoring Training')).toBeLessThan(html.indexOf('for Baker Training'));
    const back = render({ selectedOccs: ['Baker', 'Tailoring'] });
    expect(back.indexOf('for Baker Training')).toBeLessThan(back.indexOf('for Tailoring Training'));
  });
});
