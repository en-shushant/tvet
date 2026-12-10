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
    el.setAttribute('aria-label', { to: 'Addressee', subject: 'Subject', body: 'Wording', sname: 'Signatory name', sdesig: 'Signatory designation', sfirm: 'Firm named above the signature' }[f] || 'Letter text');
    const was = f === 'body' ? el.innerHTML : text(el);
    const oneLine = f === 'subject' || f === 'sname' || f === 'sdesig' || f === 'sfirm';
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
      else if (f === 'sfirm') handlers.signer?.(Number(el.dataset.i), { firm: now.replace(/\s+/g, ' ').trim() });
    });
  });

  // The subject's own tools: where it sits and what colour it is, shown while it is being edited.
  const sub = doc.querySelector('[data-f=subject]');
  const line = sub && sub.closest('[data-sub]');
  if (line && handlers.subjectStyle) {
    const bar = doc.createElement('div');
    bar.setAttribute('data-ui', '');
    bar.style.cssText = 'position:absolute;display:none;gap:4px;align-items:center;background:#fff;border:1px solid #c8d0e0;border-radius:8px;padding:3px 5px;box-shadow:0 4px 14px rgba(20,30,60,.18);font:12px system-ui,sans-serif;z-index:9;color:#222';
    const btn = (label, title, on) => { const b = doc.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title; b.style.cssText = 'border:1px solid #d5dbe8;background:#f6f8fc;border-radius:5px;min-width:26px;height:24px;cursor:pointer;font:inherit'; b.addEventListener('click', on); return b; };
    const put = (patch) => handlers.subjectStyle(patch, text(sub).replace(/\s+/g, ' ').trim());
    const color = doc.createElement('input'); color.type = 'color'; color.title = 'Subject colour'; color.style.cssText = 'width:26px;height:24px;padding:0;border:1px solid #d5dbe8;border-radius:5px;background:#fff;cursor:pointer';
    const cur = doc.defaultView.getComputedStyle(line).color.match(/\d+/g);
    if (cur) color.value = '#' + cur.slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('');
    color.addEventListener('change', () => put({ subjectColor: color.value.slice(1) }));
    bar.append(btn('Left', 'Align left', () => put({ subjectAlign: 'left' })), btn('Centre', 'Centre', () => put({ subjectAlign: 'center' })), btn('Right', 'Align right', () => put({ subjectAlign: 'right' })), color);
    bar.addEventListener('mousedown', (e) => { if (e.target !== color) e.preventDefault(); });   // keep the caret in the subject
    doc.body.appendChild(bar);
    const place = () => { const r = line.getBoundingClientRect(); bar.style.display = 'flex'; bar.style.left = Math.max(4, r.left + doc.defaultView.scrollX) + 'px'; bar.style.top = Math.max(2, r.top + doc.defaultView.scrollY - 34) + 'px'; };
    sub.addEventListener('focus', place);
    sub.addEventListener('blur', () => setTimeout(() => { if (!bar.contains(doc.activeElement)) bar.style.display = 'none'; }, 150));
  }

  // Each signature block can sit left, centre or right: a bar appears over it while one of its lines is edited.
  if (handlers.signer) {
    const bar = doc.createElement('div');
    bar.style.cssText = 'position:absolute;display:none;gap:4px;align-items:center;background:#fff;border:1px solid #c8d0e0;border-radius:8px;padding:3px 5px;box-shadow:0 4px 14px rgba(20,30,60,.18);font:12px system-ui,sans-serif;z-index:9;color:#222';
    let at = null;
    for (const [label, v] of [['Left', 'left'], ['Centre', 'center'], ['Right', 'right']]) {
      const b = doc.createElement('button'); b.type = 'button'; b.textContent = label; b.title = `Place this signature ${v === 'center' ? 'in the centre' : 'on the ' + v}`;
      b.style.cssText = 'border:1px solid #d5dbe8;background:#f6f8fc;border-radius:5px;min-width:26px;height:24px;cursor:pointer;font:inherit';
      b.addEventListener('click', () => { if (at != null) handlers.signer(at.i, { align: v }); });
      bar.append(b);
    }
    bar.addEventListener('mousedown', (e) => e.preventDefault());
    doc.body.appendChild(bar);
    doc.querySelectorAll('[data-sig]').forEach(cell => {
      const i = Number(cell.dataset.sig);
      cell.querySelectorAll('[data-f]').forEach(el => {
        el.addEventListener('focus', () => {
          at = { i }; const r = cell.getBoundingClientRect(); const w = doc.defaultView;
          bar.style.display = 'flex'; bar.style.left = Math.max(4, r.left + w.scrollX + r.width / 2 - 80) + 'px'; bar.style.top = Math.max(2, r.top + w.scrollY - 30) + 'px';
        });
        el.addEventListener('blur', () => setTimeout(() => { if (!cell.contains(doc.activeElement)) bar.style.display = 'none'; }, 150));
      });
    });
  }
}
