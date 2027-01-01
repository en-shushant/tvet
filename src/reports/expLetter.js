/**
 * The experience letter a firm issues for someone on its CV pack.
 *
 * It states exactly what the CV's employment row states — the same post, the
 * same dates, the same number of training events for the same clients, the
 * same duties — because the server hands both the one record. A reviewer who
 * holds the CV against the letter finds nothing to query.
 *
 * Laid out like the firm's own letters: its letterhead behind the page (with
 * the margins set for it), the date, "To Whom It May Concern", the body, and
 * the signatory with the firm's signature and stamp.
 */
import {
  Paragraph, TextRun, ImageRun, Header, AlignmentType,
  HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, TextWrappingType,
} from 'docx';
import { esc } from './helpers.js';
import { fontScale } from '../utils/eoiLetters.js';
import { bsToAD } from '../constants/nepali.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A stored BS date ("2071/08/15", "2071/08", "2071") as the letter writes it: "Dec 2014". */
export function adMonthOf(bs) {
  const m = String(bs || '').trim().match(/^(\d{4})(?:[/-](\d{1,2}))?(?:[/-](\d{1,2}))?/);
  if (!m) return '';
  try {
    const [y, mo] = bsToAD(m[1], m[2] || 1, m[3] || 1).split('-').map(Number);
    return `${MONTHS[mo - 1]} ${y}`;
  } catch { return ''; }
}

export const letterDate = (d = new Date()) =>
  `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()].toUpperCase()} ${d.getFullYear()}`;

/** Pronouns that agree with their verbs; neutral when gender is not recorded. */
function pronouns(gender) {
  const g = String(gender || '').toLowerCase();
  if (g.startsWith('m')) return { He: 'He', he: 'he', his: 'his', His: 'His', him: 'him', has: 'has', is: 'is', was: 'was', s: 's' };
  if (g.startsWith('f')) return { He: 'She', he: 'she', his: 'her', His: 'Her', him: 'her', has: 'has', is: 'is', was: 'was', s: 's' };
  return { He: 'They', he: 'they', his: 'their', His: 'Their', him: 'them', has: 'have', is: 'are', was: 'were', s: '' };
}

/** Whether the post teaches a trade: a coordinator or operator has no occupation to be named in. */
const isTeachingPost = (position) => !position || /train(er|ing of)|instructor|teacher|demonstrator/i.test(position);

/**
 * The letter as runs: [[text, bold], …] per paragraph, plus the duty list.
 * Shared by print and Word so the two say the same words.
 */
