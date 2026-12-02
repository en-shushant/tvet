/**
 * Adding a TOT in the person form: one click picks the giver and lands on the start date,
 * dates are typed as digits (English calendar), and a finished start date moves to the end date.
 */
import { describe, it, beforeEach, afterEach, expect } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { assertNoConsoleErrors } from './setup.js';
import { installFetchStub } from './fixtures.js';
import PersonEditor from '../src/components/pool/PersonEditor.jsx';

let container, root;
const TOT_RULE = { id: 7, name: 'Training of Trainers', kind: 'TOT', grant_scope: 'occupations', is_active: true };

const button = (text) => [...container.querySelectorAll('button')].find(b => b.textContent.trim() === text);
const type = async (el, value) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  await act(async () => { set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};

beforeEach(async () => {
  installFetchStub();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<PersonEditor person={null} rules={[]} occupations={[]} onSave={() => {}} onCancel={() => {}} />);
  });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
assertNoConsoleErrors();

describe('TOT quick entry', () => {
  it('offers one button for each giver', () => {
    expect(button('+ TOT · TITI')).toBeTruthy();
    expect(button('+ TOT · NAVT')).toBeTruthy();
    expect(button('+ TOT · other')).toBeTruthy();
  });

  it('adds a TOT with the giver chosen and the cursor on the start date', async () => {
    await act(async () => { button('+ TOT · NAVT').click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 5)); });
    const start = container.querySelector('#tot-start-0');
    expect(start).toBeTruthy();
    expect(document.activeElement).toBe(start);
    expect(start.getAttribute('placeholder')).toBe('YYYY-MM-DD');
    expect(container.textContent).toContain('National Academy of Vocational Training');
  });

  it('turns typed digits into a date, then moves on to the end date', async () => {
    await act(async () => { button('+ TOT · TITI').click(); });
    const start = container.querySelector('#tot-start-0');
    await type(start, '20240205');
    expect(container.querySelector('#tot-start-0').value).toBe('2024-02-05');
    expect(document.activeElement).toBe(container.querySelector('#tot-end-0'));
    await type(container.querySelector('#tot-end-0'), '20240215');
    expect(container.querySelector('#tot-end-0').value).toBe('2024-02-15');
    expect(container.textContent).toContain('Counted from the dates');   // 11 days
  });

  it('links the existing "Training of Trainers" rule, instead of saying a new rule will be made', async () => {
    await act(async () => { root.unmount(); });
    root = createRoot(container);
    await act(async () => {
      root.render(<PersonEditor person={null} rules={[TOT_RULE]} occupations={[]} onSave={() => {}} onCancel={() => {}} />);
    });
    await act(async () => { button('+ TOT · TITI').click(); });
    expect(container.textContent).not.toContain('is new');
    expect([...container.querySelectorAll('select')].some(sel => sel.value === '7')).toBe(true);
  });

  it('links the rule when the rules arrive after the TOT was added (the pool loads them a few seconds late)', async () => {
    await act(async () => { button('+ TOT · TITI').click(); });          // rules=[] at this point
    expect(container.textContent).toContain('is new');
    await act(async () => {
      root.render(<PersonEditor person={null} rules={[TOT_RULE]} occupations={[]} onSave={() => {}} onCancel={() => {}} />);
    });
    expect(container.textContent).not.toContain('is new');
    expect([...container.querySelectorAll('select')].some(sel => sel.value === '7')).toBe(true);
  });

  it('does not ask for a certificate number on a TOT, which has none (other trainings still do)', async () => {
    await act(async () => { button('+ TOT · TITI').click(); });
    expect(container.textContent).not.toContain('Certificate number');
    await act(async () => { button('+ Training').click(); });
    expect(container.textContent).toContain('Certificate number');
  });

  it('keeps the hyphens right when the date is typed a key at a time, as people do', async () => {
    await act(async () => { button('+ TOT · TITI').click(); });
    for (const key of '20191212') {
      const el = container.querySelector('#tot-start-0');
      await type(el, el.value + key);
    }
    expect(container.querySelector('#tot-start-0').value).toBe('2019-12-12');
    expect(document.activeElement).toBe(container.querySelector('#tot-end-0'));
    for (const key of '20191221') {
      const el = container.querySelector('#tot-end-0');
      await type(el, el.value + key);
    }
    expect(container.querySelector('#tot-end-0').value).toBe('2019-12-21');
  });

  it('flags a date that is not on the calendar', async () => {
    await act(async () => { button('+ TOT · TITI').click(); });
    await type(container.querySelector('#tot-start-0'), '20240230');
    expect(container.querySelector('#tot-start-0').getAttribute('aria-invalid')).toBe('true');
  });
});
