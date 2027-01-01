import { adequacyBlock } from './adequacy.js';
import { signDateText } from './cvDate.js';
import {
  Document, Packer, Table, TableRow, TableCell, Paragraph, TextRun,
  WidthType, VerticalAlign, BorderStyle, AlignmentType, ShadingType, TabStopType, LeaderType, Header, TableLayoutType,
} from 'docx';
import { saveAs } from 'file-saver';
import { esc } from './helpers.js';
import { fontScale } from '../utils/eoiLetters.js';
import { letterHTML, letterSection, loadImage, LETTER_CSS, letterDate } from './expLetter.js';

/**
 * Standard EOI "Form 5 — Curriculum Vitae", for the people proposed on a bid.
 *
 * Follows the form as firms actually submit it: a personal-details table, then
 * eight numbered sections. The two prose sections — Detailed Tasks Assigned and
 * Key Qualifications — arrive already resolved by the server, which picks
 * between text typed for this bid, the firm's own house wording, and the
 * person's default. Doing that here would let the preview, the print sheet and
 * the Word file each reach a different answer.
 *
 * One CV per page: they are submitted as a pack, and a reviewer reads them one
 * at a time against the staff list.
 */

const LABELS = {
  tasks: 'Detailed Tasks Assigned',
  quals: 'Key Qualifications',
  education: 'Education',
  training: 'Training Received',
  employment: 'Employment Record',
  languages: 'Language Skills',
  certification: 'Certification',
};

const CERTIFY = 'I, the undersigned, certify that to the best of my knowledge and belief, '
  + 'these data correctly describe me, my qualifications, and my experience.';

/** Bullet-per-line, the way the prose is typed and the way the form prints it. */
const lines = (text) => String(text || '').split('\n').map(l => l.trim()).filter(Boolean);

const period = (e) => {
  const from = e.from_date || '';
  const to = e.is_current ? 'till date' : (e.to_date || '');
  return [from, to].filter(Boolean).join(' to ') || '—';
};

/** A birth date with its calendar named: years from 2010 on are Bikram Sambat, since nobody born in AD 2010 is staff. */
export const dobText = (d) => {
  const t = String(d ?? '').trim();
  const y = /^(\d{4})[-/]/.exec(t);
  return y ? `${t} (${Number(y[1]) >= 2010 ? 'BS' : 'AD'})` : t;
};
/** "8 years", without the joining date the pool or bid record adds in brackets. */
export const yearsText = (v) => String(v ?? '').replace(/\s*\(since[^)]*\)/i, '').trim();

/** The personal-details table, in the form's own row order. */
function personalRows(cv, tender) {
  const p = cv.person;
  return [
    ['Proposed Position', cv.proposed_position || '—'],
    ['Name of Consultant', tender.institute_name || '—'],
    ['Name of Staff', p.full_name],
    ...(p.phone ? [['Contact (Mobile Number)', p.phone]] : []),
    ...(p.email ? [['Email', p.email]] : []),
    ['Profession', p.profession || cv.occupation_name || '—'],
    ['Date of Birth', dobText(p.date_of_birth) || '—'],
    ['Years with Consultant/Entity', yearsText(p.years_with_entity) || '—'],
    ['Nationality', p.nationality || 'Nepali'],
    ['Membership in Professional Societies', p.professional_memberships || 'N/A'],
  ];
}

/* ── Print sheet ────────────────────────────────────────────────────────── */

const htmlTable = (headers, rows) => `
  <table>
    ${headers ? `<thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>` : ''}
    <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>`;

const htmlProse = (text) => {
  const ls = lines(text);
  if (!ls.length) return '<p class="muted">Not recorded.</p>';
  // Lines written as bullets stay bullets, in runs; anything else stays a paragraph — in the order written.
  let html = '', open = false;
  for (const l of ls) {
    const bullet = /^[•\-*]/.test(l);
    if (bullet && !open) { html += '<ul>'; open = true; }
    if (!bullet && open) { html += '</ul>'; open = false; }
    html += bullet ? `<li>${esc(l.replace(/^[•\-*]\s*/, ''))}</li>` : `<p>${esc(l)}</p>`;
  }
  return html + (open ? '</ul>' : '');
};

