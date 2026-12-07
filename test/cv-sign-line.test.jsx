import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { Document, Packer } from 'docx';
import { modelChildren } from '../src/reports/cv.jsx';

describe('CV signature line', () => {
  it('runs from the left margin to the date, which ends at the right margin', async () => {
    const m = { title: 'CV', kv: [['A', 'b']], blocks: [], certIntro: 'x', dateText: '', sign: [{ left: '[Signature]', right: 'Date:' }], tail: [] };
    const blob = await Packer.toBlob(new Document({ sections: [{ children: modelChildren(m, 0) }] }));
    const xml = await (await JSZip.loadAsync(await blob.arrayBuffer())).file('word/document.xml').async('string');
    expect(xml).toContain('w:leader="underscore"');
    expect(xml).toContain('w:val="right"');
  });
});
