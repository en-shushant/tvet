import { esc } from './helpers.js';
import { coverThemeOf, coverSvg, styleOf, MODERN_LAYOUTS } from './coverDesign.js';

/**
 * The cover page of a submission: who it goes to, what for, who from, and when.
 *
 * What it says comes from the tender and the cover options chosen at export;
 * how it looks comes from the lead firm's own design (see coverDesign.js), so
 * every firm's cover is its own. Opened without a tender there is no notice to
 * describe, so nothing is made up: those lines are simply left out.
 */

export const COVER_KINDS = ['Expression of Interest', 'Request for Proposal', 'Technical Proposal', 'Financial Proposal'];
export const COVER_COPIES = ['', 'Original', 'Copy'];

const clean = (v) => String(v ?? '').trim();
const linesOf = (v) => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map(clean).filter(Boolean);
const monthYear = (d = new Date()) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

/** The kind of document this stage of a notice produces, before anyone changes it. */
export const defaultKind = (stage) => (clean(stage) === 'RFP' ? 'Technical Proposal' : 'Expression of Interest');
const refLabel = (kind) => (kind === 'Expression of Interest' ? 'EOI No.' : 'RFP No.');

/** The client's heading lines: the notice's own words, edited at export if wanted. */
export function clientLinesOf(tenderClient = {}, override) {
  const own = linesOf(override);
  if (own.length) return own;
  const c = tenderClient || {};
  const name = c.nameLines?.length ? c.nameLines : [c.fullName];
  const top = linesOf(c.topLines), bottom = linesOf(c.bottomLines);
  const gon = c.gon && !/government of nepal/i.test([...top, name[0]].join(' ')) && 'Government of Nepal';
  return [gon, ...top, ...name, ...bottom, c.address,
    [c.phone && `Tel: ${c.phone}`, c.email && `Email: ${c.email}`].filter(Boolean).join(', ')].filter(Boolean);
}

/** The notice's trades, as the client names them, one per line (a long list is cut short). */
export function tradeLines(trades = []) {
  const all = linesOf(trades);
  return all.length > 8 ? [...all.slice(0, 8), `and ${all.length - 8} more trades`] : all;
}

/** The model both renderers read. Pure, so it is tested. */
export function coverModel(firms = [], opts = {}) {
  const t = opts.tender || {};
  const c = opts.cover || {};
  const assets = c.assets || {};
  const lead = firms[0]?.inst || {};
  // The firm's own look, with whatever was chosen for this bid laid over it.
  const theme = coverThemeOf(c.design ? { ...lead, coverStyle: { ...styleOf(lead), ...c.design } } : lead);
  const isJv = firms.length > 1;
  const names = firms.map(f => clean(f.inst?.name)).filter(Boolean);

  const kind = COVER_KINDS.includes(c.kind) ? c.kind : defaultKind(t.stage);
  const submitted = [clean(t.submissionDate), clean(t.submissionTime)].filter(Boolean).join(', ');
  const wantNotOpen = c.doNotOpen ?? (kind !== 'Expression of Interest');
  const contact = (i) => [clean(i.address), [i.phone && `Tel: ${clean(i.phone)}`, i.email && `Email: ${clean(i.email)}`].filter(Boolean).join(', ')].filter(Boolean);

  return {
    theme,
    kind,
    copy: COVER_COPIES.includes(c.copy) ? c.copy : '',
    title: clean(t.title),
    refLabel: refLabel(kind),
    reference: clean(t.reference),
    extras: linesOf(c.lines).length ? linesOf(c.lines) : (c.trades === false ? [] : tradeLines(t.trades)),
    client: { lines: clientLinesOf(t.client, c.clientLines), heads: Math.max(3, linesOf(t.client?.topLines).length + (t.client?.nameLines?.length || 0) + (t.client?.gon ? 1 : 0)), crest: assets.crest || t.client?.logo || '' },
    by: {
      name: clean(t.applicant) || (isJv ? `${names.join(' – ')} JV` : names[0] || ''),
      tagline: theme.tagline,
      lines: isJv ? [] : contact(lead),
      members: isJv ? firms.map(f => ({ name: clean(f.inst?.name), lines: contact(f.inst || {}) })) : [],
      branch: theme.branch,
      logos: firms.map(f => assets.logos?.[f.inst?.id] || f.inst?.logo).filter(Boolean).slice(0, 3),
    },
    date: clean(c.date) || monthYear(),
    doNotOpen: wantNotOpen && submitted ? `Do not open before ${submitted}` : '',
    hasTender: !!(t.title || t.reference),
  };
}