function cvHTML(cv, tender, index) {
  const p = cv.person;
  const dateText = tender.cv_date || '';
  const section = (n, title, body) =>
    `<h3><span class="num">${n}.</span> ${esc(title)}</h3>${body}`;

  return `
  <section class="cv"${index > 0 ? ' style="page-break-before: always;"' : ''}>
    <h2>Curriculum Vitae (CV)${p.person_type === 'Support Staff'
      ? ' for Proposed Support Staff' : ' for Proposed Professional Staff'}</h2>

    ${htmlTable(null, personalRows(cv, tender).map(([k, v]) =>
      [`<strong>${esc(k)}</strong>`, esc(v)]))}

    ${section('I', LABELS.tasks, htmlProse(cv.detailed_tasks))}
    ${section('II', LABELS.quals, htmlProse(cv.key_qualifications))}

    ${section('III', LABELS.education, cv.education.length
      ? htmlTable(['Degree(s) / Diploma(s) obtained', 'Specialised education',
                   'Educational institution', 'Year of completion'],
          educationDesc(cv).map(q => [esc(q.title || '—'), esc(q.specialisation || '—'),
            esc([q.institution, q.board].filter(Boolean).join(', ') || '—'), esc(q.passed_year || '—')]))
      : '<p class="muted">Not recorded.</p>')}

    ${section('IV', LABELS.training, cv.trainings.length
      ? htmlTable(['SN', 'Subject of training', 'Institution / training organisation', 'Duration and date'],
          cv.trainings.map((q, i) => [String(i + 1), esc(q.title || '—'),
            esc([q.institution, q.board].filter(Boolean).join(', ') || '—'),
            esc(q.duration_text || (q.duration_hours ? `${q.duration_hours} hours` : '') || q.passed_year || '—')]))
      : '<p class="muted">Not recorded.</p>')}

    ${section('V', LABELS.employment, cv.experience.length
      ? htmlTable(['Period and position', 'Employing organisation', 'Country / location',
                   'Summary of activities performed relevant to the assignment'],
          cv.experience.map(e => [
            `<strong>${esc(period(e))}</strong>${e.position ? `<br/>${esc(e.position)}` : ''}`,
            [esc(e.organisation || '—'),
             e.project_name ? `<br/><em>Name of the project:</em> ${esc(e.project_name)}` : '',
             e.reference_text ? `<br/><em>Reference:</em> ${esc(e.reference_text)}` : ''].join(''),
            esc(e.country || '—'),
            htmlProse(e.summary ?? e.description)]))
      : '<p class="muted">Not recorded.</p>')}

    ${section('VI', LABELS.languages, cv.languages.length
      ? htmlTable(['Language', 'Speaking', 'Reading', 'Writing'],
          cv.languages.map(l => [esc(l.language), esc(l.speaking || '—'),
            esc(l.reading || '—'), esc(l.writing || '—')]))
      : '<p class="muted">Not recorded.</p>')}

    <div class="cert-block">${section('VII', LABELS.certification, `
      <p style="text-align:justify">${esc(CERTIFY)}</p>
      <div class="sign">
        <div class="sign-line"></div>
        <div class="sign-line"></div>
        <div class="sign-date">Date: ${esc(signDateText(dateText))}</div>
      </div>
      <p class="sign-note">[Signature of staff member and authorised representative of the consultant]
        &nbsp;&nbsp;[Day/Month/Year]</p>
      <p>Full name of staff member: <strong>${esc(p.full_name)}</strong></p>
      <p>Full name of authorised representative: <strong>${
        esc(tender.authorized_rep || tender.institute_contact || '')}</strong></p>`)}</div>
  </section>`;
}

/** The pack's typeface: the lead firm's own choice, else Times New Roman. */
/** The pack's type scale, relative to Times New Roman: set per pack from the lead firm's typeface. */
let CV_SCALE = 1;
const sz = (n) => Math.round(n * CV_SCALE);
const SERIF = /^(Times|Cambria|Georgia|Book|Palatino|Garamond)/;
const cvFontStack = (font) => (font ? `'${String(font).replace(/'/g, '')}', ${SERIF.test(font) ? 'serif' : 'sans-serif'}` : "'Times New Roman', Times, serif");

