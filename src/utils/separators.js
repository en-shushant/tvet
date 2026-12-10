import { esc } from '../reports/helpers.js';

/**
 * Annex separator sheets: the divider page that goes in front of each annex of a submission.
 * Every firm picks one of the designs below; each annex gets a sheet in it. Drawn with CSS alone,
 * so the same HTML previews on screen and prints (or saves as PDF) at A4.
 *
 * These are printed on coloured paper, so every design is line work in one dark ink: no filled shapes,
 * no tinted backgrounds and no light-on-dark text. A fill would print as a solid block of toner on the
 * paper colour; an outline or a rule keeps the paper showing through.
 */
export const DEFAULT_ANNEXES = [
  'Company registration certificate',
  'PAN / VAT registration certificate',
  'Tax clearance certificate',
  'Renewal and affiliation certificates',
  'Experience certificates and work orders',
  'Curriculum vitae of proposed staff',
  'Financial statements',
  'Other supporting documents',
];

/** key → label, the main colour, and how the Word version is set (font, alignment, framing). */
export const SEPARATOR_THEMES = {
  frame:   { label: 'Classic frame',     color: '1F3A5F', ink: '1F3A5F', font: 'Georgia',   align: 'center', frame: true,  shade: false },
  block:   { label: 'Bold bar',          color: '134E4A', ink: '134E4A', font: 'Arial',     align: 'left',   frame: false, shade: false },
  geo:     { label: 'Geometric',         color: '7C2D12', ink: '431407', font: 'Arial',     align: 'left',   frame: false, shade: false },
  minimal: { label: 'Minimal rule',      color: '111111', ink: '111111', font: 'Calibri',   align: 'left',   frame: false, shade: false },
  motif:   { label: 'Nepali border',     color: '7F1D1D', ink: '7F1D1D', font: 'Georgia',   align: 'center', frame: true,  shade: false },
  band:    { label: 'Corporate rules',   color: '0B2545', ink: '0B2545', font: 'Arial',     align: 'left',   frame: false, shade: false },
  diag:    { label: 'Diagonal line',     color: '3B0764', ink: '2E1065', font: 'Arial',     align: 'left',   frame: false, shade: false },
  badge:   { label: 'Circle badge',      color: '14532D', ink: '14532D', font: 'Calibri',   align: 'center', frame: false, shade: false },
  stripes: { label: 'Stripes',           color: '7C2D12', ink: '431407', font: 'Arial',     align: 'left',   frame: false, shade: false },
  grid:    { label: 'Ledger grid',       color: '1E3A8A', ink: '1E3A8A', font: 'Consolas',  align: 'left',   frame: true,  shade: false },
  wave:    { label: 'Soft waves',        color: '164E63', ink: '164E63', font: 'Calibri',   align: 'center', frame: false, shade: false },
  corners: { label: 'Corner marks',      color: '111111', ink: '111111', font: 'Georgia',   align: 'center', frame: false, shade: false },
  arch:    { label: 'Arch',              color: '4A2C2A', ink: '3B1F1D', font: 'Georgia',   align: 'center', frame: false, shade: false },
  dots:    { label: 'Dotted frame',      color: '1F2937', ink: '111827', font: 'Calibri',   align: 'center', frame: true,  shade: false },
  tab:     { label: 'Index tab',         color: '7F1D1D', ink: '450A0A', font: 'Arial',     align: 'left',   frame: false, shade: false },
  orbit:   { label: 'Orbit rings',       color: '0C4A6E', ink: '082F49', font: 'Arial',     align: 'left',   frame: false, shade: false },
  ruled:   { label: 'Ruled page',        color: '1E3A8A', ink: '172554', font: 'Calibri',   align: 'left',   frame: false, shade: false },
};
export const THEME_KEYS = Object.keys(SEPARATOR_THEMES);
export const themeOf = (key) => SEPARATOR_THEMES[key] || SEPARATOR_THEMES.minimal;