/** A picture as a data URL, so an SVG or a new window can carry it. The original src if it cannot be fetched. */
export async function toDataUrl(src) {
  if (!src || String(src).startsWith('data:')) return src || '';
  try {
    const res = await fetch(src);
    if (!res.ok) return src;
    const blob = await res.blob();
    return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(src); r.readAsDataURL(blob); });
  } catch { return src; }
}

// ─── Print / PDF ─────────────────────────────────────────────────────────────

export const COVER_CSS = `
  @page cover { size: A4; margin: 0; }
  .cover { page: cover; position: relative; width: 210mm; height: 297mm; overflow: hidden;
           box-sizing: border-box; color: var(--cv-ink); font-family: var(--cv-font); }
  .cv-bg { position: absolute; inset: 0; }
  .cv-bg svg { width: 100%; height: 100%; display: block; }
  .cv-in { position: relative; height: 100%; box-sizing: border-box; padding: 20mm 22mm 20mm;
           display: flex; flex-direction: column; align-items: center; justify-content: space-between; text-align: center; }
  .cv-crest { display: block; height: 30mm; margin: 0 auto 4mm; }
  .cv-client p { margin: 0 0 1mm; font-size: 16px; font-weight: 700; line-height: 1.35; }
  .cv-client p.sm { font-weight: 400; font-size: 14px; }
  .cv-head { margin: 0; }
  .cv-kind { font-size: 40px; font-weight: 700; color: var(--cv-head); line-height: 1.1; letter-spacing: -.01em; }
  .cv-copy { display: inline-block; margin-top: 3mm; padding: 1mm 3.5mm; font-size: 11px; font-weight: 700; letter-spacing: .22em;
             text-transform: uppercase; color: var(--cv-label); border: 1px solid currentColor; }
  .cv-for { margin: 7mm 0 3mm; font-size: 15px; font-style: italic; }
  .cv-title { font-size: 27px; font-weight: 700; line-height: 1.25; letter-spacing: -.005em; color: var(--cv-head); max-width: 165mm; margin: 0 auto 3mm; text-wrap: balance; }
  .cv-ref { font-size: 16px; font-weight: 700; margin: 2mm 0; }
  .cv-extra { font-size: 17px; font-weight: 700; margin: 0; padding: 1.6mm 0; width: 135mm; max-width: 100%; border-bottom: .3mm solid currentColor; border-bottom-color: color-mix(in srgb, currentColor 35%, transparent); }
  .cv-extra.first { margin-top: 5mm; border-top: .3mm solid currentColor; border-top-color: color-mix(in srgb, currentColor 35%, transparent); }
  .cv-sec { margin-top: 0; width: 100%; }
  .cv-label { display: table; margin: 0 auto 3mm; font-size: 18px; font-weight: 700; color: var(--cv-label); }
  .cv-sec p { margin: 0 0 1.2mm; font-size: 14px; line-height: 1.4; }
  .cv-sec p.strong { font-size: 18px; font-weight: 700; }
  .cv-sec .tag { font-style: italic; }
  .cv-logos { display: flex; gap: 8mm; justify-content: center; align-items: center; margin-bottom: 3mm; }
  .cv-logos img { max-height: 24mm; max-width: 60mm; object-fit: contain; }
  .cv-member { margin-bottom: 2mm; }
  .cv-member p.strong { font-size: 13px; }
  .cv-member p { font-size: 11.5px; margin-bottom: .5mm; }
  .cv-foot { margin-top: 0; width: 100%; }
  .cv-open { font-size: 15px; font-weight: 700; color: var(--cv-label); margin-bottom: 3mm; }
  .cv-date { font-size: 17px; font-weight: 700; }
  /* Solid colour, double frame: the client first, the bidder in a box, the date on a tab. */
  .cv-frame { --cv-ink: var(--cv-on); --cv-head: var(--cv-on); --cv-label: var(--cv-on); }
  .cv-frame .cv-sec.by { border: 2px solid var(--cv-on); text-align: left; padding: 4mm 5mm; display: flex; gap: 5mm; align-items: center; width: calc(100% - 6mm); }
  .cv-frame .cv-sec.by .cv-logos { margin: 0; flex: none; flex-direction: column; gap: 3mm; }
  .cv-frame .cv-sec.by .cv-logos img { max-width: 38mm; max-height: 20mm; }
  .cv-frame .cv-sec.by .txt { flex: 1; min-width: 0; }
  .cv-frame .cv-sec.by p.strong { font-size: 13.5px; }
  .cv-frame .cv-date { display: inline-block; padding: 2.5mm 12mm; background: var(--cv-tab); border: 1px solid var(--cv-on); }
  .cv-frame .cv-kind { text-transform: uppercase; font-size: 24px; }
  /* Ruled classic: rules between blocks, a second colour for labels. */
  .cv-ruled { --cv-head: var(--cv-accent); --cv-label: var(--cv-accent2); }
  .cv-ruled .cv-kind { text-transform: uppercase; }
  .cv-ruled .cv-sec, .cv-ruled .cv-foot { border-top: 1.4px solid var(--cv-ink); padding-top: 4mm; }
  /* Wave header, watermark. */
  .cv-wave { --cv-head: var(--cv-accent); --cv-label: var(--cv-accent); }
  .cv-wave .cv-in { padding-top: 30mm; }
  .cv-wave .cv-label, .cv-plain .cv-label { text-decoration: underline; text-underline-offset: 2px; }
  /* Soft panels. */
  .cv-panel { --cv-head: var(--cv-accent); --cv-label: var(--cv-accent); }
  .cv-panel .cv-kind { display: inline-block; background: var(--cv-tint); padding: 2mm 6mm; }
  .cv-panel .cv-label { background: var(--cv-tint); padding: .8mm 4mm; }
  /* The newer designs: a colour accent on white, dark text, headings in the accent. */
  .cv-corners, .cv-ribbon, .cv-sidebar, .cv-circles, .cv-diagonal { --cv-head: var(--cv-accent); --cv-label: var(--cv-accent2); }
  .cv-ribbon .cv-in { padding-top: 26mm; padding-bottom: 22mm; }
  .cv-corners .cv-in { padding-top: 26mm; padding-bottom: 24mm; }
  .cv-sidebar .cv-in { padding-left: 32mm; }
  .cv-corners .cv-kind, .cv-ribbon .cv-kind, .cv-sidebar .cv-kind { text-transform: uppercase; letter-spacing: .02em; font-size: 34px; }
  .cv-circles .cv-label, .cv-diagonal .cv-label { border-bottom: 1.4px solid var(--cv-accent2); padding-bottom: .6mm; }
  /* The modern family: left-aligned, logo row on top, big title, compact Submitted to / by. */
  .cv-modern { --cv-head: var(--cv-accent); --cv-label: var(--cv-ink); }
  .cv-modern.cv-navy .cv-in, .cv-modern.cv-navy .cv-title, .cv-modern.cv-navy .cv-ref, .cv-modern.cv-navy .cv-extra, .cv-modern.cv-navy .cv-blk, .cv-modern.cv-navy .cv-date, .cv-modern.cv-navy .cv-open, .cv-modern.cv-navy .cv-copy, .cv-modern.cv-navy .cv-brand .n, .cv-modern.cv-navy .cv-brand .t { color: var(--cv-on); }
  .cv-modern.cv-navy .cv-kind b { color: var(--cv-accent2-on); }
  .cv-modern.cv-navy .cv-kind { color: var(--cv-on); }
  .cv-modern.cv-navy .cv-copy { border-color: var(--cv-on); }
  .cv-modern .cv-in { align-items: flex-start; text-align: left; padding: 20mm; }
  .cv-modern .cv-brand { display: flex; align-items: center; gap: 4mm; }
  .cv-modern .cv-brand img { max-height: 16mm; max-width: 38mm; object-fit: contain; }
  .cv-modern .cv-brand .n { font-size: 17px; font-weight: 700; color: var(--cv-head); line-height: 1.15; }
  .cv-modern .cv-brand .t { font-size: 10.5px; margin-top: .6mm; }
  .cv-modern .cv-head { max-width: 120mm; }
  .cv-modern .cv-kind { font-size: 44px; font-weight: 800; text-transform: uppercase; line-height: 1.04; letter-spacing: -.01em; color: var(--cv-head); }
  .cv-modern .cv-kind b { color: var(--cv-accent2); font-weight: 800; }
  .cv-modern .cv-title { font-size: 21px; font-weight: 500; line-height: 1.3; margin: 6mm 0 2mm; max-width: 116mm; color: var(--cv-ink); }
  .cv-modern .cv-ref { font-size: 13px; font-weight: 600; margin: 1mm 0; }
  .cv-modern .cv-extra, .cv-modern .cv-extra.first { font-size: 13px; font-weight: 500; border: 0; padding: .4mm 0; width: auto; margin: 0; }
  .cv-modern .cv-extra.first { margin-top: 3mm; }
  .cv-modern .cv-rule { width: 24mm; height: 1.2mm; background: var(--cv-accent2); margin: 8mm 0 0; }
  .cv-modern .cv-copy { margin-top: 4mm; }
  .cv-modern .cv-meta { max-width: 86mm; }
  .cv-modern .cv-blk { margin-bottom: 5mm; font-size: 12px; line-height: 1.4; }
  .cv-modern .cv-blk b { display: block; font-size: 12.5px; margin-bottom: .8mm; }
  .cv-modern .cv-blk p { margin: 0; }
  .cv-modern .cv-blk img { display: block; height: 12mm; margin-bottom: 2mm; }
  .cv-modern .cv-open { font-size: 12px; font-weight: 700; margin-bottom: 2mm; }
  .cv-modern .cv-date { font-size: 12.5px; font-weight: 500; }
  /* Plain letter. */
  .cv-plain { --cv-head: var(--cv-ink); --cv-label: var(--cv-ink); }
  .cv-plain .cv-kind { text-transform: uppercase; letter-spacing: .02em; }
`;