/** CV 1, its experience letters, CV 2, its letters… — each letter states what its CV does. */
function buildPrintHTML(pack, { letters = true, only = '' } = {}) {
  const { tender, cvs } = pack;
  const k = fontScale(tender.font);
  const px = (n) => `${Math.round(n * k * 10) / 10}px`;
  const format = formatOf(pack);
  const date = letterDate();
  const body = cvs.length
    ? cvs.map((cv, i) => (only === 'letters' ? '' : format === 'eoi_form5' ? cvHTML(cv, tender, i) : modelHTML(cvModel(format, cv, tender), i))
        + (letters || only === 'letters' ? (cv.letters || []).map(l => letterHTML(l, cv.person, date)).join('') : '')).join('')
    : '<p class="muted">Nobody has been proposed on this tender yet.</p>';
  return `<!DOCTYPE html><html><head><meta charset="UTF-8">
<title>${esc(tender.title || 'Curriculum Vitae')}</title>
<style>
  @page { size: A4; margin: 14mm 15mm; }
  :root { color-scheme: light; }
  body { font-family: ${cvFontStack(tender.font)}; font-size: ${px(13.5)}; line-height: 1.15; color: #000; background: #fff; margin: 0; }
  h2 { font-size: ${px(13)}; text-align: center; margin: 0 0 6px; text-transform: none; }
  h3 { font-size: ${px(11.5)}; margin: 7px 0 3px; background: #eee; padding: 2px 6px; }
  h3 .num { display: inline-block; min-width: 22px; }
  table { border-collapse: collapse; width: 100%; table-layout: fixed; margin-bottom: 2px; }
  th, td { border: 1px solid #000; padding: 2px 5px; vertical-align: top; font-size: ${px(13.5)};
           word-wrap: break-word; overflow-wrap: break-word; }
  th { background: #eee; text-align: left; font-weight: bold; }
  ul { margin: 0 0 0 14px; padding: 0; }
  li, p { font-size: ${px(13.5)}; margin: 0; }
  td p { margin: 0; }
  .muted { color: #555; font-style: italic; }
  .sign { display: flex; gap: 24px; align-items: flex-end; margin: 16px 0 1px; }
  .sign-line { flex: 1; border-bottom: 1px solid #000; height: 28px; }
  .sign-date { white-space: nowrap; }
  .sign-note { font-size: ${px(12)}; font-style: italic; color: #333; margin-top: 2px; }
  .cv { page-break-inside: auto; }
  .cert-block { break-inside: avoid; }
  @page letter { size: A4; margin: 0; }
  .xl { page: letter; }
  ${LETTER_CSS}
  .cv-sub { text-align: center; font-size: ${px(10.5)}; margin: -8px 0 12px; }
  .lbl { font-weight: bold; margin: 6px 0 2px; }
  .hint { font-size: ${px(12)}; font-style: italic; color: #333; margin: 0 0 4px; }
  ol.cert { margin: 4px 0 4px 18px; padding: 0; }
  .tail p { margin: 1px 0; }
  @media print { body { margin: 0; } }
</style></head><body>${body}</body></html>`;
}

/* ── Word ───────────────────────────────────────────────────────────────── */

const BORDER = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const ALL_BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
const CELL_MARGIN = { top: 15, bottom: 15, left: 80, right: 80 };
/** Paragraph shape inside a table cell: a small gap after each line, and a bullet that sits close to the text
 *  (the default bullet indents 1.27cm, which eats a third of a narrow column). */
const inCell = (l) => /^[•\-*]/.test(l)
  ? { bullet: { level: 0 }, indent: { left: 227, hanging: 227 }, spacing: { after: 0 } }
  : { spacing: { after: 0 } };

const cell = (text, opts = {}) => new TableCell({
  borders: ALL_BORDERS, margins: CELL_MARGIN, verticalAlign: VerticalAlign.TOP,
  shading: opts.fill ? { fill: opts.fill, type: ShadingType.CLEAR, color: 'auto' } : undefined,
  width: opts.width ? { size: Math.round(PAGE_TEXT_WIDTH * opts.width / 100), type: WidthType.DXA } : undefined,
  children: lines(text).length
    ? lines(text).map(l => new Paragraph({
        children: [new TextRun({ text: l.replace(/^[•\-*]\s*/, ''), bold: !!opts.bold, size: sz(20) })],
        ...inCell(l),
      }))
    : [new Paragraph({ children: [new TextRun({ text: String(text ?? '') || '—', bold: !!opts.bold, size: sz(20) })] })],
});

const docxTable = (headers, rows) => new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: [
    ...(headers ? [new TableRow({
      tableHeader: true,
      children: headers.map(h => cell(h, { bold: true, fill: 'EEEEEE' })),
    })] : []),
    ...rows.map(r => new TableRow({ children: r.map(c => cell(c)) })),
  ],
});

const heading = (n, text, keep = {}) => new Paragraph({
  ...keep,
  children: [new TextRun({ text: `${n}.  ${text}`, bold: true, size: sz(20) })],
  spacing: { before: 80, after: 30 }, shading: { fill: 'EEEEEE', type: ShadingType.CLEAR, color: 'auto' },
});
const prose = (text) => lines(text).length
  ? lines(text).map(l => new Paragraph({
      children: [new TextRun({ text: l.replace(/^[•\-*]\s*/, ''), size: sz(20) })],
      bullet: /^[•\-*]/.test(l) ? { level: 0 } : undefined,
      spacing: { after: 0 },
    }))
  : [new Paragraph({ children: [new TextRun({ text: 'Not recorded.', italics: true, size: sz(20) })] })];

