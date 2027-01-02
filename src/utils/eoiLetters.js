/**
 * The letters an EOI carries beyond Forms 1-5: power of attorney, self-declarations
 * and the commitment to the code of ethics. Pure: wording and layout choices only,
 * no document building, so the text is tested and the export just draws it.
 *
 * Wording is shared and editable per bidder; the look follows the firm, because every
 * firm writes on its own paper (its own letterhead, face, date style and subject line).
 */

/** How a firm's letters look. A firm picks one; the lead firm's applies to a joint letter. */
import { clientNameLines } from './clientName.js';
import { adToBS, BS_MONTHS_EN } from '../constants/nepali.js';
export const FIRM_FORMATS = {
  letterhead: { label: 'Letterhead, sans-serif', font: 'Arial', size: 11, dateStyle: 'long', toItalic: false, toComma: false, subjectColor: '2E8B57', subjectCenter: true },
  banner: { label: 'Logo banner, serif', font: 'Times New Roman', size: 12, dateStyle: 'ordinal', toItalic: true, toComma: true, subjectColor: '000000', subjectCenter: true },
  plain: { label: 'Plain, serif', font: 'Times New Roman', size: 12, dateStyle: 'long', toItalic: false, toComma: false, subjectColor: '2E6C9E', subjectCenter: true },
};
export const DEFAULT_FORMAT = 'letterhead';
/** The typeface a firm's documents are set in: its own choice, else its letter style's. */
export const fontOf = (firm) => firm?.letterFont || (FIRM_FORMATS[firm?.letterFormat] || FIRM_FORMATS[DEFAULT_FORMAT]).font;
/** Point size at which each typeface looks like Arial 11: the same x-height on the page. */
export const FONT_PT = { Arial: 11, 'Times New Roman': 12, Calibri: 12, Cambria: 12, Georgia: 11.5, 'Book Antiqua': 12, Tahoma: 10.5, Verdana: 10, 'Palatino Linotype': 12, 'Century Gothic': 10.5 };
/** The size a firm's letters are set in: the matched size for its chosen typeface, else its letter style's. */
export const sizeOfFirm = (firm) => Number(firm?.letterSize) || (firm?.letterFont && FONT_PT[firm.letterFont]) || (FIRM_FORMATS[firm?.letterFormat] || FIRM_FORMATS[DEFAULT_FORMAT]).size;
/** A typeface's size relative to Times New Roman 12 (1 = no change); documents drawn at 12-point scale by this. */
export const fontScale = (font) => (FONT_PT[font] || 12) / 12;
export const formatOf = (firm) => FIRM_FORMATS[firm?.letterFormat] || FIRM_FORMATS[DEFAULT_FORMAT];

export const LETTER_KINDS = {
  poa: { name: 'Power of attorney', file: 'Power of attorney', form: 'attorney' },
  sdBlacklist: { name: 'Self-declaration: not blacklisted', file: 'Self-declaration - not blacklisted', form: 'declaration' },
  sdConflict: { name: 'Self-declaration: no conflict of interest', file: 'Self-declaration - no conflict of interest', form: 'declaration' },
  sdTor: { name: 'Self-declaration: understanding of the ToR', file: 'Self-declaration - understanding of ToR', form: 'declaration' },
  conduct: { name: 'Commitment to code of ethics and anti-corruption', file: 'Code of ethics and anti-corruption', form: 'conduct' },
};

