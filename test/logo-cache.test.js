import { describe, it, expect, vi, beforeEach } from 'vitest';
import { preloadLogos } from '../src/utils/logoCache.js';

describe('logo cache', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  it('only caches web addresses: an embedded (data:) logo, however large, never goes through the Cache API', async () => {
    const match = vi.fn(async () => undefined); const put = vi.fn();
    const open = vi.fn(async () => ({ match, put }));
    Object.defineProperty(window, 'caches', { value: { open }, configurable: true });
    const big = 'data:image/png;base64,' + 'A'.repeat(3_000_000);
    preloadLogos([big, 'data:image/png;base64,AAAA', null, 'blob:https://x/1']);
    await vi.runAllTimersAsync();
    expect(open).not.toHaveBeenCalled();
    delete window.caches;
  });
});
