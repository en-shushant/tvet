/** pressable(): a non-button element that keyboard users can operate. */
import { describe, it, expect, vi } from 'vitest';
import { pressable } from '../src/utils/a11y.js';

const key = (props, k, target = 'self') => {
  const self = {};
  const e = { key: k, target: target === 'self' ? self : {}, currentTarget: self, preventDefault: vi.fn() };
  props.onKeyDown(e);
  return e;
};

describe('pressable', () => {
  it('is focusable and announced as a button (or the role asked for)', () => {
    expect(pressable(() => {})).toMatchObject({ role: 'button', tabIndex: 0 });
    expect(pressable(() => {}, 'link').role).toBe('link');
  });
  it('activates on Enter and Space, and stops Space scrolling the page', () => {
    const fn = vi.fn(); const p = pressable(fn);
    expect(key(p, 'Enter').preventDefault).toHaveBeenCalled();
    key(p, ' ');
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it('ignores other keys and keys pressed inside a control within the row', () => {
    const fn = vi.fn(); const p = pressable(fn);
    key(p, 'a'); key(p, 'Enter', 'child');
    expect(fn).not.toHaveBeenCalled();
  });
  it('still activates on click', () => {
    const fn = vi.fn(); pressable(fn).onClick(); expect(fn).toHaveBeenCalled();
  });
});
