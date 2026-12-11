import { esc } from '../reports/helpers.js';
import { blocksOf, toHtml } from './letterRich.js';
import { FIRM_FORMATS, DEFAULT_FORMAT, letterDate, addressee, parseBody, signersOf, withSignerEdits, specimenOf, fontOf, sizeOfFirm } from './eoiLetters.js';

const mmOf = (v, d) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

/**
 * One letter as a printable page (or pages), laid out like the Word file: the firm's letterhead on every
 * page behind the text, the firm's margins, the same wording and one signature column per firm.
 * Printing it from the browser gives the PDF.
 */
export function letterPrintHTML({ letter, tender, firms, date, dateBS = false, sign = true, stamp = true, showHead = true }) {
  const lead = firms[0] || {};
  const fmt = FIRM_FORMATS[lead.letterFormat] || FIRM_FORMATS[DEFAULT_FORMAT];
  const head = fmt !== FIRM_FORMATS.plain && lead.letterhead;
  const top = head ? mmOf(lead.letterTopMargin, 45) : 25, bottom = head ? mmOf(lead.letterBottomPadding, 30) : 22, lr = head ? mmOf(lead.letterLrPadding, 20) : 22;
  // From the second sheet on, the writing starts three lines lower than on the first.
  const extra = +(3 * 1.4 * sizeOfFirm(lead) * 25.4 / 72).toFixed(1);
  const when = letterDate(letter.date || date, fmt.dateStyle, dateBS);
  const to = addressee(tender, letter.to);
  const body = toHtml(blocksOf(letter.body));
  const signers = withSignerEdits(signersOf(letter.kind, firms), letter.signers);
  const cols = signers.map((s, i) => `<td data-sig="${i}" style="text-align:${['left', 'center', 'right'].includes(s.align) ? s.align : 'center'}">
      <p class="u"><b>${esc(s.label || 'For and on behalf of')}</b></p>${s.label && !s.firm ? '' : `<p><b data-f="sfirm" data-i="${i}">${esc(s.firm)}</b></p>`}
      <div class="marks">${sign && s.sign ? `<img class="sg" src="${esc(s.sign)}" alt="Signature">` : ''}${stamp && s.stamp ? `<img class="st" src="${esc(s.stamp)}" alt="Stamp">` : ''}</div>
      <p>------------------------</p><p data-f="sname" data-i="${i}">${esc(s.name || '')}</p><p><b data-f="sdesig" data-i="${i}">${esc(s.designation || '')}</b></p></td>`).join('');
  const sp = specimenOf(letter.kind, firms);
  const specimen = sp ? `<div class="sp"><p class="u"><b>Specimen signature of the attorney</b></p>
      <div class="marks">${sign && sp.sign ? `<img class="sg" src="${esc(sp.sign)}" alt="Specimen signature">` : '<div style="height:12mm"></div>'}</div>
      <p>------------------------</p><p>${esc(sp.name)}</p><p><b>${esc(sp.designation)}</b></p></div>` : '';
  // The letterhead is the page's background, repeated down the page-high tile, so a letter that runs on to a
  // second page has it there too. fitSections() shrinks a letter to one page, or counts its pages if it cannot.
  return `<section class="lt" data-fit data-top="${top}" data-bottom="${bottom}" data-extra="${extra}" style="font-family:'${fontOf(lead)}',${/^(Times|Cambria|Georgia|Book|Palatino|Garamond)/.test(fontOf(lead)) ? 'serif' : 'sans-serif'};font-size:${sizeOfFirm(lead)}pt${head && showHead ? `;background:url('${esc(lead.letterhead)}') 0 0/210mm 297mm repeat-y` : ''}">
    <table class="frame"><thead><tr><td style="height:${+(top + extra).toFixed(1)}mm"></td></tr></thead><tfoot><tr><td style="height:${bottom}mm"></td></tr></tfoot>
    <tbody><tr><td style="padding:0 ${lr}mm"><div class="fb" style="margin-top:-${extra}mm"><div class="fi">
      ${when ? `<p class="r"><b>Date: ${esc(when)}</b></p>` : ''}
      <p class="t">${fmt.toComma ? 'To,' : 'To'}</p><div data-f="to">${to.map(l => `<p class="t">${esc(l)}</p>`).join('')}</div>
      <p class="sub" style="color:#${/^[0-9a-f]{6}$/i.test(letter.subjectColor || '') ? letter.subjectColor : fmt.subjectColor};text-align:${['left', 'center', 'right'].includes(letter.subjectAlign) ? letter.subjectAlign : (fmt.subjectCenter ? 'center' : 'left')}" data-sub>Subject: <span data-f="subject">${esc(letter.subject)}</span></p>
      <p>Dear Sir/Madam,</p><div data-f="body">${body}</div>${specimen}
      <table class="sig"><tr>${cols}</tr></table>
    </div></div></td></tr></tbody></table></section>`;
}

