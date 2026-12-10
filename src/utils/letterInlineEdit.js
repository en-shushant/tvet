/**
 * Edit a letter where it is drawn. The preview page marks the parts that can be changed with data-f
 * (to, subject, body, sname, sdesig); this makes them editable and reports each change when the writer
 * leaves the part, so the preview is not redrawn under the cursor while they type.
 *
 *   handlers: { to(lines), subject(text), body(html), signer(index, { name?, designation? }) }
 */
const MARK = `
[data-f]{outline:1px dashed transparent;outline-offset:2px;border-radius:2px;cursor:text;transition:outline-color .12s,background-color .12s}
[data-f]:hover{outline-color:rgba(37,99,235,.45);background:rgba(37,99,235,.05)}
[data-f] .fld{background:#e8efff;color:#1d3f9f;border-radius:3px;padding:0 2px;font-family:ui-monospace,Menlo,monospace;font-size:.92em}
[data-f]:focus{outline:2px solid rgba(37,99,235,.8);background:rgba(37,99,235,.07)}`;

export function enableInlineEdit(doc, handlers) {
  if (!doc || doc.__inlineEdit) return;
  doc.__inlineEdit = true;
  const st = doc.createElement('style'); st.textContent = MARK; doc.head.appendChild(st);
  const text = (el) => (el.innerText || '').replace(/ /g, ' ');

  // A fill-in such as {who} is drawn as a chip, so it reads as a field and not as ordinary wording.
  const FIELD = /\{(?:who|tender|notice|attorney|grantors)\}/g;
  const chip = (root) => {
    const w = doc.createTreeWalker(root, 4); const hits = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) if (FIELD.test(n.nodeValue)) hits.push(n); else FIELD.lastIndex = 0;
    for (const n of hits) {
      const frag = doc.createDocumentFragment(); let at = 0; FIELD.lastIndex = 0;
      for (let m = FIELD.exec(n.nodeValue); m; m = FIELD.exec(n.nodeValue)) {
        frag.append(n.nodeValue.slice(at, m.index));
        const s = doc.createElement('span'); s.className = 'fld'; s.textContent = m[0]; frag.append(s); at = m.index + m[0].length;
      }
      frag.append(n.nodeValue.slice(at)); n.replaceWith(frag);
    }
  };
  doc.querySelectorAll('[data-f=body],[data-f=subject]').forEach(chip);

  doc.querySelectorAll('[data-f]').forEach(el => {
    const f = el.dataset.f;
    el.contentEditable = 'true';
    el.spellcheck = true;
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-label', { to: 'Addressee', subject: 'Subject', body: 'Wording', sname: 'Signatory name', sdesig: 'Signatory designation' }[f] || 'Letter text');
    const was = f === 'body' ? el.innerHTML : text(el);
    const oneLine = f === 'subject' || f === 'sname' || f === 'sdesig';
    el.addEventListener('keydown', (e) => { if (oneLine && e.key === 'Enter') { e.preventDefault(); el.blur(); } });
    if (f !== 'body') el.addEventListener('paste', (e) => {      // plain text only, so a paste cannot bring in styling
      e.preventDefault();
      const t = (e.clipboardData?.getData('text/plain') || '').replace(oneLine ? /\s*\n+\s*/g : /$^/, ' ');
      doc.execCommand('insertText', false, t);
    });
    el.addEventListener('blur', () => {
      if (f === 'body') { const html = el.innerHTML; if (html !== was) handlers.body?.(html); return; }
      const now = text(el);
      if (now === was) return;
      if (f === 'to') handlers.to?.(now.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 8));
      else if (f === 'subject') handlers.subject?.(now.replace(/\s+/g, ' ').trim());
      else if (f === 'sname') handlers.signer?.(Number(el.dataset.i), { name: now.replace(/\s+/g, ' ').trim() });
      else if (f === 'sdesig') handlers.signer?.(Number(el.dataset.i), { designation: now.replace(/\s+/g, ' ').trim() });
    });
  });
}
