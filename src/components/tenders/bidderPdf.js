import { api, normInst } from '../../utils/api.js';
import { urlToDataUrl } from '../../utils/neaLetter.js';
import { LETTER_KINDS, letterFor, lettersFor } from '../../utils/eoiLetters.js';
import { letterPrintHTML, printDocument } from '../../utils/eoiLettersPrint.js';

/**
 * The bidder's letters as print pages, from the wording approved for the bid (the firm's standard where a
 * letter was never edited), and the pieces for one PDF holding the letters and the CVs.
 */

/** The bidder's firms as the letters draw them: letterhead, signature, stamp, and the signatory set for this bid. */
export async function firmsForLetters(bidder, token) {
  const out = [];
  for (const f of bidder.firms || []) {
    let row = { id: f.institute_id, name: f.name, acronym: f.acronym };
    try {
      const r = normInst(await api('GET', `/institutes/${f.institute_id}`, null, token));
      const [letterhead, sign, stamp] = await Promise.all([urlToDataUrl(r.letterhead), urlToDataUrl(r.sign), urlToDataUrl(r.stamp)]);
      row = { id: f.institute_id, address: r.address, name: r.name || f.name, acronym: r.acronym || f.acronym, signatory: r.contactPerson, designation: r.contactDesignation,
        letterFormat: r.letterFormat, letterTemplates: r.letterTemplates, poaGrantors: r.poaGrantors, letterFont: r.letterFont, letterSize: r.letterSize,
        letterTopMargin: r.letterTopMargin, letterBottomPadding: r.letterBottomPadding, letterLrPadding: r.letterLrPadding, letterhead, sign, stamp };
    } catch { /* the letter is drawn without the firm's images */ }
    out.push(row);
  }
  const set = bidder.settings || {};
  if (out.length === 1) { if (set.signatory) out[0].signatory = set.signatory; if (set.designation) out[0].designation = set.designation; }
  return out;
}

/** One print section per letter this notice needs. */
export async function letterSections({ tender, bidder, forms, token }) {
  const firms = await firmsForLetters(bidder, token);
  const set = bidder.settings || {};
  const kinds = lettersFor(forms, firms);
  const date = set.letterDate || new Date().toISOString().slice(0, 10);
  const sections = kinds.map(kind => {
    const saved = set.letters?.[kind];
    const text = saved ? { subject: saved.subject, body: saved.body, to: saved.to, date: saved.date, signers: saved.signers } : letterFor(kind, tender, firms);
    return letterPrintHTML({ letter: { kind, ...text }, tender, firms, date, sign: true, stamp: true });
  });
  return { sections, kinds, names: kinds.map(k => LETTER_KINDS[k].name) };
}

export const lettersHTML = (sections, title) => printDocument(sections, title);

/**
 * Two print documents as one. The CV document's own page margin is kept; the letters sit on a named page with
 * no margin (they draw their own letterhead margins), so each prints as it does alone.
 */
export function combinePrint(docs, title = 'Bid documents') {
  const styles = [];
  const bodies = [];
  for (const [i, html] of docs.entries()) {
    const d = new DOMParser().parseFromString(html, 'text/html');
    d.querySelectorAll('style').forEach(s => {
      let css = s.textContent || '';
      // The letters' blanket "@page{margin:0}" would strip the CV margins; the letters get their own named page below.
      if (i > 0 || docs[0] === undefined) css = css.replace(/@page\s*\{[^}]*\}/g, '');
      styles.push(css);
    });
    bodies.push(`<div class="bundle-part"${i ? ' style="break-before:page"' : ''}>${d.body.innerHTML}</div>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>${String(title).replace(/[<&]/g, '')}</title><style>${styles.join('\n')}
@page bundle-letter{size:A4;margin:0}.lt{page:bundle-letter}</style></head><body>${bodies.join('')}</body></html>`;
}
