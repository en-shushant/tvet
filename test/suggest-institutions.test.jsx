/**
 * The institute field: it lists what is already entered, and offers to add a name that is not there.
 */
import { describe, it, beforeEach, afterEach, expect, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import SuggestInput from '../src/components/ui/SuggestInput.jsx';
import { withTyped } from '../src/components/pool/useInstitutions.js';

let container, root, latest;
const NAMES = ['Kathmandu Technical Training Institute', 'Western Lalitpur TTI', 'Himalayan Skills Centre'];
function Probe(props) {
  const [v, setV] = useState('');
  latest = v;
  return <SuggestInput className="tw-in" value={v} onChange={setV} suggestions={NAMES} groupLabel="Already entered" {...props} />;
}
const mount = (props) => act(async () => { root.render(<Probe {...props} />); });
const input = () => container.querySelector('input');
const focus = () => act(async () => { input().dispatchEvent(new FocusEvent('focusin', { bubbles: true })); });
const type = (v) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input(), v);
  input().dispatchEvent(new Event('input', { bubbles: true }));
});
const options = () => [...document.body.querySelectorAll('[role=option]')].map(o => o.textContent);
const click = (el) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); document.body.querySelectorAll('[role=listbox]').forEach(n => n.remove()); });

describe('institute suggestions', () => {
  it('lists what is already entered when the field is focused, under the given heading', async () => {
    await mount({ limit: 60 });
    await focus();
    expect(options()).toEqual(NAMES);
    expect(document.body.querySelector('.sel-group').textContent).toBe('Already entered');
  });

  it('narrows the list as you type, and picks one', async () => {
    await mount({ limit: 60 });
    await focus(); await type('lalit');
    expect(options()).toEqual(['Western Lalitpur TTI']);
    await click(document.body.querySelector('[role=option]'));
    expect(latest).toBe('Western Lalitpur TTI');
  });

  it('offers to add a name that is not in the list, and keeps it when chosen', async () => {
    await mount({ limit: 60, creatable: true });
    await focus(); await type('Brand New Training Centre');
    expect(options()).toEqual(['Add “Brand New Training Centre” as a new entry']);
    await click(document.body.querySelector('[role=option]'));
    expect(latest).toBe('Brand New Training Centre');
  });

  it('does not offer to add a name that is already there, whatever its capitals', async () => {
    await mount({ limit: 60, creatable: true });
    await focus(); await type('himalayan skills centre');
    expect(options().some(o => o.startsWith('Add '))).toBe(false);
  });

  it('shows only a few by default, and as many as asked for when limit is raised', async () => {
    const many = Array.from({ length: 30 }, (_, i) => `Institute ${i}`);
    await mount({ suggestions: many });
    await focus();
    expect(options()).toHaveLength(8);
    await act(async () => { root.render(<Probe suggestions={many} limit={60} />); });
    await focus();
    expect(options().length).toBe(30);
  });
});

describe('withTyped', () => {
  it('adds names typed on other rows after the saved ones, without repeats or blanks', () => {
    expect(withTyped(['A Institute', 'B Institute'], ['b institute', 'C Institute', '  ', null, 'C Institute']))
      .toEqual(['A Institute', 'B Institute', 'C Institute']);
  });
});