export function letterModel(letter, person) {
  const P = pronouns(person.gender);
  const firm = letter.firm || {};
  const trainer = person.person_type !== 'Support Staff';
  const teaches = trainer && isTeachingPost(letter.position);
  const from = adMonthOf(letter.from_date);
  const to = adMonthOf(letter.to_date);
  const n = parseInt(letter.events_count, 10);
  const clients = String(letter.clients || '').trim();
  const occ = String(letter.occupation || '').trim();
  const trades = [...new Set((letter.trades || []).map(t => String(t).trim()).filter(Boolean))];

  const p1 = [['This letter is to formally acknowledge that '], [person.full_name, true],
    [letter.is_current ? ' has been employed with ' : ` ${P.was} employed with `], [firm.name || '', true],
    [` as ${/^[aeiou]/i.test(letter.position || '') ? 'an' : 'a'} ${letter.position || 'staff member'}`],
    ...(occ && teaches ? [[' in '], [occ, true], [' Occupation']] : []),
    ...(letter.is_current ? (from ? [[' since '], [from, true]] : [])
      : [[' from '], [from || '—', true], [' to '], [to || '—', true]]),
    ['.']];

  const events = n > 0
    ? [[trainer ? ` ${P.He} ${P.has} conducted ` : ` ${P.He} ${P.has} supported `], [`${n} training event${n === 1 ? '' : 's'}`, true],
       ...(clients ? [[' under '], [clients, true], [' projects']] : []), ['.']]
    : (clients ? [[` ${P.He} ${P.has} worked on training programmes under `], [clients, true], ['.']] : []);
  const p2 = trainer
    ? [[`During ${P.his} tenure with us, ${P.he} ${P.has} demonstrated sound skills in vocational training${trades.length ? ` in ${trades.length > 1 ? trades.slice(0, -1).join(', ') + ' and ' + trades[trades.length - 1] : trades[0]}` : ''}, effectively imparting knowledge and techniques to our trainees.`], ...events]
    : [[`During ${P.his} tenure with us, ${P.he} ${P.has} carried out ${P.his} responsibilities as ${letter.position || 'a staff member'} diligently.`], ...events];

  const p4 = trainer
    ? [[`${P.He} ${P.is} known for ${P.his} strong communication skills, patience, and dedication to fostering a positive learning environment, and ${P.has} consistently received positive feedback from trainees and colleagues. ${P.He} follow${P.s} the approved curriculum, keep${P.s} the workshop safe and orderly, and maintain${P.s} accurate attendance, assessment and training records.`]]
    : [[`${P.He} ${P.is} known for ${P.his} diligence, reliability, and close cooperation with colleagues and project partners, and ${P.he} keep${P.s} records and reports accurate and on time.`]];
  const p5 = [[letter.is_current
    ? `We appreciate ${P.his} valuable contributions to our institute.`
    : `We appreciate ${P.his} valuable contributions to our institute and wish ${P.him} success in ${P.his} future endeavors.`],
    [' This letter is issued on request, for bidding and reference purposes.']];

  // The firm's own programmes during their time: named, with client and fiscal year.
  const list = (letter.programmes || []).filter(x => x && x.name);
  const SHOW = 3;
  const programmes = list.length ? {
    intro: `${list.length > 1 ? 'The programmes' : 'The programme'} that ${P.he} ${P.has} been part of with us ${list.length > 1 ? 'include' : 'is'}:`,
    items: list.slice(0, SHOW).map(x => [x.name, [x.client, x.fy && `FY ${x.fy}`].filter(Boolean).join(', ')].filter(Boolean).join(' — ')),
    more: Math.max(0, list.length - SHOW),
  } : null;

  const duties = (letter.duties || []).slice(0, 4).map(d => d.replace(/^[•\-*]\s*/, ''));
  const blocks = String(firm.exp_letter_template || '').trim()
    ? templateBlocks(firm.exp_letter_template, letter, person, P, duties)
    : [...[p1, p2].map(runs => ({ runs })), ...(duties.length ? [{ runs: [[`${P.His} main responsibilities ${letter.is_current ? 'include' : 'included'}:`]] }, { bullets: duties.map(d => [[d]]) }] : []), ...[p4, p5].map(runs => ({ runs }))];
  return {
    blocks, firm, paragraphs: [p1, p2], programmes: null, dutiesIntro: `${P.His} main responsibilities ${letter.is_current ? 'include' : 'included'}:`,
    duties, closing: [p4, p5],
    // The firm's own title for its signatory (set on the firm's profile); never a guess.
    signatory: firm.contact_person || '', designation: String(firm.contact_designation || '').trim(),
  };
}

/** The tokens a firm's own template may use. */
export const TEMPLATE_TOKENS = ['name', 'position', 'firm', 'occupation', 'period', 'since', 'from', 'to', 'events', 'clients', 'trades', 'he', 'He', 'his', 'His', 'him', 'has', 'is', 'was', 's'];
const BOLD_TOKENS = new Set(['name', 'firm', 'period', 'since', 'from', 'to', 'events', 'clients']);

/** The wording a firm starts from: the standard letter as editable text. */
export const DEFAULT_TEMPLATE = `This letter is to formally acknowledge that {name} {has_been} employed with {firm} as {a_position}{in_occupation}{period_phrase}.

During {his} tenure with us, {he} {has} carried out {his} responsibilities as {position} diligently.{events_sentence}

{His} main responsibilities {include}:

{duties}

{He} {is} known for {his} diligence, reliability, and close cooperation with colleagues and project partners.

We appreciate {his} valuable contributions to our institute. This letter is issued on request, for bidding and reference purposes.`;