const CSS = `@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.lt{position:relative;width:210mm;break-after:page}.lt:last-child{break-after:auto}
.frame{width:210mm;border-collapse:collapse}.frame td{padding:0}
p{margin:0 0 7pt;line-height:1.4}.j{text-align:justify}.r{text-align:right}.t{margin:0;font-style:inherit}
.sub{text-align:center;font-weight:bold;text-decoration:underline;margin:14pt 0 12pt}.h{font-weight:bold;margin:9pt 0 4pt}
ul{margin:0 0 7pt;padding-left:22pt}li{margin-bottom:4pt;text-align:justify;line-height:1.4}
.lt p,.lt li{margin:0 0 7pt}.lt ul{margin:0 0 7pt;padding-left:7mm}.sig{width:100%;margin-top:18pt;break-inside:avoid}.sig td{vertical-align:top;padding:4pt}.sig p{margin:0 0 3pt}
.marks{min-height:26mm}.sg{height:20mm;width:auto;max-width:40mm}.st{height:20mm;width:auto;max-width:40mm;margin-left:-6mm}.u{text-decoration:underline}`;

/** A whole printable document of one or more letters. */
export function printDocument(sections, title = 'Letters') {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${sections.join('')}</body></html>`;
}

const PX = 96 / 25.4;
const SMALLEST = 0.8;     // the writing is never shrunk below this; a longer letter takes a second page

/**
 * Make each letter in a printed document fit its letterhead. A letter that is too tall for the page is
 * scaled down, to at most 80%; one that is still too long keeps its size and runs on to further pages, each
 * with the letterhead behind it (the top and bottom margins repeat on every page). Works on a loaded
 * document, so the opener calls it on the preview and on the print window before printing.
 * Returns the number of pages the document needs.
 */
export function fitSections(doc) {
  let pages = 0;
  for (const sec of doc.querySelectorAll('.lt[data-fit]')) {
    const top = Number(sec.dataset.top) || 0, bottom = Number(sec.dataset.bottom) || 0;
    const extra = (Number(sec.dataset.extra) || 0) * PX;
    const avail = (297 - top - bottom) * PX;
    const inner = sec.querySelector('.fi'), box = sec.querySelector('.fb');
    if (!inner || !box) { pages += 1; continue; }
    const at = (k) => {
      inner.style.transformOrigin = 'top left';
      inner.style.transform = k < 1 ? `scale(${k})` : '';
      inner.style.width = k < 1 ? `${100 / k}%` : '';
      const h = inner.offsetHeight * k;
      box.style.height = k < 1 ? `${h}px` : '';
      return h;
    };
    sec.style.minHeight = '';
    if (at(1) <= avail) { pages += 1; continue; }
    if (at(SMALLEST) > avail) {
      at(1);
      const n = 1 + Math.max(1, Math.ceil((inner.offsetHeight - avail) / (avail - extra)));
      sec.style.minHeight = `${n * 297}mm`;       // whole pages, so the last one has its letterhead too
      pages += n;
      continue;
    }
    let lo = SMALLEST, hi = 1;
    for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (at(mid) <= avail) lo = mid; else hi = mid; }
    at(lo);
    pages += 1;
  }
  return pages;
}

/**
 * The on-screen preview is one long page, but the paper is not: a letter that runs on has the letterhead's
 * foot and the next sheet's head part-way down it. This pushes any block that would straddle a sheet's
 * bottom margin to the top of the next sheet, so the preview shows what the print will. Print itself
 * breaks pages natively, so this is for the preview only. Returns the number of pages the document needs.
 */
export function paginatePreview(doc) {
  let pages = 0;
  const page = 297 * PX;
  for (const sec of doc.querySelectorAll('.lt[data-fit]')) {
    const inner = sec.querySelector('.fi');
    if (!inner || !sec.style.minHeight) { pages += 1; continue; }        // fitted to one sheet: nothing to move
    const top = (Number(sec.dataset.top) || 0) * PX, bottom = (Number(sec.dataset.bottom) || 0) * PX, extra = (Number(sec.dataset.extra) || 0) * PX;
    const items = [];
    for (const el of inner.children) {
      if (el.matches('[data-f=body]')) { for (const c of el.children) { if (c.tagName === 'UL') items.push(...c.children); else items.push(c); } }
      else items.push(el);
    }
    for (const el of items) el.style.removeProperty('margin-top');
    for (const el of items) {
      const s = sec.getBoundingClientRect().top, r = el.getBoundingClientRect();
      const y = r.top - s, h = r.height;
      if (h >= page - top - extra - bottom) continue;                              // taller than a sheet: leave it
      const k = Math.floor(y / page);
      if (y + h > (k + 1) * page - bottom) {
        const target = (k + 1) * page + top + extra;
        el.style.marginTop = `${(parseFloat(doc.defaultView.getComputedStyle(el).marginTop) || 0) + target - y}px`;
        // margins between blocks collapse, so the push can land short by the gap above: close what is left
        const miss = target - (el.getBoundingClientRect().top - sec.getBoundingClientRect().top);
        if (Math.abs(miss) > 0.5) el.style.marginTop = `${parseFloat(el.style.marginTop) + miss}px`;
      }
    }
    const n = Math.max(1, Math.ceil(sec.getBoundingClientRect().height / page - 0.02));
    sec.style.minHeight = `${n * 297}mm`;
    pages += n;
  }
  return pages;
}