function cvChildren(cv, tender, index) {
  const p = cv.person;
  const dateText = tender.cv_date || '';
  const out = [];
  if (index > 0) out.push(new Paragraph({ children: [], pageBreakBefore: true }));
  out.push(new Paragraph({
    children: [new TextRun({
      text: `Curriculum Vitae (CV) for Proposed ${p.person_type === 'Support Staff' ? 'Support' : 'Professional'} Staff`,
      bold: true, size: sz(24),
    })],
    alignment: AlignmentType.CENTER, spacing: { after: 80 },
  }));
  out.push(docxTable(null, personalRows(cv, tender).map(([k, v]) => [k, v])));

  out.push(heading('I', LABELS.tasks), ...prose(cv.detailed_tasks));
  out.push(heading('II', LABELS.quals), ...prose(cv.key_qualifications));

  out.push(heading('III', LABELS.education));
  out.push(cv.education.length
    ? docxTable(['Degree(s) / Diploma(s) obtained', 'Specialised education', 'Educational institution', 'Year of completion'],
        educationDesc(cv).map(q => [q.title || '—', q.specialisation || '—',
          [q.institution, q.board].filter(Boolean).join(', ') || '—', q.passed_year || '—']))
    : prose('')[0]);

  out.push(heading('IV', LABELS.training));
  out.push(cv.trainings.length
    ? docxTable(['SN', 'Subject of training', 'Institution / training organisation', 'Duration and date'],
        cv.trainings.map((q, i) => [String(i + 1), q.title || '—',
          [q.institution, q.board].filter(Boolean).join(', ') || '—',
          q.duration_text || (q.duration_hours ? `${q.duration_hours} hours` : '') || q.passed_year || '—']))
    : prose('')[0]);

  out.push(heading('V', LABELS.employment));
  out.push(cv.experience.length
    ? docxTable(['Period and position', 'Employing organisation', 'Country / location',
                 'Summary of activities performed relevant to the assignment'],
        cv.experience.map(e => [
          `${period(e)}${e.position ? `\n${e.position}` : ''}`,
          [e.organisation || '—',
           e.project_name ? `Name of the project: ${e.project_name}` : '',
           e.reference_text ? `Reference: ${e.reference_text}` : ''].filter(Boolean).join('\n'),
          e.country || '—', (e.summary ?? e.description) || '—']))
    : prose('')[0]);

  out.push(heading('VI', LABELS.languages));
  out.push(cv.languages.length
    ? docxTable(['Language', 'Speaking', 'Reading', 'Writing'],
        cv.languages.map(l => [l.language, l.speaking || '—', l.reading || '—', l.writing || '—']))
    : prose('')[0]);

  out.push(heading('VII', LABELS.certification, KEEP));
  out.push(new Paragraph({ ...KEEP, children: [new TextRun({ text: CERTIFY, size: sz(20) })], alignment: AlignmentType.JUSTIFIED, spacing: { after: 280 } }));
  out.push(new Paragraph({
    ...KEEP,
    children: [new TextRun({ text: `_______________________          _______________________          Date: ${signDateText(dateText)}`, size: sz(20) })],
  }));
  out.push(new Paragraph({
    ...KEEP,
    children: [new TextRun({
      text: '[Signature of staff member and authorised representative of the consultant]   [Day/Month/Year]',
      italics: true, size: sz(18), color: '333333',
    })], spacing: { after: 120 },
  }));
  out.push(new Paragraph({ ...KEEP, children: [new TextRun({ text: `Full name of staff member: ${p.full_name}`, size: sz(20) })] }));
  out.push(new Paragraph({ children: [new TextRun({
    text: `Full name of authorised representative: ${tender.authorized_rep || tender.institute_contact || ''}`, size: sz(20) })] }));
  return out;
}

async function downloadDOCX(pack, { letters = true, capture = false, only = '', fileName = '' } = {}) {
  const { tender, cvs } = pack;
  CV_SCALE = fontScale(tender.font);
  const format = formatOf(pack);
  const date = letterDate();
  // Each firm's letterhead, signature and stamp, fetched once.
  const images = new Map();
  if (letters || only === 'letters') {
    for (const l of cvs.flatMap(cv => cv.letters || [])) {
      if (images.has(l.firm?.id)) continue;
      const [letterhead, sign, stamp] = await Promise.all([l.firm?.letterhead, l.firm?.sign, l.firm?.stamp].map(loadImage));
      images.set(l.firm?.id, { letterhead, sign, stamp });
    }
  }
  // Each CV section names its own empty header: a Word section without one takes the previous section's,
  // which put a letter's letterhead behind the CV that followed it.
  const cvSection = (children) => ({
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: CV_MARGIN.y, bottom: CV_MARGIN.y, left: CV_MARGIN.x, right: CV_MARGIN.x } } },
    headers: { default: new Header({ children: [new Paragraph({})] }) },
    children,
  });
  const sections = cvs.length
    ? cvs.flatMap((cv, i) => [
        ...(only === 'letters' ? [] : [cvSection(format === 'eoi_form5' ? cvChildren(cv, tender, 0) : modelChildren(cvModel(format, cv, tender), 0))]),
        ...(letters || only === 'letters' ? (cv.letters || []).map(l => letterSection(l, cv.person, images.get(l.firm?.id), date)) : []),
      ])
    : [cvSection([new Paragraph({ children: [new TextRun({ text: 'Nobody has been proposed on this tender yet.', size: sz(20) })] })])];
  const doc = new Document({
    styles: { default: { document: { run: { font: tender.font || 'Times New Roman', size: sz(22) } } } },
    sections,
  });
  const blob = await Packer.toBlob(doc);
  const name = (tender.title || 'tender').replace(/[^\w\s-]/g, '').trim().slice(0, 50) || 'tender';
  if (capture) return { blob, name: fileName || `${name} — CVs.docx` };
  saveAs(blob, fileName || `${name} — CVs.docx`);
}

