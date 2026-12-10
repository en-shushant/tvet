/**
 * The wording of a letter as formatted blocks, so it can be edited with bold, italics, underline,
 * colour, alignment and bullets and then drawn the same way in the page preview, the PDF and Word.
 *
 * A body is either the old plain text (blank line between paragraphs, "- " for bullets) or a small
 * HTML subset written by the editor. blocksOf() reads both; toHtml() writes the subset back out, so
 * anything else a paste brings in is dropped rather than stored.
 *
 *   block  { li: boolean, align: 'left'|'center'|'right'|'justify', runs: [{ t, b, i, u, c }] }
 */
import { parseBody } from './eoiLetters.js';

const ALIGNS = ['left', 'center', 'right', 'justify'];
const BLOCK_TAGS = ['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'LI'];

const hex = (v) => {
  const s = String(v || '').trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(s); if (m) return m[1];
  m = /^#([0-9a-f]{3})$/.exec(s); if (m) return m[1].split('').map(x => x + x).join('');
  m = /^rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(s);
  return m ? [m[1], m[2], m[3]].map(n => Number(n).toString(16).padStart(2, '0')).join('') : '';
};
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function plainBlocks(body) {
  const out = [];
  for (const b of parseBody(body)) {
    if (b.heading) out.push({ li: false, align: 'left', runs: [{ t: b.heading, b: true }] });
    if (b.head) out.push({ li: false, align: 'justify', runs: [{ t: b.head }] });
    for (const x of b.bullets) out.push({ li: true, align: 'justify', runs: [{ t: x }] });
  }
  return out;
}

function htmlBlocks(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const out = [];
  let cur = null;
  const open = (li, align) => { cur = { li, align, runs: [] }; out.push(cur); return cur; };
  const alignOf = (el, inherited) => {
    const a = (el.style && el.style.textAlign) || el.getAttribute?.('align') || '';
    return ALIGNS.includes(a) ? a : inherited;
  };
  const walk = (node, st, li, align) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        const t = n.nodeValue.replace(/\s+/g, ' ');
        if (!t.trim() && !cur) continue;
        (cur || open(li, align)).runs.push({ t, ...st });
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      if (tag === 'BR') { (cur || open(li, align)).runs.push({ t: '\n', ...st }); continue; }
      if (tag === 'UL' || tag === 'OL') { cur = null; walk(n, st, true, align); cur = null; continue; }
      const next = { ...st };
      if (tag === 'B' || tag === 'STRONG' || /^(bold|[6-9]00)$/.test(n.style?.fontWeight || '')) next.b = true;
      if (tag === 'I' || tag === 'EM' || n.style?.fontStyle === 'italic') next.i = true;
      if (tag === 'U' || /underline/.test(n.style?.textDecoration || n.style?.textDecorationLine || '')) next.u = true;
      const c = hex(n.style?.color || (tag === 'FONT' ? n.getAttribute('color') : ''));
      if (c) next.c = c;
      if (BLOCK_TAGS.includes(tag)) {
        cur = null;
        const isLi = tag === 'LI' || li;
        const al = alignOf(n, align);
        const before = out.length;
        walk(n, next, isLi, al);
        // a block with nothing in it is a blank line the writer left on purpose
        if (out.length === before) open(isLi, al).runs.push({ t: '' });
        cur = null;
      } else walk(n, next, li, align);
    }
  };
  walk(doc.body, {}, false, 'justify');
  for (const b of out) {
    b.runs = b.runs.filter((r, k, a) => !(r.t === '' && a.length > 1));
    if (b.runs.length) b.runs[0] = { ...b.runs[0], t: b.runs[0].t.replace(/^\s+/, '') };
    const last = b.runs.length - 1;
    if (last >= 0) b.runs[last] = { ...b.runs[last], t: b.runs[last].t.replace(/\s+$/, '') };
  }
  return out;
}

export const isRich = (body) => /^\s*</.test(String(body || ''));
export const blocksOf = (body) => (isRich(body) ? htmlBlocks(body) : plainBlocks(body));

const runHtml = (r) => {
  let h = esc(r.t).replace(/\n/g, '<br>');
  if (r.c) h = `<span style="color:#${r.c}">${h}</span>`;
  if (r.u) h = `<u>${h}</u>`;
  if (r.i) h = `<i>${h}</i>`;
  if (r.b) h = `<b>${h}</b>`;
  return h;
};

/** Blocks as the stored / editable HTML. */
export function toHtml(blocks) {
  let h = '', inList = false;
  for (const b of blocks) {
    if (b.li && !inList) { h += '<ul>'; inList = true; }
    if (!b.li && inList) { h += '</ul>'; inList = false; }
    const inner = b.runs.map(runHtml).join('') || '<br>';
    h += b.li ? `<li style="text-align:${b.align}">${inner}</li>` : `<p style="text-align:${b.align}">${inner}</p>`;
  }
  return h + (inList ? '</ul>' : '');
}

/** Anything the editor or a paste hands over, cut down to what a letter may hold. */
export const sanitize = (html) => toHtml(htmlBlocks(html));
/** The same blocks, ready for the editor. */
export const editorHtml = (body) => toHtml(blocksOf(body));
