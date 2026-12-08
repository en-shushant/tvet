import { describe, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('../src/utils/api.js', () => ({ api: vi.fn(async (m, path, body) => ({ letter_templates: { [body.key]: { subject: body.subject, body: body.body } } })) }));
import { api } from '../src/utils/api.js';
import FirmLetterWording from '../src/components/institute/FirmLetterWording.jsx';

describe('firm letter wording', () => {
  it('shows the standard wording with fill-ins and saves an edit to the firm', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<FirmLetterWording institute={{ id: 7, letterTemplates: {} }} token="t" canEdit />); });
    const box = el.querySelector('textarea[aria-label="Wording of Self-declaration: not blacklisted"]');
    expect(box.value).toContain('{who}');
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => { set.call(box, 'Our own text for {who}.'); box.dispatchEvent(new Event('input', { bubbles: true })); });
    const save = [...box.closest('details').querySelectorAll('*')].find(b => b.children.length === 0 && /^Save wording$/.test(b.textContent.trim()));
    await act(async () => { save.click(); });
    expect(api).toHaveBeenCalledWith('PUT', '/institutes/7/letter-templates', expect.objectContaining({ key: 'sdBlacklist', body: 'Our own text for {who}.' }), 't');
    expect(el.textContent).toContain('saved for this firm');
    await act(async () => root.unmount());
  });
});
