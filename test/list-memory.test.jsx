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
const mount = async () => { await act(async () => { root = createRoot(container); root.render(<Probe />); }); await act(async () => { await new Promise(r => setTimeout(r, 90)); }); };

beforeEach(() => {
  forgetLists(); seenScroll = [];
  window.scrollTo = (o) => seenScroll.push(o.top);
  container = document.createElement('div'); document.body.appendChild(container);
});
afterEach(async () => { await act(async () => { root?.unmount(); }); container.remove(); });

describe('list memory', () => {
  it('a remounted list starts from the search it was left with', async () => {
    await mount();
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const input = container.querySelector('input');
    await act(async () => { set.call(input, 'Technical'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { root.unmount(); });
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });   // Back from an item
    await mount();
    expect(container.querySelector('input').value).toBe('Technical');
  });

  it('a fresh visit starts clean, so a leftover filter never looks like missing data', async () => {
    await mount();
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const input = container.querySelector('input');
    await act(async () => { set.call(input, 'Technical'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { root.unmount(); });
    await mount();                                     // no Back in between: the sidebar
    expect(container.querySelector('input').value).toBe('');
  });

  it('scrolls back only when the way back was Back, not a fresh visit', async () => {
    Object.defineProperty(window, 'scrollY', { value: 420, configurable: true });
    rememberScroll('t');
    await mount();                                   // a fresh visit through the sidebar
    expect(seenScroll).toEqual([]);
    rememberScroll('t');
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });   // Back
    await act(async () => { root.unmount(); });
    await mount();
    expect(seenScroll).toEqual([420]);
  });
});