const vars = (th) => [
  `--cv-font:${th.font.css}`, `--cv-ink:${th.ink}`, `--cv-on:${th.onBg}`, `--cv-accent:${th.accent}`,
  `--cv-accent2:${th.accent2}`, `--cv-accent2-on:${th.accent2On}`, `--cv-tint:${th.tint}`, `--cv-tab:${th.tab}`,
].join(';');

const P = (s, cls = '') => `<p${cls ? ` class="${cls}"` : ''}>${esc(s)}</p>`;

/** The left-aligned family: the same facts, laid out like a modern proposal cover. */
function modernHTML(m) {
  const th = m.theme;
  const words = m.kind.split(' ');
  const last = words.pop();
  const kind = `${words.length ? `${esc(words.join(' '))}<br>` : ''}<b>${esc(last)}</b>`;
  const logos = m.by.logos.map(s => `<img src="${esc(s)}" alt="">`).join('');
  const brand = (logos || m.by.name)
    ? `<div class="cv-brand">${logos}<div>${m.by.name ? `<div class="n">${esc(m.by.name)}</div>` : ''}${m.by.tagline ? `<div class="t">${esc(m.by.tagline)}</div>` : ''}</div></div>` : '<div></div>';
  const crest = m.client.crest ? `<img src="${esc(m.client.crest)}" alt="">` : '';
  const to = m.client.lines.length ? `<div class="cv-blk"><b>Submitted to:</b>${crest}${m.client.lines.map(l => P(l)).join('')}</div>` : '';
  const members = m.by.members.length ? m.by.members.map(mem => P(mem.name)).join('') : (m.by.name ? P(m.by.name) : '');
  const by = members ? `<div class="cv-blk"><b>Submitted by:</b>${members}</div>` : '';
  const svg = coverSvg(th, '');
  return `<section class="cover cv-${th.layout} cv-modern" style="${esc(vars(th))}">
    <div class="cv-bg">${svg}</div>
    <div class="cv-in">
      ${brand}
      <header class="cv-head">
        <div class="cv-kind">${kind}</div>
        ${m.copy ? `<div class="cv-copy">${esc(m.copy)}</div>` : ''}
        ${m.title ? `<div class="cv-title">${esc(m.title)}</div>` : ''}
        ${m.reference ? `<div class="cv-ref">(${esc(m.refLabel)} ${esc(m.reference)})</div>` : ''}
        ${m.extras.map((l, i) => `<div class="cv-extra${i ? '' : ' first'}">${esc(l)}</div>`).join('')}
        <div class="cv-rule"></div>
      </header>
      <div class="cv-meta">${to}${by}${m.doNotOpen ? `<div class="cv-open">${esc(m.doNotOpen)}</div>` : ''}<div class="cv-date">${esc(m.date)}</div></div>
    </div>
  </section>`;
}

