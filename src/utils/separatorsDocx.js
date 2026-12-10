import { themeOf, annexItems, labelFor, shown } from './separators.js';

/**
 * The same sheets as an editable Word file: one page per annex, in the firm's ink and type,
 * with the page framed where the design does. Line work only: the sheets are printed on coloured paper. Word cannot draw the CSS
 * shapes (triangles, waves, circles), so those designs are carried by colour, type and borders.
 */
export async function buildSeparatorsDocx({ theme, titles, firm, tender = '', opts = {}, assignment = '' }) {
  const { Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle, ShadingType, PageBreak } = await import('docx');
  const th = themeOf(theme);
  const align = th.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT;
  const font = th.font;
  const children = [];
  const items = annexItems(titles, opts.numbering);
  const w = shown(opts, firm, tender, assignment);
  items.forEach((it, i) => {
    const title = it.title;
    const run = (text, o = {}) => new TextRun({ text, font, ...o });
    const lab = labelFor(it.number, opts, w.assignment);
    const band = th.shade ? { shading: { type: ShadingType.CLEAR, fill: th.color, color: 'auto' } } : {};
    children.push(new Paragraph({ spacing: { before: 3200 }, alignment: align, children: [run(lab.word.toUpperCase(), { size: 30, color: th.shade ? 'FFFFFF' : th.color, characterSpacing: 120 })], ...band, indent: th.shade ? { left: 200 } : undefined }));
    children.push(new Paragraph({ alignment: align, children: [run(lab.number, { size: 220, bold: true, color: th.shade ? 'FFFFFF' : th.color })], ...band, indent: th.shade ? { left: 200 } : undefined }));
    children.push(new Paragraph({ spacing: { before: 500, after: 500 }, alignment: align,
      border: { top: { style: BorderStyle.SINGLE, size: 12, color: th.color, space: 12 } },
      children: [run(title, { size: 60, bold: !th.frame, italics: th.frame && th.font === 'Georgia', color: th.ink })] }));
    if (lab.toLine) children.push(new Paragraph({ alignment: align, spacing: { after: 200 }, children: [run(lab.toLine, { size: 28, italics: true, color: '333333' })] }));
    if (w.firm) children.push(new Paragraph({ spacing: { before: 1800 }, alignment: align, children: [run(String(w.firm).toUpperCase(), { size: 24, color: '333333', characterSpacing: 40 })] }));
    if (w.tender) children.push(new Paragraph({ spacing: w.firm ? undefined : { before: 1800 }, alignment: align, children: [run(w.tender, { size: 20, color: '444444' })] }));
    if (i < items.length - 1) children.push(new Paragraph({ children: [new PageBreak()] }));
  });
  const edge = th.frame ? { style: th.frame && th.font === 'Georgia' ? BorderStyle.DOUBLE : BorderStyle.SINGLE, size: 18, color: th.color, space: 24 } : undefined;
  return Packer.toBlob(new Document({ sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1400, right: 1400 },
    borders: edge ? { pageBorderTop: edge, pageBorderBottom: edge, pageBorderLeft: edge, pageBorderRight: edge } : undefined } }, children }] }));
}