/** Values for each token, for one person's letter. */
function tokenValues(letter, person, P) {
  const firm = letter.firm || {};
  const from = adMonthOf(letter.from_date), to = adMonthOf(letter.to_date);
  const n = parseInt(letter.events_count, 10);
  const clients = String(letter.clients || '').trim();
  const trades = [...new Set((letter.trades || []).map(t => String(t).trim()).filter(Boolean))];
  const pos = letter.position || 'staff member';
  const trainer = person.person_type !== 'Support Staff';
  return {
    name: person.full_name || '', firm: firm.name || '', position: pos, a_position: `${/^[aeiou]/i.test(pos) ? 'an' : 'a'} ${pos}`,
    occupation: String(letter.occupation || '').trim(), from, to, since: from,
    period: letter.is_current ? (from ? `since ${from}` : '') : `from ${from || '—'} to ${to || '—'}`,
    events: n > 0 ? `${n} training event${n === 1 ? '' : 's'}` : '', clients,
    trades: trades.length > 1 ? trades.slice(0, -1).join(', ') + ' and ' + trades[trades.length - 1] : (trades[0] || ''),
    has_been: letter.is_current ? 'has been' : P.was, include: letter.is_current ? 'include' : 'included',
    in_occupation: letter.occupation && trainer && isTeachingPost(letter.position) ? ` in ${String(letter.occupation).trim()} Occupation` : '',
    period_phrase: letter.is_current ? (from ? ` since ${from}` : '') : ` from ${from || '—'} to ${to || '—'}`,
    events_sentence: n > 0 ? ` ${P.He} ${P.has} ${trainer ? 'conducted' : 'supported'} ${n} training event${n === 1 ? '' : 's'}${clients ? ` under ${clients} projects` : ''}.` : '',
    he: P.he, He: P.He, his: P.his, His: P.His, him: P.him, has: P.has, is: P.is, was: P.was, s: P.s,
  };
}

/** A line of template text as runs: {tokens} filled in, and the key facts in bold. */
function templateRuns(text, vals) {
  const out = [];
  for (const part of String(text).split(/(\{[a-zA-Z_]+\})/)) {
    const m = /^\{([a-zA-Z_]+)\}$/.exec(part);
    if (!m) { if (part) out.push([part]); continue; }
    const v = vals[m[1]];
    if (v === undefined) { out.push([part]); continue; }     // unknown token stays visible, so a typo gets noticed
    if (v) out.push([v, BOLD_TOKENS.has(m[1])]);
  }
  return out;
}

/** The firm's template as blocks: { runs } paragraphs and { bullets } lists; {duties} becomes the person's duties. */
export function templateBlocks(template, letter, person, P, duties) {
  const vals = tokenValues(letter, person, P);
  const blocks = [];
  for (const raw of String(template).split(/\n\s*\n/).map(b => b.trim()).filter(Boolean)) {
    if (raw === '{duties}') {
      if (duties.length) blocks.push({ bullets: duties.map(d => [[d]]) });
      // No duties on record: drop the line that was introducing them ("Her duties include:").
      else if (/:\s*$/.test(blocks[blocks.length - 1]?.runs?.map(r => r[0]).join('') || '')) blocks.pop();
      continue;
    }
    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
    const bullets = lines.filter(l => l.startsWith('- ')).map(l => templateRuns(l.slice(2), vals));
    const head = lines.filter(l => !l.startsWith('- ')).join(' ');
    if (head) blocks.push({ runs: templateRuns(head, vals) });
    if (bullets.length) blocks.push({ bullets });
  }
  return blocks;
}

/* ── Print ──────────────────────────────────────────────────────────────── */

const runsHTML = (runs) => runs.map(([t, b]) => (b ? `<strong>${esc(t)}</strong>` : esc(t))).join('');

/** A saved number, or the fallback when none was saved. A saved 0 is kept. */
const saved = (v, fallback) => { const n = parseFloat(v); return Number.isFinite(n) ? n : fallback; };
/** The firm's stamp and signature sizes, as a multiple of the standard (1 = standard). */
/** Signature and stamp come out the same height (76 px, about 20 mm, times the firm's scale); the width follows the picture. */
const markSize = (img, scale, fallbackRatio) => {
  const height = Math.round(76 * scale);
  const ratio = img && img.w && img.h ? img.w / img.h : fallbackRatio;
  return { width: Math.round(height * ratio), height };
};
const scaleOf = (v) => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : 1; };

export const LETTER_CSS = `
  .xl { width: 210mm; height: 297mm; overflow: hidden; position: relative; break-before: page; box-sizing: border-box;
        font-family: var(--ff, 'Times New Roman', Times, serif); font-size: var(--fs, 12pt); color: #000; background-size: 210mm 297mm;
        background-repeat: no-repeat; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .xl-head { text-align: center; border-bottom: 2px solid #333; padding-bottom: 6px; margin-bottom: 4px; }
  .xl-head .xl-ids { display: flex; justify-content: space-between; font-size: 9.5pt; font-weight: bold; }
  .xl-head .xl-name { font-size: 18pt; font-weight: bold; margin: 4px 0; }
  .xl-head .xl-contact { font-size: 9.5pt; }
  .xl-date { text-align: right; margin: 10px 0 22px; }
  .xl-title { text-align: center; font-weight: bold; margin-bottom: 16px; }
  .xl p { text-align: justify; line-height: 1.5; margin: 0 0 12px; font-size: var(--fs, 12pt); }
  .xl ul { margin: -4px 0 12px 22px; padding: 0; } .xl li { font-size: var(--fs, 12pt); line-height: 1.45; margin: 0 0 3px; }
  .xl-sign { margin-top: 26px; break-inside: avoid; }
  .xl-sign .who { line-height: 1.4; }
  /* The signature and the stamp sit together, the stamp just overlapping the signature's edge, as on paper. */
  .xl-marks { display: flex; align-items: center; margin: 4px 0; min-height: 20mm; }
  .xl-marks img.sig { height: calc(20mm * var(--sign, 1)); width: auto; display: block; position: relative; z-index: 1; }
  .xl-marks img.stamp { height: calc(20mm * var(--stamp, 1)); width: auto; object-fit: contain; margin-left: -6mm; opacity: .92; }
`;

