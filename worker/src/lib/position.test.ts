import { describe, expect, it } from 'vitest';
import { baseAssetOf, positionFromTrades, type Trade } from './position';

const buy = (qty: number, quoteQty: number, time: number, fee: Partial<Trade> = {}): Trade => ({
  id: time,
  qty,
  quoteQty,
  commission: 0,
  commissionAsset: 'BNB',
  isBuyer: true,
  time,
  ...fee,
});

const sell = (qty: number, time: number): Trade => ({ ...buy(qty, 0, time), isBuyer: false });

describe('positionFromTrades', () => {
  it('averages the cost of several buys', () => {
    const trades = [buy(1, 100, 1), buy(1, 200, 2)];
    expect(positionFromTrades(trades, 'SOL', 10)).toEqual({ qty: 2, avgPrice: 150 });
  });

  it('keeps the average cost after a partial sell', () => {
    const trades = [buy(2, 300, 1), sell(1, 2)];
    expect(positionFromTrades(trades, 'SOL', 10)).toEqual({ qty: 1, avgPrice: 150 });
  });

  it('applies trades in time order whatever order Binance returns', () => {
    const trades = [sell(1, 3), buy(1, 100, 1), buy(1, 300, 2)];
    expect(positionFromTrades(trades, 'SOL', 10)).toEqual({ qty: 1, avgPrice: 200 });
  });

  it('orders trades of the same millisecond by id', () => {
    const trades = [
      { ...sell(1, 5), id: 2 },
      { ...buy(1, 100, 5), id: 1 },
    ];
    expect(positionFromTrades(trades, 'SOL', 10)).toBeNull();
  });

  it('counts a fee paid in the base asset as a smaller quantity', () => {
    const trades = [buy(1, 100, 1, { commission: 0.001, commissionAsset: 'SOL' })];
    expect(positionFromTrades(trades, 'SOL', 10)?.qty).toBeCloseTo(0.999);
  });

  it('counts a fee paid in USDT as extra cost', () => {
    const trades = [buy(1, 100, 1, { commission: 0.1, commissionAsset: 'USDT' })];
    expect(positionFromTrades(trades, 'SOL', 10)?.avgPrice).toBeCloseTo(100.1);
  });

  it('caps the quantity at the current balance after a testnet reset', () => {
    expect(positionFromTrades([buy(2, 200, 1)], 'SOL', 0.5)).toEqual({ qty: 0.5, avgPrice: 100 });
  });

  it('reports no position when everything was sold', () => {
    expect(positionFromTrades([buy(1, 100, 1), sell(1, 2)], 'SOL', 10)).toBeNull();
  });

  it('ignores a sell of coins that were not bought through trades', () => {
    expect(positionFromTrades([sell(1, 1), buy(1, 100, 2)], 'SOL', 10)).toEqual({
      qty: 1,
      avgPrice: 100,
    });
  });

  it('reports no position without trades, even with a gifted balance', () => {
    expect(positionFromTrades([], 'BTC', 1)).toBeNull();
  });
});

describe('baseAssetOf', () => {
  it.each([
    ['SOLUSDT', 'SOL'],
    ['NVDABUSDT', 'NVDAB'],
  ])('reads %s as %s', (pair, base) => {
    expect(baseAssetOf(pair)).toBe(base);
  });
});