/* ── The client formats: PPMO EOI, PPMO RFP, Helvetas ───────────────────── */

/**
 * The CV formats a client may prescribe. The facts are the same in each —
 * who, education, employment and what they did, training — only the layout,
 * the column headings and the certification differ, so each format is a
 * description that one print renderer and one Word renderer both draw.
 */
export const CV_FORMATS = [
  { id: 'ppmo_eoi', label: 'PPMO EOI (Form 3)' },
  { id: 'ppmo_rfp', label: 'PPMO RFP' },
  { id: 'helvetas', label: 'Helvetas' },
  { id: 'eoi_form5', label: 'EOI Form 5 (detailed)' },
];
const formatOf = (pack) => (CV_FORMATS.some(f => f.id === pack.format) ? pack.format : 'eoi_form5');

/** Education as a CV lists it: academic first, then vocational; each highest and most recent first. */
const isVocational = (q) => (q.stream === 'Vocational' ? 1 : 0);
export const educationDesc = (cv) => (cv.education || []).map((q, i) => ({ q, i }))
  .sort((a, b) => isVocational(a.q) - isVocational(b.q) || (parseInt(b.q.passed_year, 10) || 0) - (parseInt(a.q.passed_year, 10) || 0) || a.i - b.i).map(x => x.q);

const dash = (v) => (String(v ?? '').trim() ? String(v).trim() : '—');
const joinLines = (...xs) => xs.filter(x => String(x ?? '').trim()).join('\n');

const educationOf = (cv) => educationDesc(cv).map(q => ({
  title: q.title || '—', major: q.specialisation || '',
  institute: [q.institution, q.board].filter(Boolean).join(', '), year: q.passed_year || '',
}));
const trainingDuration = (q) => {
  const len = q.duration_days ? `${q.duration_days} days` : (q.duration_text || (q.duration_hours ? `${q.duration_hours} hours` : ''));
  const dates = (q.start_date_ad || q.end_date_ad) ? `${q.start_date_ad || '?'} to ${q.end_date_ad || '?'}` : (q.passed_year || '');
  return [len, dates].filter(Boolean).join(', ') || '—';
};
const employerCell = (e, style) => {
  const type = e.employment_type ? ` (${e.employment_type})` : '';
  if (style === 'helvetas') {
    return joinLines(`Job title: ${dash(e.position)}${type}`, `Name of Employer: ${dash(e.organisation)}`,
      e.project_name && `Project: ${e.project_name}`, `Contact of Employer: ${dash(e.reference_text)}`);
  }
  return joinLines(`${dash(e.organisation)}`, e.position && `${e.position}${type}`,
    e.project_name && `Project: ${e.project_name}`, e.reference_text && `For references: ${e.reference_text}`);
};
const asProse = (text) => ({ prose: text });

/** PPMO RFP "Adequacy": the tasks on the left, one short paragraph and a few capability lines on the right. */
const adequacyRows = (cv) => { const { left, right } = adequacyBlock(cv); return [[asProse(left), asProse(right)]]; };

const SIGN_ROW = (left, right = 'Date:') => ({ left, right });

/** The model of one CV in a format, with the pack's signing date (if one was picked) on it. */
function cvModel(format, cv, tender) {
  return { ...cvModelCore(format, cv, tender), dateText: tender.cv_date || '' };
}

