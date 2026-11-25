import { describe, expect, it } from 'vitest';
import { createMemoryOrderStore, type OrderRecord } from './order-store';

const pending: OrderRecord = { state: 'pending', sentAt: 0, pair: 'SOLUSDT' };
const failed: OrderRecord = { state: 'failed', reason: 'refused' };

describe('createMemoryOrderStore', () => {
  it('returns the latest record put for an id', async () => {
    const store = createMemoryOrderStore();
    await store.put('a', pending);
    await store.put('a', failed);
    expect(await store.get('a')).toEqual(failed);
  });

  it('drops the least recently written record past 1000 ids', async () => {
    const store = createMemoryOrderStore();
    for (let i = 0; i < 1_000; i++) await store.put(`id-${i}`, pending);
    await store.put('id-0', failed);
    await store.put('id-1000', pending);
    expect([await store.get('id-0'), await store.get('id-1'), await store.get('id-1000')]).toEqual([
      failed,
      undefined,
      pending,
    ]);
  });
});
