/**
 * Props that make a non-button element act like one for keyboard and screen-reader users:
 * focusable, announced as a button, and activated by Enter or Space as well as a click.
 * Prefer a real <button> where the markup allows; this is for rows and chips that cannot be one.
 *
 *   <div {...pressable(() => open(item))}>
 */
export function pressable(onActivate, role = 'button') {
  return {
    role,
    tabIndex: 0,
    onClick: onActivate,
    onKeyDown: (e) => {
      if (e.target !== e.currentTarget) return;           // a key pressed inside a control within the row is that control's
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onActivate(e); }
    },
  };
}
