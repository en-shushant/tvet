import { describe, it, expect } from 'vitest';
import { Paragraph } from 'docx';
import JSZip from 'jszip';
import { cvModel, modelChildren, downloadDOCX, dobText, yearsText } from '../src/reports/cv.jsx';
import { templateBlocks, letterModel } from '../src/reports/expLetter.js';

const cv = { person: { full_name: 'A', person_type: 'Trainer', gender: 'Female' }, education: [], experience: [], languages: [], trainings: [] };

describe('CV pack wording and layout', () => {
  it('leaves out a Training table nobody has entries for', () => {
    expect(cvModel('ppmo_eoi', cv, {}).blocks.map(b => b.label)).not.toContain('Training:');
    expect(modelChildren(cvModel('ppmo_eoi', cv, {}), 0).some(c => c instanceof Paragraph)).toBe(true);
  });

  it('drops the duties introduction when there are no duties', () => {
    const blocks = templateBlocks('Hello.\n\n{His} work includes:\n\n{duties}\n\nBye.', { firm: {} }, cv.person, { His: 'Her' }, []);
    expect(blocks.map(b => b.runs.map(r => r[0]).join(''))).toEqual(['Hello.', 'Bye.']);
  });

  it('names an occupation for a trainer, not for a coordinator', () => {
    const text = (position) => letterModel({ position, occupation: 'Tailor', firm: {} }, cv.person).blocks[0].runs.map(r => r[0]).join('');
    expect(text('Main Trainer')).toContain('Tailor Occupation');
    expect(text('Training Coordinator')).not.toContain('Occupation');
  });

  it('gives every CV in the Word file its own header, so no letterhead carries over', async () => {
    const letter = { position: 'Main Trainer', firm: { id: 1, name: 'F' } };
    const pack = { tender: {}, format: 'ppmo_eoi', cvs: [{ ...cv, letters: [letter] }, { ...cv, letters: [letter] }] };
    const { blob } = await downloadDOCX(pack, { capture: true });
    const buf = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsArrayBuffer(blob); });
    const xml = await (await JSZip.loadAsync(buf)).file('word/document.xml').async('string');
    const sections = xml.match(/<w:sectPr[\s\S]*?<\/w:sectPr>/g);
    expect(sections).toHaveLength(4);
    for (const s of sections) expect(s).toContain('w:headerReference');
  });

  it('names the calendar of a birth date and leaves the joining date out of years with the firm', () => {
    expect(dobText('2045/12/21')).toBe('2045/12/21 (BS)');
    expect(dobText('1988-04-03')).toBe('1988-04-03 (AD)');
    expect(dobText('')).toBe('');
    expect(yearsText('8 years (since 2075/08/22)')).toBe('8 years');
  });
});

describe('education order on a CV', () => {
  it('lists academic before vocational, newest first within each', async () => {
    const { educationDesc } = await import('../src/reports/cv.jsx');
    const q = (title, stream, passed_year) => ({ title, stream, passed_year });
    const out = educationDesc({ education: [q('Tailor L2', 'Vocational', '2079'), q('SLC', 'General', '2064'), q('Tailor L1', 'Vocational', '2075'), q('Bachelor', 'General', '2070')] });
    expect(out.map(x => x.title)).toEqual(['Bachelor', 'SLC', 'Tailor L2', 'Tailor L1']);
  });
});
