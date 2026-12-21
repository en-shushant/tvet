import { bsDateProblem, adDateProblem, noticeDateProblem } from '../../utils/dateInput.js';

/** A red line under a plain date box when what is typed cannot be a real date. Nothing when empty or fine. */
export default function DateProblem({ value, kind = 'bs', style }) {
  const p = kind === 'ad' ? adDateProblem(value) : kind === 'notice' ? noticeDateProblem(value) : bsDateProblem(value);
  if (!p) return null;
  return <span role="alert" style={{ display: 'block', color: 'var(--error)', fontSize: 12, marginTop: 2, ...style }}>{p}</span>;
}