function cvModelCore(format, cv, tender) {
  const p = cv.person;
  const firm = tender.institute_name || '—';
  const rep = tender.authorized_rep || tender.institute_contact || '';
  const exp = cv.experience;
  if (format === 'ppmo_rfp') {
    return {
      title: 'Curriculum Vitae (CV)',
      kv: [['Position Title and No.', dash(cv.proposed_position)], ['Name of Firm', firm],
        ['Name of Expert', p.full_name], ['Date of Birth', dash(dobText(p.date_of_birth))], ['Citizenship', dash(p.nationality || 'Nepali')]],
      blocks: [
        { label: 'Education:', lines: educationOf(cv).map(q => [q.title, q.institute, q.year].filter(Boolean).join(', ')) },
        { label: 'Employment record relevant to the assignment:', table: {
          headers: ['Period', 'Employing organization and your title/position. Contact information for references', 'Country', 'Summary of activities performed relevant to the Assignment'],
          widths: [16, 34, 14, 36],
          rows: exp.map(e => [period(e), employerCell(e), dash(e.country || 'Nepal'), asProse(e.summary ?? e.description)]) } },
        { label: 'Membership in Professional Associations and Publications:', text: p.professional_memberships || 'N/A' },
        { label: 'Language Skills (indicate only languages in which you can work):',
          lines: cv.languages.map(l => [l.language, [l.speaking && `speaking ${l.speaking}`, l.reading && `reading ${l.reading}`, l.writing && `writing ${l.writing}`].filter(Boolean).join(', ')].filter(Boolean).join(' — ')) },
        { label: 'Adequacy for the Assignment:', table: {
          headers: ['Detailed Tasks Assigned on Consultant’s Team of Experts:', 'Reference to Prior Work/Assignments that Best Illustrates Capability to Handle the Assigned Tasks'],
          widths: [50, 50], rows: adequacyRows(cv) } },
        { label: 'Expert’s contact information:', text: `e-mail: ${dash(p.email)}, phone: ${dash(p.phone)}` },
      ],
      certIntro: 'I, the undersigned, certify to the best of my knowledge and belief that',
      certList: [
        'This CV correctly describes my qualifications and experience',
        'I am not a current employee of the GoN',
        'In the absence of medical incapacity, I will undertake this assignment for the duration and in terms of the inputs specified for me in Form TECH 6 provided team mobilization takes place within the validity of this proposal.',
        'I was not part of the team who wrote the terms of reference for this consulting services assignment',
        'I am not currently debarred by a multilateral development bank (In case of DP funded project)',
        `I certify that I have been informed by the firm that it is including my CV in the Proposal for the ${tender.title || '{name of project and contract}'}. I confirm that I will be available to carry out the assignment for which my CV has been submitted in accordance with the implementation arrangements and schedule set out in the Proposal.`,
        'I declare that Corruption Case is not filed against me.',
      ],
      certOutro: 'I understand that any willful misstatement described herein may lead to my disqualification or dismissal, if engaged.',
      sign: [SIGN_ROW('[Signature of expert]'), SIGN_ROW('[Signature of authorized representative of the firm]')],
      tail: [['Full name of authorized representative', rep]],
    };
  }
  if (format === 'helvetas') {
    return {
      title: 'Curriculum Vitae (CV)',
      kv: [['Position Title', dash(cv.proposed_position)], ['Name of Firm', firm], ['Name of Staff', p.full_name],
        ['Date of Birth', dash(dobText(p.date_of_birth))], ['Citizenship Number', dash(p.citizenship_no)], ['Permanent Address', dash(p.permanent_address)]],
      blocks: [
        { label: 'Education:', table: { headers: ['Degree', 'Major Subjects', 'Educational Institutions', 'Passed out year'], widths: [28, 24, 32, 16],
          rows: educationOf(cv).map(q => [q.title, dash(q.major), dash(q.institute), dash(q.year)]) } },
        { label: 'Employment record relevant to the assignment:', table: {
          headers: ['Period', 'Employing organization and your title/position. Contact information for references', 'Location (Province/Palika)', 'Summary of activities performed relevant to the Assignment'],
          widths: [15, 33, 16, 36],
          rows: exp.map(e => [period(e), employerCell(e, 'helvetas'), dash(e.country), asProse(e.summary ?? e.description)]) } },
        { label: 'Staffs contact information:', text: `Phone: ${dash(p.phone)}` },
      ],
      certIntro: 'I, the undersigned, certify that to the best of my knowledge and belief, this CV correctly describes myself, my qualifications, and my experience, and I am available to undertake the assignment in case of an award. I understand that any misstatement or misrepresentation described herein may lead to my disqualification or dismissal by the Client.',
      certOutro: 'I understand that any wilful misstatement described herein may lead to my disqualification or dismissal, if engaged.',
      sign: [SIGN_ROW('[Signature of Staff]'), SIGN_ROW('[Signature of authorized representative of the Consulting Firm]')],
      tail: [['Full name of authorized representative of Consulting Firm', rep]],
    };
  }
  // PPMO EOI — Form 3
  return {
    title: `Curriculum Vitae (CV) for Proposed ${p.person_type === 'Support Staff' ? 'Support' : 'Professional'} Staff`,
    kv: [['Proposed Position', dash(cv.proposed_position)], ['Name of Training Provider', firm], ['Name of Staff', p.full_name],
      ['Phone/Mobile No. of Staff', dash(p.phone)], ['Date of Birth', dash(dobText(p.date_of_birth))],
      ['Years with TP', dash(yearsText(p.years_with_entity))], ['Nationality', dash(p.nationality || 'Nepali')],
      ['Membership in Professional Societies', p.professional_memberships || 'N/A']],
    blocks: [
      { label: 'Education:', table: { headers: ['Qualification', 'Institute/School/College', 'Year of Completion'], widths: [38, 44, 18],
        rows: educationOf(cv).map(q => [q.title, dash(q.institute), dash(q.year)]) } },
      { label: 'Employment Record:', table: { headers: ['Duration and Position', 'Employer', 'Major Tasks Performed'], widths: [18, 22, 60],
        rows: exp.map(e => [joinLines(period(e), e.position && `${e.position}${e.employment_type ? ` (${e.employment_type})` : ''}`),
          joinLines(dash(e.organisation), e.project_name && `Project: ${e.project_name}`, e.country), asProse(e.summary ?? e.description)]) } },
      ...(cv.trainings.length ? [{ label: 'Training:', table: { headers: ['Training', 'Institute', 'Duration and Date'], widths: [40, 34, 26],
        rows: cv.trainings.map(q => [dash(q.title), dash(q.institution), trainingDuration(q)]) } }] : []),
    ],
    certIntro: 'I, the undersigned, certify that to the best of my knowledge and belief, these data correctly describe my qualifications, my experience, and me.',
    sign: [SIGN_ROW('[Signature of staff member and authorized representative of the consultant]', 'Date: [Day/Month/Year]')],
    tail: [['Full name of staff member', p.full_name], ['Full name of authorized representative', rep], ['Seal of the Training provider', '']],
  };
}

