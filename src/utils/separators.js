import { esc } from '../reports/helpers.js';

/**
 * Annex separator sheets: the divider page that goes in front of each annex of a submission.
 * Every firm picks one of the designs below; each annex gets a sheet in it. Drawn with CSS alone,
 * so the same HTML previews on screen and prints (or saves as PDF) at A4.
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
  block:   { label: 'Bold block',        color: '0F766E', ink: '0F766E', font: 'Arial',     align: 'left',   frame: false, shade: true },
  geo:     { label: 'Geometric',         color: 'EA580C', ink: '9A3412', font: 'Arial',     align: 'left',   frame: false, shade: false },
  minimal: { label: 'Minimal rule',      color: '111111', ink: '111111', font: 'Calibri',   align: 'left',   frame: false, shade: false },
  motif:   { label: 'Nepali border',     color: '9B1C1C', ink: '7F1D1D', font: 'Georgia',   align: 'center', frame: true,  shade: false },
  band:    { label: 'Corporate band',    color: '0B2545', ink: '0B2545', font: 'Arial',     align: 'left',   frame: false, shade: true },
  diag:    { label: 'Diagonal split',    color: '6D28D9', ink: '4C1D95', font: 'Arial',     align: 'left',   frame: false, shade: true },
  badge:   { label: 'Circle badge',      color: '15803D', ink: '14532D', font: 'Calibri',   align: 'center', frame: false, shade: false },
  stripes: { label: 'Stripes',           color: '7C2D12', ink: '7C2D12', font: 'Arial',     align: 'left',   frame: false, shade: true },
  grid:    { label: 'Ledger grid',       color: '1D4ED8', ink: '1E3A8A', font: 'Consolas',  align: 'left',   frame: true,  shade: false },
  wave:    { label: 'Soft waves',        color: '0E7490', ink: '164E63', font: 'Calibri',   align: 'center', frame: false, shade: false },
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
.sp{position:relative;width:210mm;height:297mm;overflow:hidden;box-sizing:border-box;break-after:page;background:#fff;color:#111;font-family:Inter,Arial,sans-serif}
.sp:last-child{break-after:auto}
.sp *{box-sizing:border-box}
.sp-in{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;justify-content:center;padding:0 24mm}
.sp-k{display:block;font-size:15pt;letter-spacing:.35em;text-transform:uppercase}
.sp-n{display:block;font-size:110pt;line-height:1;font-weight:700}
.sp-t{margin:10mm 0 0;font-size:30pt;line-height:1.2;font-weight:600;letter-spacing:-.01em}
.sp-to{margin-top:4mm;font-size:14pt;font-style:italic;opacity:.75}.sp-f{margin-top:22mm;font-size:12pt;letter-spacing:.08em;text-transform:uppercase;opacity:.7}.sp-f span{display:block;margin-top:2mm;font-size:10pt;letter-spacing:0;text-transform:none}
/* classic frame */
.sp-frame{font-family:Georgia,serif;color:#1F3A5F}.sp-frame::before{content:"";position:absolute;inset:12mm;border:1.2mm solid #1F3A5F}.sp-frame::after{content:"";position:absolute;inset:17mm;border:.35mm solid #1F3A5F}
.sp-frame .sp-in{align-items:center;text-align:center}.sp-frame .sp-n{font-weight:400}.sp-frame .sp-t{font-weight:400;font-style:italic}.sp-frame .sp-no{border-bottom:.4mm solid #1F3A5F;padding-bottom:8mm}
/* bold block */
.sp-block{color:#134E4A}.sp-block::before{content:"";position:absolute;left:0;top:0;bottom:0;width:78mm;background:#0F766E}.sp-block .sp-in{padding-left:96mm}
.sp-block .sp-no{position:absolute;left:0;top:0;bottom:0;width:78mm;display:flex;flex-direction:column;justify-content:center;align-items:center;color:#fff}.sp-block .sp-n{font-size:130pt}
/* geometric */
.sp-geo{color:#431407}.sp-geo i{position:absolute;display:block}.sp-geo .g1{right:0;top:0;width:110mm;height:110mm;background:#EA580C;clip-path:polygon(100% 0,0 0,100% 100%)}
.sp-geo .g2{left:0;bottom:0;width:90mm;height:90mm;background:#FDBA74;clip-path:polygon(0 0,0 100%,100% 100%)}.sp-geo .g3{left:0;bottom:0;width:48mm;height:48mm;background:#9A3412;clip-path:polygon(0 30%,0 100%,70% 100%)}
.sp-geo .sp-n{color:#EA580C}
/* minimal */
.sp-minimal .sp-in{padding:0 30mm}.sp-minimal .sp-k{font-size:11pt;letter-spacing:.5em}.sp-minimal .sp-n{font-size:90pt;font-weight:200}.sp-minimal .sp-t{font-weight:400;font-size:26pt;border-top:.4mm solid #111;padding-top:9mm;margin-top:12mm}
/* nepali border */
.sp-motif{font-family:Georgia,serif;color:#7F1D1D;background:#FFFBEB}.sp-motif::before{content:"";position:absolute;inset:10mm;border:9mm solid transparent;border-image:repeating-linear-gradient(45deg,#9B1C1C 0 3mm,#F59E0B 3mm 4.5mm,#9B1C1C 4.5mm 7.5mm,#FFFBEB 7.5mm 9mm) 30}
.sp-motif::after{content:"";position:absolute;inset:26mm;border:.5mm solid #9B1C1C}.sp-motif .sp-in{align-items:center;text-align:center;padding:0 40mm}.sp-motif .sp-n{color:#9B1C1C;font-weight:400}.sp-motif .sp-t{font-weight:500}
/* corporate band */
.sp-band{color:#0B2545}.sp-band::before{content:"";position:absolute;left:0;right:0;top:0;height:60mm;background:#0B2545}.sp-band::after{content:"";position:absolute;left:0;right:0;bottom:0;height:22mm;background:#13315C;border-top:2mm solid #8DA9C4}
.sp-band .sp-in{padding-top:30mm}.sp-band .sp-k{color:#0B2545;opacity:.6}.sp-band .sp-f{position:absolute;left:24mm;right:24mm;bottom:7mm;margin:0;color:#fff;opacity:1}.sp-band .sp-n{color:#0B2545}
/* diagonal */
.sp-diag{color:#2E1065}.sp-diag::before{content:"";position:absolute;inset:0;background:#6D28D9;clip-path:polygon(0 0,100% 0,100% 38%,0 62%)}
.sp-diag .sp-in{justify-content:flex-start;padding-top:42mm}.sp-diag .sp-no{color:#fff}.sp-diag .sp-t{margin-top:104mm}.sp-diag .sp-f{margin-top:12mm}
/* circle badge */
.sp-badge{color:#14532D}.sp-badge .sp-in{align-items:center;text-align:center}.sp-badge .sp-no{width:92mm;height:92mm;border-radius:50%;background:#15803D;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;box-shadow:0 0 0 4mm #fff,0 0 0 5mm #15803D}
.sp-badge .sp-n{font-size:84pt}.sp-badge .sp-k{font-size:12pt}
/* stripes */
.sp-stripes{color:#431407;background:#FFF7ED}.sp-stripes::before{content:"";position:absolute;left:0;top:0;bottom:0;width:56mm;background:repeating-linear-gradient(90deg,#7C2D12 0 8mm,#FFF7ED 8mm 11mm,#C2410C 11mm 15mm,#FFF7ED 15mm 18mm)}.sp-stripes .sp-in{padding-left:74mm}.sp-stripes .sp-n{color:#7C2D12}
/* ledger grid */
.sp-grid{font-family:Consolas,'Courier New',monospace;color:#1E3A8A;background:linear-gradient(#DBEAFE 1px,transparent 1px) 0 0/100% 10mm,linear-gradient(90deg,#DBEAFE 1px,transparent 1px) 0 0/10mm 100%,#fff}
.sp-grid .sp-in{padding:0 30mm}.sp-grid .sp-no{background:#fff;border:.6mm solid #1D4ED8;padding:8mm 12mm;align-self:flex-start}.sp-grid .sp-t{background:#fff;display:inline-block;align-self:flex-start;padding:3mm 5mm;border-left:2mm solid #1D4ED8}.sp-grid .sp-f{background:#fff;align-self:flex-start;padding:2mm 4mm}
/* soft waves */
.sp-wave{color:#164E63;background:linear-gradient(180deg,#ECFEFF,#fff 45%)}.sp-wave i{position:absolute;left:-30mm;right:-30mm;border-radius:50%;display:block}.sp-wave .w1{bottom:-120mm;height:190mm;background:#A5F3FC;opacity:.55}.sp-wave .w2{bottom:-140mm;height:190mm;background:#0E7490;opacity:.85}
.sp-wave .sp-in{align-items:center;text-align:center;padding-bottom:40mm}.sp-wave .sp-n{color:#0E7490;font-weight:300}`;

/** A printable document: every sheet, one per page. */
export function separatorsPrintHTML(sheets, title = 'Annex separators') {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:A4;margin:0}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}${SEPARATOR_CSS}</style></head><body>${sheets.join('')}</body></html>`;
}
