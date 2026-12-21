import { useEffect, useState } from 'react';
import { maskAdDate, normaliseAdDate, isRealAdDate, adDateProblem, adDateInput } from '../../utils/dateInput.js';

/**
 * An AD date box (YYYY-MM-DD) for places where the date is used as soon as it changes. Hyphens go in as you type and
 * the year stops at four digits. The parent only hears about a complete, real date or an empty box, never a half-typed
 * one, so a letter is not printed with "2026-0" on it. Leaving the box half-typed puts the last good date back.
 */
export default function AdDateBox({ value, onChange, className = 'tw-in', style, ariaLabel, disabled }) {
  const [text, setText] = useState(value || '');
  useEffect(() => { if ((value || '') !== text && (!text || isRealAdDate(text) || !isRealAdDate(value || ''))) setText(value || ''); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const problem = adDateProblem(text);
  const type = (raw) => {
    const t = maskAdDate(raw);
    setText(t);
    if (!t) onChange(''); else if (isRealAdDate(t) && !adDateProblem(t)) onChange(t);
  };
  const leave = () => {
    const t = normaliseAdDate(text);
    if (t !== text) setText(t);
    if (isRealAdDate(t) && !adDateProblem(t)) onChange(t); else setText(value || '');
  };
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column' }}>
      <input className={className} style={{ width: 118, ...style }} disabled={disabled} aria-label={ariaLabel}
        {...adDateInput(text, type)} onBlur={leave} aria-invalid={!!problem || undefined} title={problem || undefined} />
      {problem && text.length >= 10 && <span role="alert" style={{ color: 'var(--error)', fontSize: 11 }}>{problem}</span>}
    </span>
  );
}