/** The largest type size (pt, 12 down to 9) at which the letter's text still fits one page, estimated from its length. */
export function fitFontSize(m, widthMm, heightMm) {
  const flat = (p) => p.map(x => (Array.isArray(x) ? x[0] : x)).join('');
  const blocks = m.blocks.flatMap(x => x.bullets ? x.bullets.map(r => ({ t: flat(r), b: 1 })) : [{ t: flat(x.runs), b: 0 }]);
  const fixed = 95;   // date, title, signature block with stamp, and breathing room, in mm
  for (let fs = 12; fs > 9; fs -= 0.5) {
    const mm = fs * 0.3528, perLine = (widthMm - 8) / (mm * 0.47);
    const lines = blocks.reduce((n, x) => n + Math.ceil(String(x.t).length / (x.b ? perLine * 0.94 : perLine)) * 1.5 * mm + (x.b ? 1 : 3.5), 0);
    if (lines + fixed * (fs / 12) <= heightMm) return fs;
  }
  return 9;
}

export function letterHTML(letter, person, dateStr = letterDate()) {
  const m = letterModel(letter, person);
  const f = m.firm;
  const top = f.letterhead ? saved(f.letter_top_margin, 45) : 16;
  const lr = saved(f.letter_lr_padding, 20);
  const bottom = f.letterhead ? saved(f.letter_bottom_padding, 30) : 16;
  const fs = Math.round(fitFontSize(m, 210 - 2 * lr, 297 - top - bottom - (f.letterhead ? 0 : 28)) * fontScale(f.letter_font) * 2) / 2;
  const head = f.letterhead ? '' : `
    <div class="xl-head">
      <div class="xl-ids"><span>${f.reg_no ? `REGD. NO. ${esc(f.reg_no)}` : ''}</span><span>${f.pan ? `PAN NO. ${esc(f.pan)}` : ''}</span></div>
      <div class="xl-name">${esc((f.name || '').toUpperCase())}</div>
      <div class="xl-contact">${esc([f.address, f.phone || f.mobile, f.email].filter(Boolean).join('  ·  '))}</div>
    </div>`;
  return `
  <section class="xl" style="--fs:${fs}pt;${f.letter_font ? `--ff:'${esc(f.letter_font)}',${/^(Times|Cambria|Georgia|Book|Palatino|Garamond)/.test(f.letter_font) ? 'serif' : 'sans-serif'};` : ''}--stamp:${scaleOf(f.letter_stamp_scale)};--sign:${scaleOf(f.letter_sign_scale)};padding:${top}mm ${lr}mm ${bottom}mm;${f.letterhead ? `background-image:url('${esc(f.letterhead)}');` : ''}">
    ${head}
    <div class="xl-date">Date: ${esc(dateStr)}</div>
    <div class="xl-title">To Whom It May Concern</div>
    ${m.blocks.map(b => b.bullets ? `<ul>${b.bullets.map(r => `<li>${runsHTML(r)}</li>`).join('')}</ul>` : `<p>${runsHTML(b.runs)}</p>`).join('')}
    <div class="xl-sign">
      <div class="who">Sincerely,
        <div class="xl-marks">
          ${f.sign ? `<img class="sig" src="${esc(f.sign)}" alt="Signature">` : '<div style="height:16mm"></div>'}
          ${f.stamp ? `<img class="stamp" src="${esc(f.stamp)}" alt="Stamp">` : ''}
        </div>
        ${[m.signatory, m.designation, f.name].filter(Boolean).map(esc).join('<br>')}</div>
    </div>
  </section>`;
}

/* ── Word ───────────────────────────────────────────────────────────────── */

const MM = 56.7;   // twips per mm
const mkRun = (size, font = 'Times New Roman') => (t, bold = false) => new TextRun({ text: t, bold, size, font });