/** The titles to use: the firm's own list when it has one, else the standard annexes. */
export const annexTitles = (list) => {
  const own = (Array.isArray(list) ? list : []).map(t => String(t || '').trim()).filter(Boolean);
  return own.length ? own : DEFAULT_ANNEXES;
};
/** How the sheet words itself: "Annex", "Annexure", and the two that say what they belong to. */
export const LABEL_STYLES = {
  annex:      { label: 'Annex 1',                       word: 'Annex',    to: false },
  annexure:   { label: 'Annexure 1',                    word: 'Annexure', to: false },
  annexTo:    { label: 'Annex 1 to the EOI / RFP',      word: 'Annex',    to: true },
  annexureTo: { label: 'Annexure 1 to the EOI / RFP',   word: 'Annexure', to: true },
};
export const NUMBERINGS = { num: '1, 2, 3', alpha: 'A, B, C', roman: 'I, II, III' };
const ROMAN = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
/** The number of the i-th annex (1-based) as digits, letters or Roman numerals. */
export function numberText(n, numbering = 'num') {
  if (numbering === 'alpha') { let out = '', x = n; while (x > 0) { x -= 1; out = String.fromCharCode(65 + (x % 26)) + out; x = Math.floor(x / 26); } return out; }
  if (numbering === 'roman') { let out = '', x = n; for (const [v, r] of ROMAN) while (x >= v) { out += r; x -= v; } return out || String(n); }
  return String(n);
}
/**
 * The annexes with their numbers. A line that starts with "-" is a sub-annex of the line above it,
 * numbered 3.1, 3.2 under annex 3 (or A.1, I.1 in the other numberings).
 */
export function annexItems(list, numbering = 'num') {
  let n = 0, sub = 0;
  return annexTitles(list).map(raw => {
    const m = /^\s*[-–•]\s*(.+)$/.exec(raw);
    if (m && n > 0) { sub += 1; return { title: m[1].trim(), number: `${numberText(n, numbering)}.${sub}`, sub: true }; }
    n += 1; sub = 0;
    return { title: (m ? m[1] : raw).trim(), number: numberText(n, numbering), sub: false };
  });
}
/** The words for the sheet: its heading word, its number, and the "to …" line when the style has one. */
export function labelFor(number, opts = {}, assignment = '') {
  const st = LABEL_STYLES[opts.style] || LABEL_STYLES.annex;
  const a = String(assignment || '').trim();
  return { word: st.word, number, toLine: st.to && a ? `to ${a}` : '' };
}
/** "Annex 3" for a number, or the number as written when it is already a label. */
export const annexLabel = (n) => `Annex ${n}`;

const body = (m) => `<div class="sp-in">
    <div class="sp-no"><span class="sp-k">${esc(m.word || 'Annex')}</span><span class="sp-n">${esc(m.number)}</span></div>
    <h1 class="sp-t">${esc(m.title)}</h1>${m.toLine ? `<div class="sp-to">${esc(m.toLine)}</div>` : ''}
    ${m.firm || m.tender ? `<div class="sp-f">${esc(m.firm || '')}${m.tender ? `<span>${esc(m.tender)}</span>` : ''}</div>` : ''}</div>`;

/** One sheet: model is { number, title, firm, tender }. */
export function separatorHTML(themeKey, m) {
  const k = SEPARATOR_THEMES[themeKey] ? themeKey : 'minimal';
  return `<section class="sp sp-${k}">${k === 'wave' ? '<i class="w1"></i><i class="w2"></i>' : ''}${k === 'geo' ? '<i class="g1"></i><i class="g2"></i><i class="g3"></i>' : ''}${body(m)}</section>`;
}

/** All the sheets of a firm, in order. */
export const sheetsFor = (themeKey, titles, firm, tender = '', opts = {}, assignment = '') => {
  const w = shown(opts, firm, tender, assignment);
  return annexItems(titles, opts.numbering).map(it => separatorHTML(themeKey, { ...labelFor(it.number, opts, w.assignment), title: it.title, firm: w.firm, tender: w.tender }));
};
/** What a sheet prints once the firm name and the assignment name are switched on or off (both on by default). */
export function shown(opts = {}, firm = '', tender = '', assignment = '') {
  const showFirm = opts.showFirm !== false, showAssignment = opts.showAssignment !== false;
  return { firm: showFirm ? firm : '', tender: showAssignment ? tender : '', assignment: showAssignment ? assignment : '' };
}

