/** @vitest-environment jsdom */
import { describe, it, expect } from 'vitest';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { useBackClose } from '../src/utils/backClose.js';
import { go } from '../src/utils/route.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms = 80) => new Promise(r => setTimeout(r, ms));

function Page() {
  const [open, setOpen] = useState(false);
  return <div><button id="o" onClick={() => setOpen(true)}>open</button>{open && <Overlay onClose={() => setOpen(false)} />}</div>;
}
function Overlay({ onClose }) {
  useBackClose(onClose);
  return <div id="ov"><button id="c" onClick={onClose}>close</button></div>;
}

describe('browser Back and an open overlay', () => {
  it('Back closes the overlay and stays on the page; closing by button leaves no extra entry', async () => {
    window.history.replaceState(null, '', '/shortlisting');
    const base = window.history.length;
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<Page />); });
    await act(async () => { el.querySelector('#o').click(); });
    expect(el.querySelector('#ov')).not.toBeNull();
    await act(async () => { window.history.back(); await wait(); });
    expect(el.querySelector('#ov')).toBeNull();
    expect(window.location.pathname).toBe('/shortlisting');
    // close with the button: the entry is taken away, history does not grow
    await act(async () => { el.querySelector('#o').click(); });
    await act(async () => { el.querySelector('#c').click(); });
    await act(async () => { await wait(300); });
    expect(el.querySelector('#ov')).toBeNull();
    expect(window.history.state?.tvetOverlay).toBeFalsy();
    expect(window.history.length).toBeLessThanOrEqual(base + 1);
  });

  it('going somewhere while an overlay is open replaces its entry', async () => {
    window.history.replaceState(null, '', '/institutes');
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<Page />); });
    await act(async () => { el.querySelector('#o').click(); });
    const n = window.history.length;
    go('tenders');
    expect(window.history.length).toBe(n);
    expect(window.location.pathname).toBe('/tenders');
  });
});
