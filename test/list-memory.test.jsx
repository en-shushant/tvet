import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useRemembered, rememberScroll, useRestoreScroll, forgetLists } from '../src/utils/listMemory.js';

let container, root, seenScroll;
function Probe() {
  const [q, setQ] = useRemembered('t.q', '');
  useRestoreScroll('t', true);
  return <input aria-label="q" value={q} onChange={e => setQ(e.target.value)} />;
}
const tick = (ms = 60) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const mount = async () => { await act(async () => { root = createRoot(container); root.render(<Probe />); }); await tick(90); };
const type = async (v) => {
  const input = container.querySelector('input');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v); input.dispatchEvent(new Event('input', { bubbles: true })); });
};
/** What opening an item from the list does: mark the list's own history entry, then go to the item. */
const openItem = async () => { rememberScroll('t'); window.history.pushState(null, '', '/detail/1'); await act(async () => { root.unmount(); }); };

beforeEach(() => {
  forgetLists(); seenScroll = [];
  window.history.replaceState(null, '', `/list-${Math.random().toString(36).slice(2)}`);   // a new entry for each test
  window.scrollTo = (o) => seenScroll.push(o.top);
  Object.defineProperty(window, 'scrollY', { value: 420, configurable: true });
  container = document.createElement('div'); document.body.appendChild(container);
});
afterEach(async () => { await act(async () => { root?.unmount(); }); container.remove(); });

describe('list memory', () => {
  it('Back from an item returns to the same search and scroll', async () => {
    await mount();
    await type('Technical');
    await openItem();
    window.history.back(); await tick(80);
    await mount();
    expect(container.querySelector('input').value).toBe('Technical');
    await tick(100);
    expect(seenScroll).toEqual([420]);
  });

  it('a fresh visit (a new history entry, as from the sidebar) starts clean', async () => {
    await mount();
    await type('Technical');
    await openItem();
    window.history.pushState(null, '', '/list-again');
    await mount();
    expect(container.querySelector('input').value).toBe('');
    await tick(100);
    expect(seenScroll).toEqual([]);
  });
});