export const SEPARATOR_CSS = `
.sp{position:relative;width:210mm;height:297mm;overflow:hidden;box-sizing:border-box;break-after:page;background:transparent;color:#111;font-family:Inter,Arial,sans-serif}
.sp:last-child{break-after:auto}
.sp *{box-sizing:border-box}
.sp-in{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;justify-content:center;padding:0 24mm}
.sp-k{display:block;font-size:15pt;letter-spacing:.35em;text-transform:uppercase}
.sp-n{display:block;font-size:110pt;line-height:1;font-weight:700}
.sp-t{margin:10mm 0 0;font-size:30pt;line-height:1.2;font-weight:600;letter-spacing:-.01em}
.sp-to{margin-top:4mm;font-size:14pt;font-style:italic}.sp-f{margin-top:22mm;font-size:12pt;letter-spacing:.08em;text-transform:uppercase}.sp-f span{display:block;margin-top:2mm;font-size:10pt;letter-spacing:0;text-transform:none}
/* classic frame */
.sp-frame{font-family:Georgia,serif;color:#1F3A5F}.sp-frame::before{content:"";position:absolute;inset:12mm;border:1.2mm solid #1F3A5F}.sp-frame::after{content:"";position:absolute;inset:17mm;border:.35mm solid #1F3A5F}
.sp-frame .sp-in{align-items:center;text-align:center}.sp-frame .sp-n{font-weight:400}.sp-frame .sp-t{font-weight:400;font-style:italic}.sp-frame .sp-no{border-bottom:.4mm solid #1F3A5F;padding-bottom:8mm}
/* bold bar: a heavy rule down the left with the number beside it */
.sp-block{color:#134E4A}.sp-block::before{content:"";position:absolute;left:24mm;top:0;bottom:0;width:3mm;background:#134E4A}.sp-block::after{content:"";position:absolute;left:31mm;top:0;bottom:0;width:.6mm;background:#134E4A}
.sp-block .sp-in{padding-left:48mm}.sp-block .sp-n{font-size:120pt}
/* geometric: nested outlined diamonds in the corner, one outlined square below */
.sp-geo{color:#431407}.sp-geo i{position:absolute;display:block;background:transparent}
.sp-geo .g1{right:-40mm;top:-40mm;width:110mm;height:110mm;border:1.4mm solid #7C2D12;transform:rotate(45deg)}
.sp-geo .g2{right:-22mm;top:-22mm;width:74mm;height:74mm;border:.8mm solid #7C2D12;transform:rotate(45deg)}
.sp-geo .g3{left:-30mm;bottom:-30mm;width:80mm;height:80mm;border:1.4mm solid #7C2D12;transform:rotate(45deg)}
.sp-geo .sp-n{color:#7C2D12}
/* minimal */
.sp-minimal .sp-in{padding:0 30mm}.sp-minimal .sp-k{font-size:11pt;letter-spacing:.5em}.sp-minimal .sp-n{font-size:90pt;font-weight:200}.sp-minimal .sp-t{font-weight:400;font-size:26pt;border-top:.4mm solid #111;padding-top:9mm;margin-top:12mm}
/* nepali border: a patterned band in one ink, no gold, no cream ground */
.sp-motif{font-family:Georgia,serif;color:#7F1D1D}.sp-motif::before{content:"";position:absolute;inset:10mm;border:9mm solid transparent;border-image:repeating-linear-gradient(45deg,#7F1D1D 0 2.5mm,transparent 2.5mm 4mm,#7F1D1D 4mm 5mm,transparent 5mm 9mm) 30}
.sp-motif::after{content:"";position:absolute;inset:26mm;border:.5mm solid #7F1D1D}.sp-motif .sp-in{align-items:center;text-align:center;padding:0 40mm}.sp-motif .sp-n{color:#7F1D1D;font-weight:400}.sp-motif .sp-t{font-weight:500}
/* corporate rules: a heavy rule and a hairline at the top, one at the foot */
.sp-band{color:#0B2545}.sp-band::before{content:"";position:absolute;left:24mm;right:24mm;top:22mm;height:4mm;background:#0B2545;box-shadow:0 7mm 0 -3.4mm #0B2545}.sp-band::after{content:"";position:absolute;left:24mm;right:24mm;bottom:26mm;height:0;border-top:.6mm solid #0B2545}
.sp-band .sp-in{padding-top:10mm}.sp-band .sp-f{position:absolute;left:24mm;right:24mm;bottom:10mm;margin:0;color:#0B2545}.sp-band .sp-n{color:#0B2545}
/* diagonal: one line cutting the sheet, the number above it and the title below */
.sp-diag{color:#2E1065}.sp-diag::before{content:"";position:absolute;left:-30mm;right:-30mm;top:118mm;height:0;border-top:1.4mm solid #3B0764;transform:rotate(-14deg);transform-origin:50% 50%}
.sp-diag .sp-in{justify-content:flex-start;padding-top:42mm}.sp-diag .sp-no{color:#2E1065}.sp-diag .sp-t{margin-top:104mm}.sp-diag .sp-f{margin-top:12mm}
/* circle badge: a double ring, not a disc */
.sp-badge{color:#14532D}.sp-badge .sp-in{align-items:center;text-align:center}.sp-badge .sp-no{width:92mm;height:92mm;border-radius:50%;background:transparent;border:1.4mm solid #14532D;color:#14532D;display:flex;flex-direction:column;align-items:center;justify-content:center;outline:.6mm solid #14532D;outline-offset:2.4mm}
.sp-badge .sp-n{font-size:84pt}.sp-badge .sp-k{font-size:12pt}
/* stripes: thin ruled lines down the left edge */
.sp-stripes{color:#431407}.sp-stripes::before{content:"";position:absolute;left:0;top:0;bottom:0;width:56mm;background:repeating-linear-gradient(90deg,#431407 0 1.6mm,transparent 1.6mm 5mm,#431407 5mm 5.6mm,transparent 5.6mm 9mm)}.sp-stripes .sp-in{padding-left:74mm}.sp-stripes .sp-n{color:#431407}
/* ledger grid: a faint ruled grid under white-backed boxes */
.sp-grid{font-family:Consolas,'Courier New',monospace;color:#1E3A8A;background:linear-gradient(rgba(30,58,138,.18) 1px,transparent 1px) 0 0/100% 10mm,linear-gradient(90deg,rgba(30,58,138,.18) 1px,transparent 1px) 0 0/10mm 100%}
.sp-grid .sp-in{padding:0 30mm}.sp-grid .sp-no{background:#fff;border:.6mm solid #1E3A8A;padding:8mm 12mm;align-self:flex-start}.sp-grid .sp-t{background:#fff;display:inline-block;align-self:flex-start;padding:3mm 5mm;border-left:2mm solid #1E3A8A}.sp-grid .sp-f{background:#fff;align-self:flex-start;padding:2mm 4mm}
/* soft waves: outlined arcs at the foot of the sheet */
.sp-wave{color:#164E63}.sp-wave i{position:absolute;left:-30mm;right:-30mm;border-radius:50%;display:block;background:transparent}.sp-wave .w1{bottom:-120mm;height:190mm;border:.8mm solid #164E63}.sp-wave .w2{bottom:-140mm;height:190mm;border:1.6mm solid #164E63}
.sp-wave .sp-in{align-items:center;text-align:center;padding-bottom:40mm}.sp-wave .sp-n{color:#164E63;font-weight:300}
/* corner marks: four L-shaped brackets in the corners */
.sp-corners{font-family:Georgia,serif;color:#111;background:
 linear-gradient(#111,#111) left 14mm top 14mm/32mm 1.2mm no-repeat,linear-gradient(#111,#111) left 14mm top 14mm/1.2mm 32mm no-repeat,
 linear-gradient(#111,#111) right 14mm top 14mm/32mm 1.2mm no-repeat,linear-gradient(#111,#111) right 14mm top 14mm/1.2mm 32mm no-repeat,
 linear-gradient(#111,#111) left 14mm bottom 14mm/32mm 1.2mm no-repeat,linear-gradient(#111,#111) left 14mm bottom 14mm/1.2mm 32mm no-repeat,
 linear-gradient(#111,#111) right 14mm bottom 14mm/32mm 1.2mm no-repeat,linear-gradient(#111,#111) right 14mm bottom 14mm/1.2mm 32mm no-repeat}
.sp-corners .sp-in{align-items:center;text-align:center}.sp-corners .sp-n{font-weight:400}.sp-corners .sp-t{font-weight:400}
/* arch: an outlined doorway shape */
.sp-arch{font-family:Georgia,serif;color:#3B1F1D}.sp-arch::before{content:"";position:absolute;left:30mm;right:30mm;top:24mm;bottom:24mm;border:1.2mm solid #3B1F1D;border-radius:75mm 75mm 0 0}
.sp-arch::after{content:"";position:absolute;left:36mm;right:36mm;top:30mm;bottom:30mm;border:.4mm solid #3B1F1D;border-radius:69mm 69mm 0 0}
.sp-arch .sp-in{align-items:center;text-align:center;padding:30mm 46mm 0}.sp-arch .sp-n{font-weight:400}.sp-arch .sp-t{font-size:24pt;font-weight:500}
/* dotted frame: a dotted border with a hairline inside it */
.sp-dots{color:#111827}.sp-dots::before{content:"";position:absolute;inset:12mm;border:1.6mm dotted #111827}.sp-dots::after{content:"";position:absolute;inset:19mm;border:.35mm solid #111827}
.sp-dots .sp-in{align-items:center;text-align:center}.sp-dots .sp-n{font-weight:300}
/* index tab: an outlined tab on the right edge, like a file divider */
.sp-tab{color:#450A0A}.sp-tab::before{content:"";position:absolute;right:0;top:78mm;width:26mm;height:62mm;border:1.2mm solid #450A0A;border-right:0;border-radius:7mm 0 0 7mm}
.sp-tab::after{content:"";position:absolute;left:24mm;right:34mm;top:150mm;border-top:.5mm solid #450A0A}
.sp-tab .sp-in{padding:0 40mm 0 24mm}.sp-tab .sp-n{font-size:120pt}.sp-tab .sp-t{margin-top:30mm}
/* orbit rings: concentric outlines running off the top corner */
.sp-orbit{color:#082F49}.sp-orbit::before{content:"";position:absolute;right:-70mm;top:-70mm;width:170mm;height:170mm;border-radius:50%;border:1.6mm solid #0C4A6E}
.sp-orbit::after{content:"";position:absolute;right:-55mm;top:-55mm;width:140mm;height:140mm;border-radius:50%;border:.7mm solid #0C4A6E}
.sp-orbit .sp-n{color:#0C4A6E}
/* ruled page: faint ruled lines and a double margin rule, like a ledger sheet */
.sp-ruled{color:#172554;background:repeating-linear-gradient(transparent 0 8.4mm,rgba(23,37,84,.2) 8.4mm 9mm)}.sp-ruled::before{content:"";position:absolute;left:34mm;top:0;bottom:0;width:.5mm;background:#172554;box-shadow:1.6mm 0 0 #172554}
.sp-ruled .sp-in{padding:0 24mm 0 46mm}.sp-ruled .sp-n{font-weight:300}.sp-ruled .sp-t,.sp-ruled .sp-no,.sp-ruled .sp-f{background:#fff;align-self:flex-start;padding:1mm 4mm}`;

/** A printable document: every sheet, one per page. */
export function separatorsPrintHTML(sheets, title = 'Annex separators') {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:A4;margin:0}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}${SEPARATOR_CSS}</style></head><body>${sheets.join('')}</body></html>`;
}
