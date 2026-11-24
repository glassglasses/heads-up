import { describe, expect, it } from 'vitest';
import { MAX_ALERTS, createAlertWatcher, type AlertHit } from './watcher.ts';

const sol = { pair: 'SOLUSDT', symbol: 'SOL', name: 'Solana' };

function setup(prices: Record<string, number>) {
  const hits: AlertHit[] = [];
  const changes: string[][] = [];
  const errors: string[] = [];
  const watcher = createAlertWatcher({
    getQuote: (pair) => {
      const price = prices[pair];
      return price === undefined
        ? Promise.reject(new Error('no quote'))
        : Promise.resolve({ price, changePercent: 0 });
    },
    onTrigger: (hit) => hits.push(hit),
    onChange: (pairs) => changes.push([...pairs]),
    onError: (err) => errors.push(err.message),
  });
  return { watcher, hits, changes, errors };
}

describe('createAlertWatcher', () => {
  it('fires once when the price moves 3% from where the alert was set', async () => {
    const prices: Record<string, number> = { SOLUSDT: 100 };
    const { watcher, hits } = setup(prices);
    await watcher.arm(sol);
    prices.SOLUSDT = 102;
    await watcher.check();
    prices.SOLUSDT = 96.9;
    await watcher.check();
    await watcher.check();
    expect(hits.map((h) => [h.base, h.price, Number(h.movePercent.toFixed(1))])).toEqual([
      [100, 96.9, -3.1],
    ]);
  });

  it('reports the armed pairs and drops a fired or disarmed alert', async () => {
    const prices: Record<string, number> = { SOLUSDT: 100, BTCUSDT: 50 };
    const { watcher, changes } = setup(prices);
    await watcher.arm(sol);
    await watcher.arm({ pair: 'BTCUSDT', symbol: 'BTC', name: 'Bitcoin' });
    watcher.disarm('BTCUSDT');
    prices.SOLUSDT = 104;
    await watcher.check();
    expect(changes).toEqual([['SOLUSDT'], ['SOLUSDT', 'BTCUSDT'], ['SOLUSDT'], []]);
  });

  it('limits how many alerts run at once', async () => {
    const prices: Record<string, number> = {};
    for (let i = 0; i <= MAX_ALERTS; i++) prices[`A${String(i)}USDT`] = 1;
    const { watcher } = setup(prices);
    for (let i = 0; i < MAX_ALERTS; i++) {
      await watcher.arm({ pair: `A${String(i)}USDT`, symbol: 'A', name: 'A' });
    }
    await expect(
      watcher.arm({ pair: `A${String(MAX_ALERTS)}USDT`, symbol: 'A', name: 'A' }),
    ).rejects.toThrow('at most');
  });

  it('keeps checking the other alerts when one quote fails', async () => {
    const prices: Record<string, number> = { SOLUSDT: 100, BTCUSDT: 50 };
    const { watcher, hits, errors } = setup(prices);
    await watcher.arm({ pair: 'BTCUSDT', symbol: 'BTC', name: 'Bitcoin' });
    await watcher.arm(sol);
    delete prices.BTCUSDT;
    prices.SOLUSDT = 110;
    await watcher.check();
    expect([errors, hits.map((h) => h.symbol)]).toEqual([['no quote'], ['SOL']]);
  });

  it('ignores a quote without a usable price instead of firing', async () => {
    const prices: Record<string, number> = { SOLUSDT: 100 };
    const { watcher, hits } = setup(prices);
    await watcher.arm(sol);
    prices.SOLUSDT = Number.NaN;
    await watcher.check();
    expect(hits).toEqual([]);
  });
});
