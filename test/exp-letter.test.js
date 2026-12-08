import { describe, it, expect } from 'vitest';
import { adMonthOf, letterModel, letterHTML } from '../src/reports/expLetter.js';
import { buildPrintHTML } from '../src/reports/cv.jsx';

const firm = { id: 1, name: 'CEMECA Human Resource Academy Pvt. Ltd.', reg_no: '33976/061/62', pan: '301884163', contact_person: 'Diamond Rijal' };
const letter = { firm, position: 'Main Trainer', occupation: 'Building Electrician', from_date: '2071/08/15', is_current: true,
  events_count: 33, clients: 'EVENT-II, ENSSURE, FEB, VSDTA, SAMRIDDHI', duties: ['• Prepared lesson plans'] };
const text = (runs) => runs.map(([t]) => t).join('');

describe('experience letter', () => {
  it('writes the start as the letter does: Dec 2014', () => {
    expect(adMonthOf('2071/08/15')).toBe('Dec 2014');
    expect(adMonthOf('')).toBe('');
  });
  it('states the same events and clients as the CV', () => {
    const m = letterModel(letter, { full_name: 'Raja Ram Prajapati', gender: 'Male' });
    expect(text(m.paragraphs[0])).toBe('This letter is to formally acknowledge that Raja Ram Prajapati has been employed with CEMECA Human Resource Academy Pvt. Ltd. as a Main Trainer in Building Electrician Occupation since Dec 2014.');
    expect(text(m.paragraphs[1])).toContain('He has conducted 33 training events under EVENT-II, ENSSURE, FEB, VSDTA, SAMRIDDHI projects.');
    expect(m.duties).toEqual(['Prepared lesson plans']);
  });
  it('agrees pronouns and verbs, and says "from … to" for someone who left', () => {
    const she = letterModel({ ...letter, is_current: false, to_date: '2079/03/30' }, { full_name: 'Sita', gender: 'Female', person_type: 'Support Staff' });
    expect(text(she.paragraphs[0])).toMatch(/Sita was employed with .* from Dec 2014 to Jul 2022\./);
    expect(text(she.paragraphs[1])).toContain('She has supported 33 training events');
    const them = letterModel(letter, { full_name: 'A', gender: '' });
    expect(text(them.paragraphs[1])).toContain('They have conducted');
  });
  it('follows each CV with its letters in the pack', () => {
    const cv = { person: { full_name: 'X', gender: 'Male' }, proposed_position: 'Main Trainer', education: [], trainings: [], experience: [], languages: [], letters: [letter] };
    const html = buildPrintHTML({ tender: { title: 'T' }, format: 'ppmo_eoi', cvs: [cv, cv] });
    expect(html.match(/<section class="(cv|xl)"/g).map(m => m.includes('xl') ? 'L' : 'C').join('')).toBe('CLCL');
    expect(buildPrintHTML({ tender: { title: 'T' }, format: 'ppmo_eoi', cvs: [cv] }, { letters: false })).not.toContain('class="xl"');
  });
  it('uses the firm’s letterhead when it has one, its text header otherwise', () => {
    expect(letterHTML(letter, { full_name: 'X' })).toContain('REGD. NO. 33976/061/62');
    expect(letterHTML({ ...letter, firm: { ...firm, letterhead: 'https://x/lh.png' } }, { full_name: 'X' })).not.toContain('REGD. NO.');
  });

  it('follows the firm’s saved letter design: margins, and stamp and signature sizes', () => {
    const f = { ...firm, letterhead: 'https://x/lh.png', sign: 'https://x/s.png', stamp: 'https://x/st.png',
      letter_top_margin: '52', letter_bottom_padding: '0', letter_lr_padding: '12', letter_stamp_scale: '1.5', letter_sign_scale: '0.8' };
    const html = letterHTML({ ...letter, firm: f }, { full_name: 'X' });
    expect(html).toContain('padding:52mm 12mm 0mm');                 // a saved 0 is kept, not replaced by the default
    expect(html).toContain('--stamp:1.5;--sign:0.8');
    const plain = letterHTML({ ...letter, firm: { ...f, letter_top_margin: null, letter_bottom_padding: null, letter_lr_padding: null, letter_stamp_scale: null, letter_sign_scale: null } }, { full_name: 'X' });
    expect(plain).toContain('padding:45mm 20mm 30mm');               // nothing saved: the standard layout
    expect(plain).toContain('--stamp:1;--sign:1');
  });

  describe('a richer letter', () => {
    const rich = { ...letter, trades: ['Plumber', 'Assistant Tailor'], duties: ['• a', '• b', '• c', '• d', '• e', '• f'],
      programmes: [
        { name: 'Skill training for returnee migrants', client: 'FEB', fy: '2080/81' },
        { name: 'Plumbing Level 2 training', client: 'CTEVT', fy: '2079/80' },
        ...Array.from({ length: 8 }, (_, i) => ({ name: `Programme ${i + 3}`, client: 'EVENT-II', fy: '2078/79' })),
      ] };
    const m = letterModel(rich, { full_name: 'Raja Ram Prajapati', gender: 'Male' });
    it('says which trades they trained in', () => {
      expect(text(m.paragraphs[1])).toContain('sound skills in vocational training in Plumber and Assistant Tailor, effectively imparting');
      expect(text(letterModel(letter, { full_name: 'X', gender: 'Male' }).paragraphs[1])).toContain('vocational training, effectively imparting');
    });
    it('has no point-wise list of programmes', () => {
      expect(m.programmes).toBeNull();
      expect(letterHTML(rich, { full_name: 'Raja', gender: 'Male' })).not.toContain('programmes that');
    });
    it('gives up to four duties and a fuller closing', () => {
      expect(m.duties).toHaveLength(4);
      expect(text(m.closing[0])).toContain('maintains accurate attendance, assessment and training records');
      const they = letterModel(rich, { full_name: 'A', gender: '' });
      expect(text(they.closing[0])).toContain('They follow the approved curriculum, keep the workshop safe and orderly, and maintain accurate');
      expect(text(m.closing[1])).toContain('issued on request, for bidding and reference purposes');
      const staff = letterModel(letter, { full_name: 'Sita', gender: 'Female', person_type: 'Support Staff' });
      expect(text(staff.closing[0])).toContain('she keeps records and reports accurate and on time');
    });
  });

  describe('the signature block', () => {
    const person = { full_name: 'X', gender: 'Male' };
    it('prints the firm’s own title for the signatory, and never invents one', () => {
      expect(letterModel({ ...letter, firm: { ...firm, contact_designation: 'Chairperson' } }, person).designation).toBe('Chairperson');
      expect(letterModel(letter, person).designation).toBe('');
      const html = letterHTML(letter, person);
      expect(html).toContain('Diamond Rijal');
      expect(html).not.toContain('Managing Director');
    });
    it('puts the signature and the stamp together, not at opposite ends of the page', () => {
      const html = letterHTML({ ...letter, firm: { ...firm, sign: 'data:image/png;base64,AA', stamp: 'data:image/png;base64,BB' } }, person);
      const marks = html.match(/<div class="xl-marks">([\s\S]*?)<\/div>/)[1];
      expect(marks).toContain('class="sig"');
      expect(marks).toContain('class="stamp"');
    });
  });

  describe('a firm’s own template', () => {
    const person = { full_name: 'Sita Rai', gender: 'Female' };
    const base = { is_current: true, position: 'Trainer', from_date: '2075/04/01', duties: ['Taught'], firm: { name: 'Acme Training', exp_letter_template: 'Hello {name}, you work at {firm} as {position} {period}.\n\n{duties}\n\nBest, {His} firm {is} proud.' } };
    it('fills the firm’s text instead of the standard letter', () => {
      const m = letterModel(base, person);
      expect(m.blocks[0].runs.map(r => r[0]).join('')).toMatch(/^Hello Sita Rai, you work at Acme Training as Trainer since /);
      expect(m.blocks[1].bullets[0][0][0]).toBe('Taught');
      expect(m.blocks[2].runs.map(r => r[0]).join('')).toBe('Best, Her firm is proud.');
      const html = letterHTML(base, person);
      expect(html).toContain('<li>Taught</li>');
      expect(html).not.toContain('formally acknowledge');
    });
    it('keeps the standard wording when the firm has none', () => {
      expect(letterHTML({ ...base, firm: { name: 'Acme' } }, person)).toContain('formally acknowledge');
    });
  });
});
