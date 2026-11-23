import { describe, expect, it } from 'vitest';
import { createTtlCache } from './ttl-cache';

describe('createTtlCache', () => {
  it('returns a value until it expires', () => {
    let t = 0;
    const cache = createTtlCache<number>(100, 10, () => t);
    cache.set('a', 1);
    t = 99;
    expect(cache.get('a')).toBe(1);
    t = 100;
    expect(cache.get('a')).toBeUndefined();
  });

  it('evicts the oldest entry past the size limit', () => {
    const cache = createTtlCache<number>(100, 2, () => 0);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    expect([cache.get('a'), cache.get('b'), cache.get('c')]).toEqual([undefined, 2, 3]);
  });
});
