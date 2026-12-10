import { esc } from '../reports/helpers.js';
import { FIRM_FORMATS, DEFAULT_FORMAT, letterDate, addressee, parseBody, signersOf, specimenOf, fontOf, sizeOfFirm } from './eoiLetters.js';

const mmOf = (v, d) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

/**
 * One letter as a printable page (or pages), laid out like the Word file: the firm's letterhead on every
 * page behind the text, the firm's margins, the same wording and one signature column per firm.
 * Printing it from the browser gives the PDF.
 */
export function letterPrintHTML({ letter, tender, firms, date, sign = true, stamp = true }) {
  const lead = firms[0] || {};
  const fmt = FIRM_FORMATS[lead.letterFormat] || FIRM_FORMATS[DEFAULT_FORMAT];
  const head = fmt !== FIRM_FORMATS.plain && lead.letterhead;
  const top = head ? mmOf(lead.letterTopMargin, 45) : 25, bottom = head ? mmOf(lead.letterBottomPadding, 30) : 22, lr = head ? mmOf(lead.letterLrPadding, 20) : 22;
  const when = letterDate(date, fmt.dateStyle);
  const to = addressee(tender);
  const body = parseBody(letter.body).map(b =>
    (b.heading ? `<p class="h" style="color:#${fmt.subjectColor}">${esc(b.heading)}</p>` : '')
    + (b.head ? `<p class="j">${esc(b.head)}</p>` : '')
    + (b.bullets.length ? `<ul>${b.bullets.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '')).join('');
  const signers = signersOf(letter.kind, firms);
  const cols = signers.map(s => `<td>
      <p class="u"><b>For and on behalf of</b></p><p><b>${esc(s.firm)}</b></p>
      <div class="marks">${sign && s.sign ? `<img class="sg" src="${esc(s.sign)}" alt="Signature">` : ''}${stamp && s.stamp ? `<img class="st" src="${esc(s.stamp)}" alt="Stamp">` : ''}</div>
      <p>------------------------</p><p>${esc(s.name || '')}</p><p><b>${esc(s.designation || '')}</b></p></td>`).join('');
  const sp = specimenOf(letter.kind, firms);
  const specimen = sp ? `<div class="sp"><p class="u"><b>Specimen signature of the attorney</b></p>
      <div class="marks">${sign && sp.sign ? `<img class="sg" src="${esc(sp.sign)}" alt="Specimen signature">` : '<div style="height:12mm"></div>'}</div>
      <p>------------------------</p><p>${esc(sp.name)}</p><p><b>${esc(sp.designation)}</b></p></div>` : '';
  return `<section class="lt" style="font-family:'${fontOf(lead)}',${/^(Times|Cambria|Georgia|Book|Palatino|Garamond)/.test(fontOf(lead)) ? 'serif' : 'sans-serif'};font-size:${sizeOfFirm(lead)}pt">
    ${head ? `<img class="lh" src="${esc(lead.letterhead)}" alt="">` : ''}
    <table class="frame"><thead><tr><td style="height:${top}mm"></td></tr></thead><tfoot><tr><td style="height:${bottom}mm"></td></tr></tfoot>
    <tbody><tr><td style="padding:0 ${lr}mm">
      ${when ? `<p class="r"><b>Date: ${esc(when)}</b></p>` : ''}
      <p class="t">${fmt.toComma ? 'To,' : 'To'}</p>${to.map(l => `<p class="t">${esc(l)}</p>`).join('')}
      <p class="sub" style="color:#${fmt.subjectColor}">Subject: ${esc(letter.subject)}</p>
      <p>Dear Sir/Madam,</p>${body}${specimen}
      <table class="sig"><tr>${cols}</tr></table>
    </td></tr></tbody></table></section>`;
}

const CSS = `@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.lt{position:relative;width:210mm;break-after:page}.lt:last-child{break-after:auto}
.lh{position:absolute;left:0;top:0;width:210mm;height:297mm;z-index:-1}
.frame{width:210mm;border-collapse:collapse}.frame td{padding:0}
p{margin:0 0 7pt;line-height:1.4}.j{text-align:justify}.r{text-align:right}.t{margin:0;font-style:inherit}
.sub{text-align:center;font-weight:bold;text-decoration:underline;margin:14pt 0 12pt}.h{font-weight:bold;margin:9pt 0 4pt}
ul{margin:0 0 7pt;padding-left:22pt}li{margin-bottom:4pt;text-align:justify;line-height:1.4}
.sig{width:100%;margin-top:18pt;break-inside:avoid}.sig td{text-align:center;vertical-align:top;padding:4pt}.sig p{margin:0 0 3pt}
.marks{min-height:26mm}.sg{height:20mm;width:auto;max-width:40mm}.st{height:20mm;width:auto;max-width:40mm;margin-left:-6mm}.u{text-decoration:underline}`;

/** A whole printable document of one or more letters. */
export function printDocument(sections, title = 'Letters') {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${sections.join('')}</body></html>`;
}
