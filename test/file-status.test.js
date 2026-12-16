import { describe, it, expect } from 'vitest';
import { fileStatus, endsBeforeDeadline, expiryText } from '../src/utils/fileStatus.js';

const ad = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

describe('file status from the end date', () => {
  it('has no status without a readable date', () => { expect(fileStatus('')).toBeNull(); expect(fileStatus('soon')).toBeNull(); });
  it('is expired, expiring or ready', () => {
    expect(fileStatus(ad(-3))).toBe('expired');
    expect(fileStatus(ad(20))).toBe('expiring');
    expect(fileStatus(ad(400))).toBe('ready');
    expect(fileStatus(ad(70), 90)).toBe('expiring');
  });
  it('flags a valid file that ends before the deadline', () => {
    expect(endsBeforeDeadline(ad(10), ad(30))).toBe(true);
    expect(endsBeforeDeadline(ad(40), ad(30))).toBe(false);
    expect(endsBeforeDeadline(ad(-5), ad(30))).toBe(false);
    expect(endsBeforeDeadline(ad(10), 'to be announced')).toBe(false);
  });
  it('says it in words', () => { expect(expiryText(ad(5))).toBe('ends in 5 days'); expect(expiryText(ad(-1))).toBe('ended 1 day ago'); });
});