export function coverHTML(m) {
  const th = m.theme;
  const L = th.layout;
  if (MODERN_LAYOUTS.includes(L)) return modernHTML(m);
  const crest = m.client.crest ? `<img class="cv-crest" src="${esc(m.client.crest)}" alt="">` : '';
  const clientLines = m.client.lines.map((l, i) => P(l, i >= m.client.heads ? 'sm' : '')).join('');

  const head = `<header class="cv-head">
      <div class="cv-kind">${esc(m.kind)}</div>
      ${m.copy ? `<div class="cv-copy">${esc(m.copy)}</div>` : ''}
      ${m.title ? `<div class="cv-for">for</div><div class="cv-title">${esc(m.title)}</div>` : ''}
      ${m.reference ? `<div class="cv-ref">(${esc(m.refLabel)} ${esc(m.reference)})</div>` : ''}
      ${m.extras.map((l, i) => `<div class="cv-extra${i ? '' : ' first'}">${esc(l)}</div>`).join('')}
    </header>`;

  const to = m.client.lines.length && L !== 'frame'
    ? `<section class="cv-sec to"><span class="cv-label">Submitted to:</span>${crest}<div class="cv-client">${clientLines}</div></section>` : '';

  const logos = m.by.logos.length ? `<div class="cv-logos">${m.by.logos.map(s => `<img src="${esc(s)}" alt="">`).join('')}</div>` : '';
  const members = m.by.members.map(mem => `<div class="cv-member">${P(mem.name, 'strong')}${mem.lines.map(l => P(l)).join('')}</div>`).join('');
  const bidder = `${m.by.name ? P(m.by.name, 'strong') : ''}${m.by.tagline ? P(`“${m.by.tagline}”`, 'tag') : ''}${members}${m.by.lines.map(l => P(l)).join('')}`
    + (m.by.branch ? `<p><b>Branch office:</b> ${esc(m.by.branch)}</p>` : '');
  const by = (bidder || logos) ? `<section class="cv-sec by">${L === 'frame' ? '' : '<span class="cv-label">Submitted by:</span>'}${logos}<div class="txt">${bidder}</div></section>` : '';

  const top = L === 'frame' && m.client.lines.length ? `<div class="cv-client">${crest}${clientLines}</div>` : '';
  const foot = `<footer class="cv-foot">${m.doNotOpen ? `<div class="cv-open">${esc(m.doNotOpen)}</div>` : ''}<div class="cv-date">${esc(m.date)}</div></footer>`;

  const svg = coverSvg(th, m.by.logos[0] || '');
  return `<section class="cover cv-${L}" style="${esc(vars(th))}">
    <div class="cv-bg">${svg}</div>
    <div class="cv-in">${top}${head}${to}${by}${foot}</div>
  </section>`;
}

