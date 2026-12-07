import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const cache = createRequire(import.meta.url)('../backend/lib/peopleCache.js');

describe('pool list cache (server)', () => {
  it('serves what was stored until a write clears it', () => {
    cache.clear();
    cache.set('k', [1], cache.stamp());
    expect(cache.get('k')).toEqual([1]);
    cache.clear();
    expect(cache.get('k')).toBeNull();
  });

  it('drops rows computed before a write that landed while they were being worked out', () => {
    cache.clear();
    const stamp = cache.stamp();
    cache.clear();                // a write happens mid-query
    cache.set('k', ['stale'], stamp);
    expect(cache.get('k')).toBeNull();
  });
});