/* Print */
const cellHTML = (c) => (c && typeof c === 'object' && 'prose' in c ? htmlProse(c.prose)
  : esc(String(c ?? '')).replace(/\n/g, '<br/>'));

function modelHTML(m, index) {
  const block = (b) => {
    const head = `<p class="lbl">${esc(b.label)}</p>`;
    if (b.table) {
      return head + (b.table.rows.length
        ? `<table><colgroup>${b.table.widths.map(w => `<col style="width:${w}%"/>`).join('')}</colgroup>
           <thead><tr>${b.table.headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
           <tbody>${b.table.rows.map(r => `<tr>${r.map(c => `<td>${cellHTML(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
        : '<p class="muted">Not recorded.</p>');
    }
    if (b.lines) return head + (b.lines.length ? b.lines.map(l => `<p>${esc(l)}</p>`).join('') : '<p class="muted">Not recorded.</p>');
    return head + `<p>${esc(b.text)}</p>`;
  };
  return `
  <section class="cv"${index > 0 ? ' style="page-break-before: always;"' : ''}>
    <h2>${esc(m.title)}</h2>
    <table><colgroup>${KV_COLUMNS.map(w => `<col style="width:${w}%"/>`).join('')}</colgroup><tbody>${m.kv.map(([k, v]) => `<tr><td><strong>${esc(k)}</strong></td><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
    ${m.blocks.map(block).join('')}
    <div class="cert-block">
    <p class="lbl">Certification:</p>
    <p style="text-align:justify">${esc(m.certIntro)}</p>
    ${m.certList ? `<ol class="cert" type="i" style="text-align:justify">${m.certList.map(c => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}
    ${m.certOutro ? `<p style="text-align:justify">${esc(m.certOutro)}</p>` : ''}
    ${m.sign.map(r => `<div class="sign"><div class="sign-line"></div><div class="sign-date">${esc(m.dateText ? 'Date:' : r.right)} ${esc(signDateText(m.dateText))}</div></div>
      <p class="sign-note">${esc(r.left)}</p>`).join('')}
    <div class="tail">${m.tail.map(([k, v]) => `<p>${esc(k)}: <strong>${esc(v) || '______________________'}</strong></p>`).join('')}</div>
    </div>
  </section>`;
}

/* Word */
const proseCell = (c, width) => new TableCell({
  borders: ALL_BORDERS, margins: CELL_MARGIN, verticalAlign: VerticalAlign.TOP,
  width: width ? { size: Math.round(PAGE_TEXT_WIDTH * width / 100), type: WidthType.DXA } : undefined,
  children: (lines(c.prose).length ? lines(c.prose) : ['—']).map(l => new Paragraph({
    children: [new TextRun({ text: l.replace(/^[•\-*]\s*/, ''), size: sz(20) })],
    ...inCell(l),
  })),
});
const anyCell = (c, width, opts = {}) => (c && typeof c === 'object' && 'prose' in c ? proseCell(c, width) : cell(String(c ?? ''), { ...opts, width }));
const run = (text, o = {}) => new TextRun({ text, size: sz(20), ...o });
/** Column widths in twips for percentage widths, so every viewer lays a table out the same. */
const columns = (pct) => pct.map(w => Math.round(PAGE_TEXT_WIDTH * w / 100));

/** A table at the full text width whose columns stay at these shares, whatever they hold. */
const fixed = (pct) => ({ width: { size: PAGE_TEXT_WIDTH, type: WidthType.DXA }, columnWidths: columns(pct), layout: TableLayoutType.FIXED });

/** The personal details, one to a row. */
const KV_COLUMNS = [32, 68];
const kvTable = (kv) => new Table({
  ...fixed(KV_COLUMNS),
  rows: kv.map(([k, v]) => new TableRow({ children: [cell(k, { bold: true, width: KV_COLUMNS[0] }), cell(v, { width: KV_COLUMNS[1] })] })),
});
/** CV page margins in twips (15 mm top and bottom, 17 mm at the sides), so a CV does not run a few lines over. */
const CV_MARGIN = { x: 964, y: 850 };
/** The text width those leave on A4, and where the signature line stops to leave room for the date. */
const PAGE_TEXT_WIDTH = 11906 - 2 * CV_MARGIN.x;
const SIGN_LINE_END = PAGE_TEXT_WIDTH - 2600;
/** Holds a paragraph on the same page as the next: the certification and signatures move over together or not at all. */
const KEEP = { keepNext: true, keepLines: true };

function modelChildren(m, index) {
  const out = [];
  if (index > 0) out.push(new Paragraph({ children: [], pageBreakBefore: true }));
  out.push(new Paragraph({ children: [run(m.title, { bold: true, size: sz(24) })], alignment: AlignmentType.CENTER, spacing: { after: 80 } }));
  out.push(kvTable(m.kv));
  for (const b of m.blocks) {
    out.push(new Paragraph({ children: [run(b.label, { bold: true })], spacing: { before: 80, after: 30 } }));
    if (b.table) {
      out.push(b.table.rows.length ? new Table({ ...fixed(b.table.widths), rows: [
        new TableRow({ tableHeader: true, children: b.table.headers.map((h, i) => cell(h, { bold: true, fill: 'EEEEEE', width: b.table.widths[i] })) }),
        ...b.table.rows.map(r => new TableRow({ children: r.map((c, i) => anyCell(c, b.table.widths[i])) })),
      ] }) : new Paragraph({ children: [run('Not recorded.', { italics: true })] }));
    } else if (b.lines) {
      (b.lines.length ? b.lines : ['Not recorded.']).forEach(l => out.push(new Paragraph({ children: [run(l)], spacing: { after: 0 } })));
    } else {
      out.push(new Paragraph({ children: [run(b.text)] }));
    }
  }
  out.push(new Paragraph({ ...KEEP, children: [run('Certification:', { bold: true })], spacing: { before: 100, after: 30 } }));
  out.push(new Paragraph({ ...KEEP, children: [run(m.certIntro)], alignment: AlignmentType.JUSTIFIED, spacing: { after: 30 } }));
  (m.certList || []).forEach((c, i) => out.push(new Paragraph({
      ...KEEP,
    children: [run(`(${['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'][i]}) ${c}`)], indent: { left: 360 }, alignment: AlignmentType.JUSTIFIED, spacing: { after: 40 } })));
  if (m.certOutro) out.push(new Paragraph({ ...KEEP, children: [run(m.certOutro)], alignment: AlignmentType.JUSTIFIED, spacing: { before: 80 } }));
  for (const r of m.sign) {
    // The signature line runs from the left margin to the date, and the date ends at the right margin.
    out.push(new Paragraph({
      ...KEEP,
      tabStops: [{ type: TabStopType.LEFT, position: SIGN_LINE_END, leader: LeaderType.UNDERSCORE }, { type: TabStopType.RIGHT, position: PAGE_TEXT_WIDTH }],
      children: [run('\t'), run(`\t${m.dateText ? 'Date:' : r.right} ${signDateText(m.dateText)}`)], spacing: { before: 320 } }));
    out.push(new Paragraph({ ...KEEP, children: [run(r.left, { italics: true, size: sz(18), color: '333333' })] }));
  }
  m.tail.forEach(([k, v], i) => out.push(new Paragraph({ keepNext: i < m.tail.length - 1, keepLines: true, children: [run(`${k}: ${v || '______________________'}`)], spacing: { before: 30 } })));
  return out;
}

export default { buildPrintHTML, downloadDOCX, CV_FORMATS };
export { buildPrintHTML, downloadDOCX, personalRows, lines, period, CERTIFY, cvModel, modelChildren };
