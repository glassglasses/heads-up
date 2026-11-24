import { describe, expect, it } from 'vitest';
import { formatAlert } from './format.ts';

describe('formatAlert', () => {
  it('shows the asset, the move and both prices, with a falling move signed', () => {
    const screen = formatAlert({
      pair: 'BTCUSDT',
      symbol: 'BTC',
      name: 'Bitcoin',
      base: 70000,
      price: 67550,
      movePercent: -3.5,
    });
    expect(screen.body.split('\n')).toEqual([
      'BTC  Bitcoin',
      '-3.50% since the alert',
      '70,000 -> 67,550 USD',
    ]);
  });
});