/** A whole HTML document of one cover, for a preview frame or a print window. */
export const coverDocument = (m) => `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
  :root { color-scheme: light; } html, body { margin: 0; background: #fff; }
  ${COVER_CSS}
</style></head><body>${coverHTML(m)}</body></html>`;

// ─── Word ────────────────────────────────────────────────────────────────────

/** Width and height of a PNG or JPEG from its bytes, or null. */
export function imageSize(buf) {
  try {
    const b = new Uint8Array(buf);
    if (b[0] === 0x89 && b[1] === 0x50) {
      const dv = new DataView(b.buffer, b.byteOffset);
      return { w: dv.getUint32(16), h: dv.getUint32(20) };
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const mk = b[i + 1];
        const len = (b[i + 2] << 8) | b[i + 3];
        if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
        i += 2 + len;
      }
    }
  } catch { /* fall through */ }
  return null;
}

const fit = (img, maxW, maxH) => {
  const s = imageSize(img.data) || { w: 1, h: 1 };
  const k = Math.min(maxW / s.w, maxH / s.h);
  return { width: Math.max(1, Math.round(s.w * k)), height: Math.max(1, Math.round(s.h * k)) };
};
const hex6 = (h) => String(h).replace('#', '').toUpperCase();

/**
 * The same page for Word. `assets` are fetched pictures: `bg` (the page behind
 * the text, anchored behind the page), `crest`, and `logos` — each { data, type }.
 * The text stays ordinary editable paragraphs.
 */
