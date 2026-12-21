/**
 * Rules for the plain entry fields (PAN, email, phone, counts), kept in one place so every form says the same thing.
 * Each *Problem returns '' when the value is empty or fine, otherwise a sentence for under the box.
 */

/** Digits only, at most `max`. */
export const maskDigits = (raw, max = 20) => String(raw || '').replace(/\D/g, '').slice(0, max);

export function panProblem(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  return /^\d{9}$/.test(s) ? '' : 'A PAN or VAT number is exactly 9 digits.';
}

export function emailProblem(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(s) ? '' : 'Enter an email like name@example.com.';
}

/** Several numbers may be given ("01-4412345, 01-4412346"); each needs 6 to 15 digits. */
export function phoneProblem(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (!/^[\d\s+()\-.,/]+$/.test(s)) return 'A phone number has digits only (spaces, +, - and brackets are fine).';
  const bad = s.split(/[,/]/).map(x => x.replace(/\D/g, '')).filter(Boolean).some(d => d.length < 6 || d.length > 15);
  return bad ? 'A phone number has 6 to 15 digits.' : '';
}

/** Mobile numbers in Nepal: 10 digits starting with 9 (a +977 prefix is fine). */
export function mobileProblem(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (!/^[\d\s+()\-.,/]+$/.test(s)) return 'A mobile number has digits only.';
  const bad = s.split(/[,/]/).map(x => x.replace(/\D/g, '').replace(/^977/, '')).filter(Boolean).some(d => !/^9\d{9}$/.test(d));
  return bad ? 'A mobile number is 10 digits starting with 9, like 9841234567.' : '';
}

/** The first problem among [label, problem] pairs, as "Label: problem", or ''. */
export const firstProblem = (pairs) => {
  for (const [label, p] of pairs) if (p) return `${label}: ${p}`;
  return '';
};

/** Props that show a problem on an md text field or a plain input. */
export const problemProps = (problem) => ({ error: !!problem, 'error-text': problem || '', 'aria-invalid': !!problem || undefined });

/** A time of day: "12:00", "1:30 PM", "5 pm". */
export function timeProblem(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?$/i);
  if (!m) return 'Write the time like 12:00 or 5 pm.';
  const h = Number(m[1]), min = Number(m[2] || 0);
  return (m[3] ? h < 1 || h > 12 : h > 23) || min > 59 ? 'That time does not exist.' : '';
}
