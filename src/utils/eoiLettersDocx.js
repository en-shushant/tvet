import { blocksOf } from './letterRich.js';
import { FIRM_FORMATS, DEFAULT_FORMAT, letterDate, addressee, parseBody, signersOf, withSignerEdits, specimenOf, fontOf, sizeOfFirm } from './eoiLetters.js';

/** A data URL as bytes, type and natural size, so it can sit in a Word file at the right proportions. */
async function imageOf(dataUrl) {
  const m = /^data:image\/(png|jpe?g|gif|bmp);base64,(.+)$/i.exec(dataUrl || '');
  if (!m) return null;
  const bin = atob(m[2]);
  const data = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
  const size = await new Promise(res => {
    const img = new Image();
    img.onload = () => res({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
    img.onerror = () => res({ w: 1, h: 1 });
    img.src = dataUrl;
  });
  return { data, type: m[1].toLowerCase().replace('jpeg', 'jpg'), ...size };
}

/**
 * One letter as an editable Word document, in the lead firm's house style.
 *
 *   letter  { kind, subject, body }
 *   tender  the notice
 *   firms   bidding firms, lead first, with their images and signatory
 *   date    ISO date of the letter
 * Returns a Blob.
 */
export async function buildLetterDocx({ letter, tender, firms, date, dateBS = false, sign = true, stamp = true, showHead = true }) {
  const { Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, AlignmentType, WidthType, BorderStyle, LevelFormat, Header, LineRuleType, HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, TextWrappingType } = await import('docx');
  const lead = firms[0] || {};
  const fmt = FIRM_FORMATS[lead.letterFormat] || FIRM_FORMATS[DEFAULT_FORMAT];
  const font = fontOf(lead), size = Math.round(sizeOfFirm(lead) * 2);
  const run = (text, o = {}) => new TextRun({ text, font, size, ...o });
  const para = (children, o = {}) => new Paragraph({ spacing: { after: 140 }, ...o, children });

  // Signature and stamp come out the same height (76 px, about 20 mm); the width follows each picture.
  const imgRun = async (url, height) => {
    const im = await imageOf(url);
    if (!im) return null;
    const h = height, w = Math.round(height * im.w / im.h);
    return new ImageRun({ type: im.type, data: im.data, transformation: { width: w, height: h }, altText: { title: 'Image', description: 'Firm image', name: 'image' } });
  };

  // The firm's letterhead is a whole-page picture: it sits behind the text, on the page itself, and the
  // margins (set on the firm) keep the text between its top banner and its footer.
  const lh = fmt === FIRM_FORMATS.plain ? null : await imageOf(lead.letterhead);
  // Hidden letterhead: the picture is left out but the margins stay, so the text sits where it would have.
  const mm = (v, d) => Math.round((Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d) * 56.7);
  const margins = lh
    ? { top: mm(lead.letterTopMargin, 45), bottom: mm(lead.letterBottomPadding, 30), left: mm(lead.letterLrPadding, 20), right: mm(lead.letterLrPadding, 20), header: 0 }
    : { top: 1440, bottom: 1300, left: 1300, right: 1300, header: 0 };
  // From the second page on, the writing starts three lines lower than on the first. Word has one top margin for
  // the whole section, so the later pages get a taller header (the letterhead plus a blank block as high as the
  // margin and the three lines) and the first page gets its own, which is only the letterhead.
  const extra = Math.round(3 * (size / 2) * 1.2 * 20);
  const letterheadRuns = lh && showHead ? [new ImageRun({
    type: lh.type, data: lh.data, transformation: { width: 794, height: 1123 },
    altText: { title: 'Letterhead', description: 'Firm letterhead', name: 'letterhead' },
    floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
                verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
                behindDocument: true, wrap: { type: TextWrappingType.NONE } } })] : [];
  const headerFirst = new Header({ children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: letterheadRuns })] });
  const headerLater = new Header({ children: [
    new Paragraph({ spacing: { before: 0, after: 0 }, children: letterheadRuns }),
    new Paragraph({ spacing: { before: 0, after: 0, line: margins.top + extra, lineRule: LineRuleType.EXACT }, children: [] }),
  ] });

  const out = [];
  const when = letterDate(letter.date || date, fmt.dateStyle, dateBS);
  if (when) out.push(para([run(`Date: ${when}`, { bold: true })], { alignment: AlignmentType.RIGHT }));
  const to = addressee(tender, letter.to);
  out.push(para([run(fmt.toComma ? 'To,' : 'To', { italics: fmt.toItalic })], { spacing: { after: 0 } }));
  to.forEach(l => out.push(para([run(l, { italics: fmt.toItalic })], { spacing: { after: 0 } })));
  out.push(para([run('')]));
  out.push(para([run(`Subject: ${letter.subject}`, { bold: true, underline: {}, color: /^[0-9a-f]{6}$/i.test(letter.subjectColor || '') ? letter.subjectColor : fmt.subjectColor })],
    { alignment: ({ left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT })[letter.subjectAlign] || (fmt.subjectCenter ? AlignmentType.CENTER : AlignmentType.LEFT), spacing: { before: 120, after: 200 } }));
  out.push(para([run('Dear Sir/Madam,')]));

  const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED };
  for (const block of blocksOf(letter.body)) {
    const kids = block.runs.flatMap(r => String(r.t).split('\n').map((t, k) =>
      run(t, { bold: r.b, italics: r.i, underline: r.u ? {} : undefined, color: r.c || undefined, break: k ? 1 : undefined })));
    const o = { alignment: ALIGN[block.align] || AlignmentType.JUSTIFIED };
    out.push(block.li
      ? new Paragraph({ numbering: { reference: 'bul', level: 0 }, spacing: { after: 80 }, ...o, children: kids })
      : para(kids.length ? kids : [run('')], o));
  }

  const sp = specimenOf(letter.kind, firms);
  if (sp) {
    out.push(para([run('Specimen signature of the attorney', { bold: true, underline: {} })], { spacing: { before: 160, after: 60 } }));
    const im = sign ? await imgRun(lead.sign, 76) : null;
    out.push(para(im ? [im] : [run(' ')], { spacing: { after: 0 } }));
    out.push(para([run('------------------------')], { spacing: { after: 0 } }));
    out.push(para([run(sp.name || '')], { spacing: { after: 0 } }));
    out.push(para([run(sp.designation || '', { bold: true })], { spacing: { after: 120 } }));
  }
  // Signature columns: each firm signs for itself, with its own signature and seal.
  const signers = withSignerEdits(signersOf(letter.kind, firms), letter.signers);
  const cols = Math.max(1, signers.length);
  const total = 11906 - margins.left - margins.right, w = Math.floor(total / cols);
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const borders = { top: none, bottom: none, left: none, right: none };
  const cells = [];
  for (const s of signers) {
    const al = ({ left: AlignmentType.LEFT, right: AlignmentType.RIGHT })[s.align] || AlignmentType.CENTER;
    const kids = [para([run(s.label || 'For and on behalf of', { bold: true, underline: {} })], { alignment: al, spacing: { after: 40 } })];
    if (!(s.label && !s.firm)) kids.push(para([run(s.firm, { bold: true })], { alignment: al, spacing: { after: 120 } }));
    const sg = sign ? await imgRun(s.sign, 76) : null;
    kids.push(para(sg ? [sg] : [run(' ')], { alignment: al, spacing: { after: 0 } }));
    kids.push(para([run('------------------------')], { alignment: al, spacing: { after: 0 } }));
    kids.push(para([run(s.name || '')], { alignment: al, spacing: { after: 0 } }));
    kids.push(para([run(s.designation || '', { bold: true })], { alignment: al, spacing: { after: 80 } }));
    const st = stamp ? await imgRun(s.stamp, 76) : null;
    if (st) kids.push(para([st], { alignment: al }));
    cells.push(new TableCell({ borders, width: { size: w, type: WidthType.DXA }, margins: { top: 80, bottom: 80, left: 80, right: 80 }, children: kids }));
  }
  out.push(para([run('')]));
  out.push(new Table({ width: { size: w * cols, type: WidthType.DXA }, columnWidths: Array(cols).fill(w), rows: [new TableRow({ children: cells })] }));

  const doc = new Document({
    numbering: { config: [{ reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] },
    sections: [{ properties: { titlePage: true, page: { size: { width: 11906, height: 16838 }, margin: margins } }, headers: { first: headerFirst, default: headerLater }, children: out }],
  });
  return Packer.toBlob(doc);
}
