import { describe, it, expect } from 'vitest';
import { buildTodo } from '../src/components/dashboard/TodoList.jsx';
import { todayUtcDay } from '../src/components/tenders/kpis.js';

const ad = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const tender = (id, title, days, status = 'Preparing') => ({ id, title, reference_no: `R${id}`, stage: 'EOI', status, submission_date: ad(days), submission_time: '23:59', parent_tender_id: null });

describe('Home to-do list', () => {
  it('puts passed and nearly due items first, and leaves far deadlines and finished bids out', () => {
    const items = buildTodo({
      today: todayUtcDay(),
      tenders: [tender(1, 'Far away', 40), tender(2, 'Soon', 5), tender(3, 'Passed', -4), tender(4, 'Won', 2, 'Awarded')],
      openItems: [{ tender_id: 2, title: 'Soon', open: 3 }],
      files: [{ id: 9, institute_id: 1, acronym: 'ABC', file_name: 'Tax clearance.pdf', expiry_date: ad(-10) }, { id: 8, institute_id: 1, file_name: 'Fine.pdf', expiry_date: ad(300) }],
    });
    const keys = items.map(i => i.key);
    expect(keys).toContain('t2'); expect(keys).toContain('t3'); expect(keys).toContain('f9'); expect(keys).toContain('o2');
    expect(keys).not.toContain('t1'); expect(keys).not.toContain('t4'); expect(keys).not.toContain('f8');
    expect(items[items.length - 1].key).toBe('o2');                       // the checklist reminder is least urgent
    expect(items.findIndex(i => i.key === 't3')).toBeLessThan(items.findIndex(i => i.key === 't2'));   // passed before due soon
  });
  it('is empty when nothing is waiting', () => { expect(buildTodo({ tenders: [], openItems: [], files: [] })).toEqual([]); });
});
