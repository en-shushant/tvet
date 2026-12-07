import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { buildLetterDocx } from '../src/utils/eoiLettersDocx.js';
import { draftLetter } from '../src/utils/eoiLetters.js';

const firms = [{ name: 'Alpha Pvt. Ltd.', acronym: 'AL', signatory: 'A One', designation: 'MD', letterFormat: 'banner' }, { name: 'Beta Pvt. Ltd.', acronym: 'BE', signatory: 'B Two', designation: 'Chair' }];
const tender = { title: 'Training', package_no: 'P-2', published_date: '2026-05-01', client_full_name: 'DoLID' };

describe('EOI letter Word export', () => {
  it('draws the lead firm’s style and one signature column per firm', async () => {
    const blob = await buildLetterDocx({ letter: { kind: 'conduct', ...draftLetter('conduct', tender, firms) }, tender, firms, date: '2026-05-12' });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const xml = await zip.file('word/document.xml').async('string');
    expect(xml).toContain('12th May, 2026');          // banner style date
    expect(xml).toContain('Times New Roman');
    expect(xml).toContain('Alpha Pvt. Ltd.');
    expect(xml).toContain('Beta Pvt. Ltd.');
    expect(xml).toContain('<w:i/>');                  // italic "To,"
  });
});
