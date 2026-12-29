/**
 * One-click PDF: build a printable page (the same HTML the print view uses), draw it, and save the PDF.
 *
 * The page is laid out in a hidden frame at A4 width, then drawn one sheet at a time with html2canvas and
 * placed on A4 pages with jsPDF. A sheet never ends in the middle of a table row, list item or paragraph:
 * each cut is taken at the nearest block edge above the page limit, and `page-break-before: always` starts a
 * new sheet. The text is part of a picture, so it is not selectable; use the print button for that.
 * Scripts stay forbidden inside the frame, like the print view.
 */
import { withNoScriptPolicy } from './safeWindow.js';

const PX_PER_MM = 96 / 25.4;
const PAGE_W = Math.round(210 * PX_PER_MM);        // 794 px
const PAGE_H = Math.round(297 * PX_PER_MM);        // 1123 px
const MARGIN_MM = 18;
const MARGIN = Math.round(MARGIN_MM * PX_PER_MM);  // 68 px

/** Where each sheet ends, in pixels from the top of the laid-out page. Exported for tests. */
export function sheetEnds(total, usable, blocks, forced) {
  const ends = [];
  let y = 0;
  while (y < total - 1) {
    const limit = y + usable;
    const force = forced.filter(f => f > y + 1 && f <= limit).sort((a, b) => a - b)[0];
    let end;
    if (force != null) end = force;
    else if (total <= limit) end = total;
    else {
      const fit = blocks.filter(b => b > y + usable * 0.4 && b <= limit);
      end = fit.length ? Math.max(...fit) : limit;
    }
    ends.push(end);
    y = end;
  }
  return ends;
}

export async function downloadHtmlAsPdf(html, filename = 'document.pdf') {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${PAGE_W}px;height:${PAGE_H}px;border:0;visibility:hidden`;
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument;
    doc.open(); doc.write(withNoScriptPolicy(html)); doc.close();
    // Margins are applied here, not by @page: the picture of each sheet carries the sides, the PDF page the top and bottom.
    const style = doc.createElement('style');
    style.textContent = `html,body{margin:0!important;background:#fff!important}body{width:${PAGE_W}px!important;padding:0 ${MARGIN}px!important;box-sizing:border-box!important}`;
    doc.head.appendChild(style);
    await new Promise(r => setTimeout(r, 50));
    await Promise.race([doc.fonts?.ready, new Promise(r => setTimeout(r, 3000))]);
    await Promise.all([...doc.images].map(i => i.complete ? null : new Promise(r => { i.onload = i.onerror = r; })));

    const body = doc.body;
    const total = Math.ceil(body.scrollHeight);
    const usable = PAGE_H - 2 * MARGIN;
    const top = (el) => el.getBoundingClientRect().top;
    const blocks = [...doc.querySelectorAll('tr,p,li,h1,h2,h3,h4,.spec,.section,.caption,.cap-head,.office-block,.tool-block')]
      .filter(el => el.tagName === 'TR' || !el.closest('td,th'))
      .map(el => Math.floor(el.getBoundingClientRect().bottom));
    const forced = [...doc.querySelectorAll('*')]
      .filter(el => { const cs = doc.defaultView.getComputedStyle(el); return cs.breakBefore === 'page' || cs.pageBreakBefore === 'always'; })
      .map(el => Math.floor(top(el)));
    const ends = sheetEnds(total, usable, blocks, forced);

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    let y = 0;
    for (let i = 0; i < ends.length; i++) {
      const h = ends[i] - y;
      if (h > 1) {
        const canvas = await html2canvas(body, {
          scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false,
          x: 0, y, width: PAGE_W, height: h, windowWidth: PAGE_W, windowHeight: total,
        });
        if (i > 0) pdf.addPage();
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, MARGIN_MM, 210, h / PX_PER_MM);
      }
      y = ends[i];
    }
    pdf.save(filename);
  } finally {
    frame.remove();
  }
}
