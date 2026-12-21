import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import AdDateBox from '../src/components/ui/AdDateBox.jsx';
import { bsDateInput } from '../src/utils/dateInput.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const blur = (el) => act(() => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });

describe('AdDateBox', () => {
  it('puts hyphens in, stops at four digits and only reports a complete date', () => {
    const onChange = vi.fn();
    act(() => root.render(<AdDateBox ariaLabel="d" value="" onChange={onChange} />));
    const box = host.querySelector('input');
    type(box, '202603');
    expect(box.value).toBe('2026-03');
    expect(onChange).not.toHaveBeenCalled();                 // half a date is never passed on
    type(box, '2026-03-17');
    expect(onChange).toHaveBeenLastCalledWith('2026-03-17');
    type(box, '20260317555');
    expect(box.value).toBe('2026-03-17');
  });
  it('puts the last good date back when left half-typed', () => {
    act(() => root.render(<AdDateBox ariaLabel="d" value="2026-03-17" onChange={() => {}} />));
    const box = host.querySelector('input');
    type(box, '2026-0');
    blur(box);
    expect(box.value).toBe('2026-03-17');
  });
});

describe('a BS box', () => {
  it('fills the slashes and refuses a six-digit year', () => {
    function T() { const [v, setV] = useState(''); return <input aria-label="bs" {...bsDateInput(v, setV)} />; }
    act(() => root.render(<T />));
    const box = host.querySelector('input');
    type(box, '20810427');
    expect(box.value).toBe('2081/04/27');
    type(box, '208104279');
    expect(box.value).toBe('2081/04/27');
    expect(box.getAttribute('aria-invalid')).toBeNull();
    type(box, '2081/13/01');
    expect(box.getAttribute('aria-invalid')).toBe('true');
  });
});
