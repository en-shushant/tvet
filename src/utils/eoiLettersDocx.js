import { FIRM_FORMATS, DEFAULT_FORMAT, letterDate, addressee, parseBody, signersOf } from './eoiLetters.js';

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
export async function buildLetterDocx({ letter, tender, firms, date }) {
  const { Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, AlignmentType, WidthType, BorderStyle, LevelFormat, Header } = await import('docx');
  const lead = firms[0] || {};
  const fmt = FIRM_FORMATS[lead.letterFormat] || FIRM_FORMATS[DEFAULT_FORMAT];
  const font = fmt.font, size = fmt.size * 2;
  const run = (text, o = {}) => new TextRun({ text, font, size, ...o });
  const para = (children, o = {}) => new Paragraph({ spacing: { after: 140 }, ...o, children });

  const imgRun = async (url, width) => {
    const im = await imageOf(url);
    if (!im) return null;
    const w = width, h = Math.round(width * im.h / im.w);
    return new ImageRun({ type: im.type, data: im.data, transformation: { width: w, height: h }, altText: { title: 'Image', description: 'Firm image', name: 'image' } });
  };

  const header = fmt === FIRM_FORMATS.plain || !lead.letterhead ? undefined
    : new Header({ children: [new Paragraph({ children: [await imgRun(lead.letterhead, 600)].filter(Boolean) })] });

  const out = [];
  const when = letterDate(date, fmt.dateStyle);
  if (when) out.push(para([run(`Date: ${when}`, { bold: true })], { alignment: AlignmentType.RIGHT }));
  const to = addressee(tender);
  out.push(para([run(fmt.toComma ? 'To,' : 'To', { italics: fmt.toItalic })], { spacing: { after: 0 } }));
  to.forEach(l => out.push(para([run(l, { italics: fmt.toItalic })], { spacing: { after: 0 } })));
  out.push(para([run('')]));
  out.push(para([run(`Subject: ${letter.subject}`, { bold: true, underline: {}, color: fmt.subjectColor })],
    { alignment: fmt.subjectCenter ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { before: 120, after: 200 } }));
  out.push(para([run('Dear Sir/Madam,')]));

  for (const block of parseBody(letter.body)) {
    if (block.heading) out.push(para([run(block.heading, { bold: true, color: fmt.subjectColor })], { spacing: { before: 120, after: 60 } }));
    if (block.head) out.push(para([run(block.head)], { alignment: AlignmentType.JUSTIFIED }));
    for (const b of block.bullets) out.push(new Paragraph({ numbering: { reference: 'bul', level: 0 }, spacing: { after: 80 }, alignment: AlignmentType.JUSTIFIED, children: [run(b)] }));
  }

  // Signature columns: each firm signs for itself, with its own signature and seal.
  const signers = signersOf(letter.kind, firms);
  const cols = Math.max(1, signers.length);
  const total = 9300, w = Math.floor(total / cols);
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const borders = { top: none, bottom: none, left: none, right: none };
  const cells = [];
  for (const s of signers) {
    const kids = [
      para([run('For and on behalf of', { bold: true, underline: {} })], { alignment: AlignmentType.CENTER, spacing: { after: 40 } }),
      para([run(s.firm, { bold: true })], { alignment: AlignmentType.CENTER, spacing: { after: 120 } }),
    ];
    const sg = await imgRun(s.sign, 100);
    kids.push(para(sg ? [sg] : [run(' ')], { alignment: AlignmentType.CENTER, spacing: { after: 0 } }));
    kids.push(para([run('------------------------')], { alignment: AlignmentType.CENTER, spacing: { after: 0 } }));
    kids.push(para([run(s.name || '')], { alignment: AlignmentType.CENTER, spacing: { after: 0 } }));
    kids.push(para([run(s.designation || '', { bold: true })], { alignment: AlignmentType.CENTER, spacing: { after: 80 } }));
    const st = await imgRun(s.stamp, 80);
    if (st) kids.push(para([st], { alignment: AlignmentType.CENTER }));
    cells.push(new TableCell({ borders, width: { size: w, type: WidthType.DXA }, margins: { top: 80, bottom: 80, left: 80, right: 80 }, children: kids }));
  }
  out.push(para([run('')]));
  out.push(new Table({ width: { size: w * cols, type: WidthType.DXA }, columnWidths: Array(cols).fill(w), rows: [new TableRow({ children: cells })] }));

  const doc = new Document({
    numbering: { config: [{ reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: header ? 1700 : 1440, right: 1300, bottom: 1300, left: 1300 } } }, headers: header ? { default: header } : undefined, children: out }],
  });
  return Packer.toBlob(doc);
}