export function coverDocx(D, m, assets = {}) {
  const { Paragraph, TextRun, AlignmentType, ImageRun, Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType, VerticalAlign } = D;
  const th = m.theme;
  const L = th.layout;
  const font = th.font.docx;
  // White text belongs on the colour page; if that picture could not be made the
  // page is white, so the text has to be dark or it would not be there at all.
  const modern = MODERN_LAYOUTS.includes(L);
  const onColour = (L === 'frame' || L === 'navy') && !!assets.bg;
  const ink = hex6(onColour ? th.onBg : th.ink);
  const head = hex6(onColour ? th.onBg : L === 'plain' || L === 'frame' ? th.ink : th.accent);
  const label = hex6(onColour ? th.onBg : L === 'ruled' ? th.accent2 : L === 'plain' || L === 'frame' ? th.ink : th.accent);
  const C = modern ? AlignmentType.LEFT : AlignmentType.CENTER;
  // The modern designs keep their text clear of the shapes on the right of the page.
  const rightClear = modern ? 3200 : 0;

  const build = (gap, est) => {
  const g = (k) => { est.w += k; return Math.round(gap * k); };
  const run = (text, o = {}) => new TextRun({ text, font, size: o.size || 24, bold: !!o.bold, italics: !!o.italic, color: o.color || ink, underline: o.underline ? {} : undefined, allCaps: !!o.caps });
  const para = (text, o = {}) => { est.h += Math.max(1, Math.ceil(String(text).length * (o.size || 24) * 5.2 / 9000)) * (o.size || 24) * 12 + (o.before || 0) + (o.after ?? 60); return paraP(text, o); };
  const paraP = (text, o = {}) => new Paragraph({
    alignment: o.align ?? C, keepNext: true,
    spacing: { before: (o.before || 0) + (o.gap ? g(o.gap) : 0), after: o.after ?? 60 },
    indent: o.indent ? { left: modern ? 0 : o.indent, right: modern ? rightClear : o.indent } : (rightClear ? { right: rightClear } : undefined),
    border: o.box ? { top: o.box, bottom: o.box, left: o.box, right: o.box }
      : o.lines ? { ...(o.first ? { top: o.lines } : {}), bottom: o.lines }
      : o.rule ? { top: { style: BorderStyle.SINGLE, size: 8, color: ink, space: 6 } } : undefined,
    shading: o.shade ? { type: ShadingType.CLEAR, fill: o.shade, color: 'auto' } : undefined,
    children: text === '' ? [] : [run(text, o)],
  });
  const labelPara = (text) => para(text, { bold: true, size: 28, color: label, underline: L === 'wave' || L === 'plain', shade: L === 'panel' ? hex6(th.tint) : undefined, before: 120, gap: 1, after: 100, rule: L === 'ruled' });
  const pic = (img, maxW, maxH, name) => new ImageRun({ type: img.type === 'png' ? 'png' : 'jpg', data: img.data, transformation: fit(img, maxW, maxH), altText: { title: name, description: name, name } });

  const lead = [];
  let cur = [], mark = 0;
  const groups = [];
  const out = { push: (...a) => { cur.push(...a); } };
  const cut = () => { if (cur.length) groups.push({ items: cur, h: est.h - mark }); cur = []; mark = est.h; };
  if (assets.bg) {
    lead.push(new Paragraph({
      spacing: { before: 0, after: 0, line: 20, lineRule: 'exact' },
      children: [new ImageRun({
        type: 'png', data: assets.bg.data, transformation: { width: 794, height: 1123 },
        floating: {
          horizontalPosition: { relative: D.HorizontalPositionRelativeFrom.PAGE, offset: 0 },
          verticalPosition: { relative: D.VerticalPositionRelativeFrom.PAGE, offset: 0 },
          behindDocument: true, allowOverlap: true, lockAnchor: true, wrap: { type: D.TextWrappingType.NONE },
        },
        altText: { title: 'Cover background', description: 'Cover page design', name: 'cover-bg' },
      })],
    }));
  }

  const clientBlock = () => {
    const rows = [];
    if (assets.crest) rows.push(new Paragraph({ alignment: C, spacing: { after: 80 }, children: [pic(assets.crest, 100, 100, 'Crest')] }));
    m.client.lines.forEach((l, i) => rows.push(para(l, { bold: i < m.client.heads, size: i < m.client.heads ? 28 : 24 })));
    return rows;
  };

  if (L === 'frame' && m.client.lines.length) out.push(...clientBlock());

  out.push(para(m.kind, { bold: true, size: L === 'frame' ? 48 : 56, color: head, caps: L === 'frame' || L === 'ruled' || L === 'plain' || modern, before: 200, gap: 0.6, after: 80, shade: L === 'panel' ? hex6(th.tint) : undefined }));
  if (m.copy) {
    // A thin box round the marking, as on the printed cover; Word boxes the whole line, so keep it narrow.
    const edge = { style: BorderStyle.SINGLE, size: 6, color: label, space: 3 };
    out.push(para(m.copy.toUpperCase(), { bold: true, size: 22, color: label, after: 160, before: 60, box: edge, indent: 3400 }));
  }
  if (m.title) {
    out.push(para('for', { italic: true, size: 24, before: 160, after: 60 }));
    out.push(para(m.title, { bold: true, size: 40, color: head, after: 80 }));
  }
  if (m.reference) out.push(para(`(${m.refLabel} ${m.reference})`, { bold: true, size: 26, after: 80 }));
  // The trades, one to a line between fine rules, like the printed cover.
  const fine = { style: BorderStyle.SINGLE, size: 4, color: 'A0A0A0', space: 4 };
  m.extras.forEach((l, i) => out.push(para(l, { bold: true, size: 28, before: i ? 0 : 200, after: 60, lines: fine, first: i === 0, indent: 2200 })));

  cut();
  if (L !== 'frame' && m.client.lines.length) {
    out.push(labelPara('Submitted to:'));
    out.push(...clientBlock());
  }

  cut();
  const logoRun = (maxW, maxH) => (assets.logos || []).slice(0, 3).flatMap((l, i) => [...(i ? [run('    ')] : []), pic(l, maxW, maxH, 'Firm logo')]);
  const al = L === 'frame' ? AlignmentType.LEFT : C;
  const textRows = [];
  if (m.by.name) textRows.push(para(m.by.name, { bold: true, size: 30, color: head, align: al }));
  if (m.by.tagline) textRows.push(para(`“${m.by.tagline}”`, { italic: true, size: 22, align: al }));
  m.by.members.forEach(mem => {
    textRows.push(para(mem.name, { bold: true, size: 26, align: al, before: 80, after: 20 }));
    mem.lines.forEach(l => textRows.push(para(l, { size: 22, align: al, after: 20 })));
  });
  m.by.lines.forEach(l => textRows.push(para(l, { size: 22, align: al, after: 20 })));
  if (m.by.branch) textRows.push(para(`Branch office: ${m.by.branch}`, { size: 22, align: al, before: 60 }));

  if (L === 'frame') {
    if (textRows.length || assets.logos?.length) {
      const side = { style: BorderStyle.SINGLE, size: 12, color: ink };
      const box = { top: side, bottom: side, left: side, right: side };
      const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
      const hasLogo = !!assets.logos?.length;
      out.push(para('', { before: 200, gap: 1, after: 0 }));
      out.push(new Table({
        width: { size: 9400, type: WidthType.DXA },
        columnWidths: hasLogo ? [2800, 6600] : [9400],
        rows: [new TableRow({ children: [
          ...(hasLogo ? [new TableCell({ width: { size: 2800, type: WidthType.DXA }, borders: { ...box, right: none }, verticalAlign: VerticalAlign.CENTER,
            margins: { top: 100, bottom: 100, left: 140, right: 100 },
            children: [new Paragraph({ children: logoRun(120, 90) })] })] : []),
          new TableCell({ width: { size: hasLogo ? 6600 : 9400, type: WidthType.DXA }, borders: hasLogo ? { ...box, left: none } : box, verticalAlign: VerticalAlign.CENTER,
            margins: { top: 100, bottom: 100, left: 140, right: 140 }, children: textRows.length ? textRows : [para('')] }),
        ] })],
      }));
    }
  } else if (textRows.length || assets.logos?.length) {
    out.push(labelPara('Submitted by:'));
    if (assets.logos?.length) out.push(new Paragraph({ alignment: C, spacing: { after: 80 }, children: logoRun(150, 80) }));
    out.push(...textRows);
  }

  cut();
  if (m.doNotOpen) out.push(para(m.doNotOpen, { bold: true, size: 24, color: label, before: 200, gap: 1.6, after: 80, rule: L === 'ruled' }));
  out.push(para(m.date, { bold: true, size: 28, before: m.doNotOpen ? 60 : 200, gap: m.doNotOpen ? 0 : 1.6, shade: onColour ? hex6(th.tab) : undefined, rule: L === 'ruled' && !m.doNotOpen }));
  cut();
  // Each part of the cover is a row of one borderless table, and the rows add up to the page, so the
  // cover fills it whatever the content (Word has no "spread evenly"). A row grows if its content needs more.
  // Page height less what is not in a row: the anchor line, the line after the table, and the paragraph Word needs to hold the section break.
  const PAGE_USABLE = 15250 - 1900;   // a little slack, so a converter with slightly different line heights does not push the date onto a second page
  const K = 0.85;
  const spare = Math.max(0, PAGE_USABLE - K * groups.reduce((n, x) => n + x.h, 0));
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const noBorders = { top: none, bottom: none, left: none, right: none };
  const rows = groups.map((x, i) => new TableRow({
    cantSplit: true,
    height: { value: Math.round(K * x.h + spare / groups.length), rule: D.HeightRule.ATLEAST },
    children: [new TableCell({
      width: { size: 9800, type: WidthType.DXA }, borders: noBorders, margins: { top: 0, bottom: 0, left: 0, right: 0 },
      verticalAlign: i === groups.length - 1 ? VerticalAlign.BOTTOM : VerticalAlign.CENTER,
      children: x.items,
    })],
  }));
  return [...lead, new Table({
    width: { size: 9800, type: WidthType.DXA }, columnWidths: [9800],
    borders: { ...noBorders, insideHorizontal: none, insideVertical: none },
    rows,
  }), new Paragraph({ spacing: { before: 0, after: 0, line: 20, lineRule: 'exact' }, children: [] })];
  };
  return build(0, { h: 0, w: 0 });
}
