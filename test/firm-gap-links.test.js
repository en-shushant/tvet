import { describe, it, expect, vi, beforeEach } from 'vitest';
import { firmGaps, gapWhere, openGap } from '../src/utils/firmGaps.js';

describe('where a firm-data gap is put right', () => {
  beforeEach(() => { globalThis.sessionStorage = (() => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; })(); });

  it('knows a place for every gap the check can report', () => {
    const facts = { assignments: 0 };
    const keys = firmGaps(facts).map(g => g.key);
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) {
      const w = gapWhere(k);
      expect(Boolean(w.edit) !== Boolean(w.tab)).toBe(true);
    }
  });

  it('sends form fields to the edit form, and lists to their tab', () => {
    expect(gapWhere('contact_designation')).toMatchObject({ edit: 'Contact person designation', eoi: true });
    expect(gapWhere('turnover')).toEqual({ tab: 'tax' });
    expect(gapWhere('assignments')).toEqual({ tab: 'experience' });
  });

  it('leaves a note for the firm page and goes there', () => {
    const go = vi.fn();
    openGap(go, 7, 'org_profile');
    expect(go).toHaveBeenCalledWith('detail/7');
    expect(JSON.parse(sessionStorage.getItem('inst_edit_7')).edit).toMatch(/organization/);
    openGap(go, 7, 'tax_clearance');
    expect(sessionStorage.getItem('inst_tab_7')).toBe('tax');
  });
});