const ORD = (n) => { const r = n % 100; if (r >= 11 && r <= 13) return `${n}th`; return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`; };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "May 12, 2026" or "12th May, 2026", from a date or an ISO string. Empty if there is none. */
export function letterDate(value, style = 'long', bs = false) {
  const s = String(value || '').slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return '';
  if (bs) {
    const b = adToBS(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))));
    return style === 'ordinal' ? `${ORD(b.d)} ${BS_MONTHS_EN[b.m - 1]}, ${b.y} BS` : `${BS_MONTHS_EN[b.m - 1]} ${b.d}, ${b.y} BS`;
  }
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  return style === 'ordinal' ? `${ORD(d)} ${MONTHS[mo]}, ${y}` : `${MONTHS[mo]} ${d}, ${y}`;
}

const nameOf = (f) => String(f?.name || '').trim();
const shortOf = (f) => String(f?.acronym || f?.name || '').trim();

/** The bidder as the letter names it: the firm alone, or "A – B – C JV". */
export function bidderNames(firms = []) {
  const short = firms.map(shortOf).filter(Boolean);
  const long = firms.map(nameOf).filter(Boolean);
  const joint = firms.length > 1;
  return { joint, short: joint ? `${short.join(' – ')} JV` : short[0] || '', long: joint ? long.join(' and ') : long[0] || '', list: long };
}

const quoted = (t) => `“${[t.title, t.package_no || t.reference_no ? `(Package No.: ${t.package_no || t.reference_no})` : ''].filter(Boolean).join(' ')}”`;
const noticeLine = (t) => (letterDate(t.published_date) ? `, in accordance with the notice dated ${letterDate(t.published_date)}` : '');

const signatoryOf = (f) => `${f.signatory || 'the authorised signatory'}${f.designation ? `, ${f.designation}` : ''}`;

/** The people who authorise the firm's attorney on its power of attorney, when the firm has set them. */
export const grantorsOf = (f) => (Array.isArray(f?.poaGrantors) ? f.poaGrantors : []).filter(g => g && String(g.name || '').trim());
const joinList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0] || '');
const grantorsText = (f) => joinList(grantorsOf(f).map(g => `${g.name}${g.designation ? `, ${g.designation}` : ''}`));

/**
 * The default wording of one letter for one bidder: { subject, body }.
 * Paragraphs are split by a blank line; a line starting with "- " is a bullet.
 */
export function draftLetter(kind, tender = {}, firms = []) {
  const b = bidderNames(firms);
  const lead = firms[0] || {};
  const who = b.joint ? b.short : (b.short || 'the firm');
  const notice = noticeLine(tender);
  const t = quoted(tender);
  switch (kind) {
    case 'poa':
      if (b.joint) {
        return {
          subject: 'Power of Attorney (Jointly)',
          body: [
            `${firms.map(f => `${f.signatory || '[signatory]'}${f.designation ? `, ${f.designation}` : ''} of ${nameOf(f)}`).join('; ')}, hereinafter collectively referred to as “the Promoters” of the ${b.short}, do hereby nominate, appoint and constitute ${signatoryOf(lead)} of ${nameOf(lead)} as our true and lawful attorney and authorised representative.`,
            `The Attorney is hereby authorised, on behalf of the ${b.short}, to perform all necessary acts, deeds and things in connection with the submission of the Expression of Interest (EOI) for the assignment titled ${t}.`,
            `The Attorney is further authorised to sign, seal, submit and deliver the EOI documents and all related papers, correspondence, commitments and undertakings on behalf of the Joint Venture, and to represent the JV in all matters related thereto, in accordance with the Joint Venture Agreement executed among the parties.`,
            `- To make corrections, additions, alterations or deletions in the Expression of Interest wherever necessary.\n- To sign such other forms as are required to be filed.\n- To appoint any substitute in his or her place and to revoke the appointment at pleasure.\n- We agree to ratify all acts, deeds and things done by the Attorney on our behalf in pursuance of the present.`,
          ].join('\n\n'),
        };
      }
      if (grantorsOf(lead).length) {
        const many = grantorsOf(lead).length > 1;
        return {
          subject: 'Power of Attorney',
          body: [
            `${many ? 'We' : 'I'}, ${grantorsText(lead)} of ${nameOf(lead)}, hereby authorise ${signatoryOf(lead)} to represent and act on behalf of the company in all matters related to ${t}${notice}.`,
            `The attorney is authorised to sign and submit all necessary documents for the Expression of Interest, the Technical and Financial Proposal, and to execute the contract as per the ToR (if awarded), together with any other matter related to this assignment.`,
            `The specimen signature of the attorney is given hereunder. ${many ? 'We' : 'I'} confirm that all acts and documents executed by the attorney under this Power of Attorney shall be valid and binding on the company.`,
          ].join('\n\n'),
        };
      }
      {
        const rep = lead.signatory || 'the authorised signatory';
        return {
          subject: 'Power of Attorney',
          body: [
            `KNOW ALL PERSONS BY THESE PRESENTS that ${nameOf(lead)}, a company duly incorporated and registered under the prevailing laws of Nepal, having its registered office at ${lead.address || '[Registered Office Address]'}, hereinafter referred to as the “Company”, hereby nominates, constitutes and appoints ${rep} as its lawful and authorised representative and attorney for the purpose of participating in and undertaking all necessary activities related to the procurement process entitled ${t}${notice}.`,
            `The Company hereby grants ${rep} the full authority and power to act on behalf of the Company in connection with the aforementioned tender and assignment, including, but not limited to, the following:`,
            `1. Preparation and Submission of Documents: To prepare, compile, sign, submit and deliver tender documents, proposals, applications, declarations, forms, supporting documents and other materials required for participation in the procurement process.`,
            `2. Official Correspondence and Communication: To communicate, correspond and liaise with the concerned procuring entity, government authorities, institutions and other relevant stakeholders regarding all matters relating to the tender and assignment.`,
            `3. Execution of Documents: To sign and execute letters, declarations, undertakings, clarifications, agreements, contracts and other official documents necessary or incidental to the tendering process and the subsequent implementation of the assignment, where applicable.`,
            `4. Representation and Clarifications: To represent the Company before the concerned authority, attend meetings, respond to queries, provide explanations, submit clarifications and undertake other procedural actions as may be required in connection with the tender.`,
            `5. Other Necessary Acts: To perform all other lawful acts, deeds and activities reasonably necessary or incidental to effectively represent the Company and fulfil the requirements of the aforementioned procurement process.`,
            `The Company hereby agrees to recognise, accept, ratify and confirm all lawful acts, deeds, matters and documents performed, signed or executed by the said authorised representative within the scope of authority granted under this Power of Attorney, as valid and binding upon the Company as if the same had been performed or executed directly by the Company itself.`,
            `This Power of Attorney shall become effective upon its due execution by the authorised signatory of the Company, together with the Company’s official seal, and shall remain valid for the purpose stated herein unless otherwise revoked in writing by the Company.`,
            `IN WITNESS WHEREOF, the Company has caused this Power of Attorney to be executed by its duly authorised representative on the date written above.`,
            `ACCEPTANCE BY THE ATTORNEY: I, ${rep}, hereby acknowledge and accept the authority and responsibilities entrusted to me under this Power of Attorney and undertake to act within the scope of authority granted herein.`,
          ].join('\n\n'),
        };
      }
    case 'sdBlacklist':
      return {
        subject: 'Self-Declaration for Not Blacklisted',
        body: [
          `We undersigned, on behalf of ${who}, declare that we are legally eligible to participate in the procurement process of the consultancy service ${t}${notice}.`,
          `- We hereby declare that our company is not disqualified from taking part in the procurement proceedings, has no conflict of interest in the proposed procurement, has not been punished, and has not been blacklisted or declared ineligible by any concerned agency of the Government of Nepal.\n- We also declare that our firm has not been blacklisted and that no corruption case has been filed in court against the natural person or Board of Directors of the firm, and that our firm is not involved in any fraudulent practice to date.\n- We commit to adhere to the anti-corruption policy applicable to procurement and implementation of consulting services, and to refrain from corrupt and fraudulent practices that are not acceptable in the profession.\n- We commit to abide by the requirement of the Government of Nepal to observe the highest level of ethics.`,
        ].join('\n\n'),
      };
    case 'sdConflict':
      return {
        subject: 'Self-Declaration for Non Conflict of Interest',
        body: [
          `On behalf of ${who}, we respectfully submit this self-declaration to confirm our commitment to maintaining the highest standards of integrity, transparency and regulatory compliance for the ${t}${notice}.`,
          `- Non-conflict of interest: ${who} declares that there are no conflicts of interest related to our work with ${clientNameLines(tender.client_name_lines).join(', ') || tender.client_full_name || 'the Client'} or its associated projects. We are dedicated to impartiality in all professional engagements.\n- Absence from suspension or sanction lists: neither ${who}, nor any member of our executive team or relevant stakeholders, is included on any national or international suspension, sanction or debarment list.`,
          `We affirm that the statements made in this declaration are true and accurate to the best of our knowledge, and will provide any additional information necessary to support this declaration if required.`,
        ].join('\n\n'),
      };
    case 'sdTor':
      return {
        subject: 'Self-Declaration of Understanding of Terms of Reference (ToR) for EOI Submission',
        body: [
          `With reference to the call for Expression of Interest for ${t}${notice}, we undersigned, on behalf of ${who}, hereby confirm our understanding and acceptance of the Terms of Reference (ToR) as outlined.`,
          `With our experience in technical and vocational training, we are fully prepared to meet the requirements set out in the ToR, ensuring a high standard of training and effective results. We pledge to uphold all guidelines, timelines and quality standards established.`,
          `We look forward to contributing meaningfully to this initiative and appreciate the opportunity to submit our EOI.`,
        ].join('\n\n'),
      };
    case 'conduct':
      return {
        subject: 'Adherence to Code of Ethics and Anti-Corruption Policy',
        body: [
          `We hereby declare that our ${b.joint ? 'firm' : 'firm'} ${who} commits to the Code of Ethics and adherence to the Anti-Corruption Policy as below, for the consultancy services ${t}${notice}.`,
          `COMMITMENT TO THE CODE OF ETHICS\nWe declare our full commitment to abide by the professional Code of Ethics appropriate to consulting practice. In particular we assure you that we shall:\n- Provide professional services with the highest level of competence, integrity and dedication for the satisfaction of the Client;\n- Maintain ethical standards throughout the procurement and implementation process in line with professional consulting practice; and\n- Comply with the ethical requirements of the Government of Nepal and of the development partners.`,
          `COMMITMENT TO ADHERENCE TO THE ANTI-CORRUPTION POLICY\nWe commit to adhere to the anti-corruption policy appropriate to consulting practice. In particular we assure you that we shall:\n- Adhere to the anti-corruption policies of the Government of Nepal in relation to procurement and implementation of the consulting services; and\n- Refrain from corrupt and fraudulent practices that are not acceptable to the profession.`,
          `MECHANISM TO MONITOR ADHERENCE TO THE POLICIES\nTo ensure compliance with these commitments, we shall:\n- Uphold professionalism, impartiality, integrity and transparency in all activities;\n- Avoid conflicts of interest and maintain independent judgement;\n- Respect the reputation and professional standing of others;\n- Ensure accountability, confidentiality and due diligence in service delivery; and\n- Cooperate fully with any authorised investigation or review related to contract administration.`,
          `We hereby confirm our full commitment to the above principles and responsibilities.`,
        ].join('\n\n'),
      };
    default:
      return { subject: '', body: '' };
  }
}

/** The people who sign: one per firm, each on behalf of their own firm. */
export function signersOf(kind, firms = []) {
  // With authorising people set, they sign the single firm's POA (the stamp on the first), the attorney giving a specimen above.
  const gs = kind === 'poa' && firms.length === 1 ? grantorsOf(firms[0]) : [];
  if (gs.length) return gs.map((g, i) => ({ firm: nameOf(firms[0]), name: g.name, designation: g.designation || '', sign: null, stamp: i === 0 ? firms[0].stamp || null : null }));
  const all = firms.map(f => ({ firm: nameOf(f), name: f.signatory || '', designation: f.designation || '', sign: f.sign || null, stamp: f.stamp || null }));
  // A power of attorney carries two signatures: the company's, and the attorney's acceptance. With one person
  // behind both they are the same person, shown in each place. (Joint letters carry every partner already.)
  if (kind === 'poa' && firms.length === 1) {
    const f = firms[0];
    return [...all, { label: 'Accepted by the attorney', firm: '', name: f.signatory || '', designation: f.designation || '', sign: f.sign || null, stamp: null }];
  }
  return all;
}

/** The attorney's specimen signature block on a power of attorney with authorising people; null otherwise. */
export function specimenOf(kind, firms = []) {
  if (kind !== 'poa' || firms.length !== 1 || !grantorsOf(firms[0]).length) return null;
  const f = firms[0];
  return { name: f.signatory || '', designation: f.designation || '', sign: f.sign || null };
}

const clean = (v) => String(v || '').trim();
/** The recipient as three editable parts: who, which office, and where. */
export function addresseeParts(tender = {}) {
  return [clean(tender.letter_to_title) || 'The Project Director',
    [tender.letter_top_1, tender.letter_top_2,
      clean(tender.letter_to_office) || clientNameLines(tender.client_name_lines).join('\n') || clean(tender.client_full_name) || clean(tender.client_name_manual),
      tender.letter_bottom_1, tender.letter_bottom_2].map(clean).filter(Boolean).join('\n'),
    clean(tender.office_address)];
}
/** The recipient block, lines in order. A letter may carry its own (`to`), which replaces the notice's. */
export function addressee(tender = {}, own = null) {
  const mine = Array.isArray(own) ? own.map(clean).filter(Boolean) : [];
  // A part may hold several lines (the client's name), each printed on its own.
  return (mine.length ? mine : addresseeParts(tender)).flatMap(p => p.split('\n')).map(clean).filter(Boolean);
}
/** The signers with any names or designations typed for this letter laid over them, by position. */
export function withSignerEdits(signers = [], edits = null) {
  if (!Array.isArray(edits)) return signers;
  return signers.map((s, i) => ({ ...s,
    firm: edits[i] && edits[i].firm !== undefined && edits[i].firm !== null ? String(edits[i].firm) : s.firm,
    align: edits[i] && ['left', 'center', 'right'].includes(edits[i].align) ? edits[i].align : s.align,
    name: edits[i] && edits[i].name !== undefined && edits[i].name !== null ? String(edits[i].name) : s.name,
    designation: edits[i] && edits[i].designation !== undefined && edits[i].designation !== null ? String(edits[i].designation) : s.designation }));
}

/** The text split into things a document draws: paragraphs and bullet lists. */
export function parseBody(body) {
  return String(body || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => {
    const lines = p.split('\n').map(l => l.trim()).filter(Boolean);
    const heading = lines.length > 1 && lines[0] === lines[0].toUpperCase() && /[A-Z]/.test(lines[0]) ? lines.shift() : '';
    const head = lines.filter(l => !l.startsWith('- ')).join(' ');
    const bullets = lines.filter(l => l.startsWith('- ')).map(l => l.slice(2));
    return { heading, head, bullets };
  });
}

/** Letters that apply to a bidder: the joint POA only for a JV; an internal POA once per firm for a JV. */
export function lettersFor(forms = [], firms = []) {
  const on = (key) => forms.some(f => f.form_key === key && f.enabled !== false);
  const out = [];
  if (on('attorney')) out.push('poa');
  if (on('declaration')) out.push('sdBlacklist', 'sdConflict', 'sdTor');
  if (on('conduct')) out.push('conduct');
  return firms.length ? out : [];
}

/* ── A firm's own saved wording ─────────────────────────────────────────── */

const keyOf = (kind, firms) => (kind === 'poa' && firms.length > 1 ? `${kind}:jv` : kind);

/** The values a saved wording stands in for: {who}, {tender} and {notice}. */
function fills(tender, firms) {
  const b = bidderNames(firms);
  return { who: b.joint ? b.short : (b.short || 'the firm'), tender: quoted(tender), notice: noticeLine(tender),
    attorney: signatoryOf(firms[0] || {}), grantors: grantorsText(firms[0] || {}) };
}

/** Wording turned into a reusable form: this bidder's name, notice and date become fill-ins. */
export function templatize(text, tender, firms) {
  const v = fills(tender, firms);
  let out = String(text || '');
  for (const k of ['grantors', 'attorney', 'tender', 'notice', 'who']) if (v[k]) out = out.split(v[k]).join(`{${k}}`);
  return out;
}

/** The same, for wording that is HTML: a value is found as written and as escaped text. */
export function templatizeHtml(html, tender, firms) {
  const v = fills(tender, firms);
  const e = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let out = String(html || '');
  for (const k of ['grantors', 'attorney', 'tender', 'notice', 'who']) if (v[k]) out = out.split(v[k]).join(`{${k}}`).split(e(v[k])).join(`{${k}}`);
  return out;
}

/** A saved wording with its fill-ins replaced for this bidder. */
export function fillTemplate(text, tender, firms) {
  const v = fills(tender, firms);
  return String(text || '').replace(/\{(who|tender|notice|attorney|grantors)\}/g, (_, k) => v[k]);
}

/** The letter for a bidder: the lead firm's saved wording if it has one, else the standard draft. */
export function letterFor(kind, tender = {}, firms = []) {
  const saved = firms[0]?.letterTemplates?.[keyOf(kind, firms)];
  if (saved?.body) return { subject: fillTemplate(saved.subject, tender, firms), body: fillTemplate(saved.body, tender, firms), fromFirm: true };
  return draftLetter(kind, tender, firms);
}
export const templateKey = keyOf;
