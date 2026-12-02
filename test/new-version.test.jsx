/** A tab left open across a deploy says so, and never reloads by itself. */
import { describe, it, beforeEach, afterEach, expect } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import UpdateNotice from '../src/components/ui/UpdateNotice.jsx';
import { entryOf, loadedEntry, isNewVersionOut } from '../src/utils/newVersion.js';

const html = (hash) => `<!doctype html><html><head><script type="module" crossorigin src="/assets/index-${hash}.js"></script></head><body></body></html>`;
const reply = (body, ok = true) => () => Promise.resolve({ ok, text: () => Promise.resolve(body) });

let script;
beforeEach(() => { script = document.createElement('script'); script.setAttribute('src', '/assets/index-OLD123.js'); document.head.appendChild(script); });
afterEach(() => script.remove());

describe('finding the running and the latest build', () => {
  it('reads the hashed entry script from this page and from fetched HTML', () => {
    expect(loadedEntry()).toBe('/assets/index-OLD123.js');
    expect(entryOf(html('NEW456'))).toBe('/assets/index-NEW456.js');
    expect(entryOf('<html></html>')).toBeNull();
  });
  it('is not stale when the server still names the same build', async () => {
    expect(await isNewVersionOut(reply(html('OLD123')))).toBe(false);
  });
  it('is stale when the server names a different build', async () => {
    expect(await isNewVersionOut(reply(html('NEW456')))).toBe(true);
  });
  it('says nothing when the check fails or the answer is not a page', async () => {
    expect(await isNewVersionOut(() => Promise.reject(new Error('offline')))).toBe(false);
    expect(await isNewVersionOut(reply('oops', false))).toBe(false);
    expect(await isNewVersionOut(reply('{"error":"x"}'))).toBe(false);
  });
  it('does nothing in dev, where the script has no hash', async () => {
    script.setAttribute('src', '/src/main.jsx');
    expect(await isNewVersionOut(reply(html('NEW456')))).toBe(false);
  });
});

describe('the notice', () => {
  let container, root, realFetch;
  beforeEach(() => { realFetch = globalThis.fetch; container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
  afterEach(async () => { globalThis.fetch = realFetch; await act(async () => root.unmount()); container.remove(); });
  const mount = async () => { await act(async () => { root.render(<UpdateNotice everyMs={3600000} />); }); await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

  it('stays away when this is the current build', async () => {
    globalThis.fetch = reply(html('OLD123'));
    await mount();
    expect(container.textContent).toBe('');
  });
  it('appears when a newer build is out, and "Later" puts it away', async () => {
    globalThis.fetch = reply(html('NEW456'));
    await mount();
    expect(container.textContent).toContain('A new version of TVET Track is ready.');
    expect(container.querySelector('[role=status]')).toBeTruthy();
    await act(async () => { [...container.querySelectorAll('button')].find(b => b.textContent === 'Later').click(); });
    expect(container.textContent).toBe('');
  });
});
