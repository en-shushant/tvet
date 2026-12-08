import { describe, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('../src/utils/api.js', () => ({ api: vi.fn(async (m, path, body) => ({ letter_templates: body.key ? { [body.key]: { subject: body.subject, body: body.body } } : {} })) }));
import { api } from '../src/utils/api.js';
import FirmLettersCard from '../src/components/institute/FirmLettersCard.jsx';

const click = (el) => act(async () => { el.click(); });
const leaf = (root, txt) => [...root.querySelectorAll('*')].find(b => b.children.length === 0 && b.textContent.trim() === txt);
const type = (box, v) => act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, v); box.dispatchEvent(new Event('input', { bubbles: true })); });

describe('letters and formats card', () => {
  it('shows fill-ins as bracketed words and saves them back as fill-ins', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<FirmLettersCard institute={{ id: 7, name: 'Acme Training', acronym: 'ACME' }} token="t" canEdit />); });
    expect(el.textContent).not.toMatch(/\{(who|name|duties)\}/);
    await click(leaf(el, 'Edit'));                       // the experience letter is first
    const box = el.querySelector('textarea');
    expect(box.value).toContain('[Name]');
    expect(box.value).not.toContain('{name}');
    await type(box, box.value + '\n\nBest wishes.');
    await click(leaf(el, 'Save'));
    expect(api).toHaveBeenCalledWith('PUT', '/institutes/7/exp-letter-template', expect.objectContaining({ template: expect.stringContaining('{name}') }), 't');
    expect(el.textContent).toContain('Uses this firm’s own wording');
    await act(async () => root.unmount());
  });
  it('writes the firm’s own name into an EOI letter and saves it back as a fill-in', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<FirmLettersCard institute={{ id: 7, name: 'Acme Training', acronym: 'ACME' }} token="t" canEdit />); });
    await click([...el.querySelectorAll('*')].filter(b => b.children.length === 0 && b.textContent.trim() === 'Edit')[3]);   // self-declaration: conflict of interest
    const box = el.querySelector('textarea');
    expect(box.value).toContain('ACME');
    await click(leaf(el, 'Save'));
    const call = api.mock.calls.at(-1);
    expect(call[1]).toBe('/institutes/7/letter-templates');
    expect(call[2].body).toContain('{who}');
    expect(call[2].body).not.toContain('ACME');
    await act(async () => root.unmount());
  });
});
