'use strict';

/**
 * Checks every write request for dates and a few plain fields that are clearly wrong, whichever screen sent it,
 * so a mistake such as the year 208102 cannot reach the database from a form, a script or the agent API.
 *
 * Deliberately lenient: text that is not shaped like a date (free wording such as "Baisakh 2081") passes, as do
 * dates followed by a time ("17-03-2026 12:00"). Only a number-and-separator date that cannot be real is refused:
 * a year that is not four digits, a month beyond 12, a day beyond 32.
 */

const DATE_KEY = /(date|due|until|deadline)$/i;
const THREE = /^\s*(\d+)[-/.](\d+)[-/.](\d+)(?![\d])/;

/** Why a date-shaped value cannot be right, or '' when it can be (or is not date-shaped at all). */
function dateProblem(v) {
  if (typeof v !== 'string') return '';
  const m = THREE.exec(v);
  if (!m) return '';
  const [a, b, c] = [m[1], m[2], m[3]];
  const yearFirst = a.length > 2;
  const year = yearFirst ? a : c, month = +b, day = +(yearFirst ? c : a);
  if (year.length !== 4) return 'the year must be exactly four digits';
  if (month < 1 || month > 12) return 'the month must be between 01 and 12';
  if (day < 1 || day > 32) return 'the day must be between 01 and 32';
  return '';
}

const EMAIL_KEY = /^(email|client_email)$/i;
const emailProblem = (v) => (typeof v === 'string' && v.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? 'is not a valid email address' : '');

/** The first problem found anywhere in a request body, as a sentence, or ''. */
function bodyProblem(body, depth = 0, path = '') {
  if (!body || typeof body !== 'object' || depth > 4) return '';
  if (Array.isArray(body)) {
    for (const [i, x] of body.entries()) { const p = bodyProblem(x, depth + 1, path); if (p) return p; void i; }
    return '';
  }
  for (const [k, v] of Object.entries(body)) {
    if (typeof v === 'string') {
      if (DATE_KEY.test(k)) { const p = dateProblem(v); if (p) return `${k.replace(/_/g, ' ')} "${v.slice(0, 24)}": ${p}.`; }
      else if (EMAIL_KEY.test(k)) { const p = emailProblem(v); if (p) return `${k.replace(/_/g, ' ')} "${v.slice(0, 40)}" ${p}.`; }
    } else if (v && typeof v === 'object') {
      const p = bodyProblem(v, depth + 1, path ? `${path}.${k}` : k); if (p) return p;
    }
  }
  return '';
}

/** A Fastify preValidation hook: 400 for the first impossible date or malformed email in a POST, PUT or PATCH body. */
function validateWrites() {
  return async (request, reply) => {
    if (!['POST', 'PUT', 'PATCH'].includes(request.method)) return;
    const p = bodyProblem(request.body);
    if (p) return reply.code(400).send({ error: `Check the entry: ${p}` });
  };
}

module.exports = { dateProblem, bodyProblem, validateWrites };