/** Fetch an image (data: URL or address) for embedding; null if it cannot be read. */
export async function loadImage(src) {
  if (!src) return null;
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const type = /png/i.test(res.headers.get('content-type') || src.slice(0, 30)) ? 'png' : 'jpg';
    const data = await res.arrayBuffer();
    let w = 0, h = 0;
    try { const bm = await createImageBitmap(new Blob([data])); w = bm.width; h = bm.height; bm.close?.(); } catch { /* keep the shape unknown */ }
    return { data, type, w, h };
  } catch { return null; }
}

/** One Word section per letter: its own margins, and the letterhead behind the page. */
export function letterSection(letter, person, images = {}, dateStr = letterDate()) {
  const m = letterModel(letter, person);
  const f = m.firm;
  const hasHead = !!images.letterhead;
  const children = [];
  // The experience letter is one page: the type is scaled down (never below 9pt) until the text fits, as in the print.
  const topMm = hasHead ? saved(f.letter_top_margin, 45) : 16, lrMm = saved(f.letter_lr_padding, 20), botMm = hasHead ? saved(f.letter_bottom_padding, 30) : 16;
  const fs = Math.round(fitFontSize(m, 210 - 2 * lrMm, 297 - topMm - botMm - (hasHead ? 0 : 28)) * fontScale(f.letter_font) * 2) / 2;
  const k = fs / 12;
  const run = mkRun(Math.round(fs * 2), f.letter_font || 'Times New Roman');
  const para = (runs, opts = {}) => new Paragraph({ children: runs.map(([t, b]) => run(t, b)), alignment: AlignmentType.JUSTIFIED, spacing: { after: Math.round(200 * k), line: Math.round(300 * (fs > 10.5 ? 1 : 0.9)) }, ...opts });
  if (!hasHead) {
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [run(
      [f.reg_no && `REGD. NO. ${f.reg_no}`, f.pan && `PAN NO. ${f.pan}`].filter(Boolean).join('      '), true)] }));
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: (f.name || '').toUpperCase(), bold: true, size: 34 })] }));
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 },
      border: { bottom: { style: 'single', size: 12, color: '333333', space: 4 } },
      children: [new TextRun({ text: [f.address, f.phone || f.mobile, f.email].filter(Boolean).join('  ·  '), size: 19 })] }));
  }
  children.push(new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 360 }, children: [run(`Date: ${dateStr}`)] }));
  children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 280 }, children: [run('To Whom It May Concern', true)] }));
  m.blocks.forEach(blk => {
    if (blk.runs) { children.push(para(blk.runs)); return; }
    blk.bullets.forEach(r => children.push(new Paragraph({ bullet: { level: 0 }, spacing: { after: 40 }, children: r.map(([t, bold]) => run(t, bold)) })));
    children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
  });
  children.push(new Paragraph({ spacing: { before: 240 }, children: [run('Sincerely,')] }));
  // The signature and the stamp side by side, close together, above the name.
  const marks = [
    images.sign && new ImageRun({ type: images.sign.type, data: images.sign.data, transformation: markSize(images.sign, scaleOf(f.letter_sign_scale), 130 / 55) }),
    images.stamp && new ImageRun({ type: images.stamp.type, data: images.stamp.data, transformation: markSize(images.stamp, scaleOf(f.letter_stamp_scale), 1) }),
  ].filter(Boolean);
  if (marks.length) children.push(new Paragraph({ children: marks, spacing: { after: 60 } }));
  else children.push(new Paragraph({ spacing: { after: 600 }, children: [] }));
  [m.signatory, m.designation, f.name].filter(Boolean).forEach(t => children.push(new Paragraph({ children: [run(t)] })));

  const top = hasHead ? saved(f.letter_top_margin, 45) : 16;
  const lr = saved(f.letter_lr_padding, 20);
  const bottom = hasHead ? saved(f.letter_bottom_padding, 30) : 16;
  return {
    properties: { page: { size: { width: 11906, height: 16838 },
      margin: { top: Math.round(top * MM), bottom: Math.round(bottom * MM), left: Math.round(lr * MM), right: Math.round(lr * MM), header: 0 } } },
    headers: hasHead ? { default: new Header({ children: [new Paragraph({ children: [new ImageRun({
      type: images.letterhead.type, data: images.letterhead.data, transformation: { width: 794, height: 1123 },
      floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
                  verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
                  behindDocument: true, wrap: { type: TextWrappingType.NONE } } })] })] }) } : { default: new Header({ children: [new Paragraph({})] }) },
    children,
  };
}
