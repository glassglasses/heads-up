import { describe, expect, it } from 'vitest';
import {
  cloidOf,
  formatPerpPrice,
  formatSize,
  orderAction,
  signTestnetAction,
} from './hyperliquid';

// Vector from the official Python SDK, tests/signing_test.py,
// test_l1_action_signing_order_matches (testnet signature).
const SDK_TEST_KEY = '0x0123456789012345678901234567890123456789012345678901234567890123';

describe('signTestnetAction', () => {
  it('matches the official SDK signature for a testnet order', async () => {
    const action = orderAction({
      a: 1,
      b: true,
      p: '100',
      s: '100',
      r: false,
      t: { limit: { tif: 'Gtc' } },
    });
    expect(await signTestnetAction(SDK_TEST_KEY, action, 0)).toEqual({
      r: '0x82b2ba28e76b3d761093aaded1b1cdad4960b3af30212b343fb2e6cdfa4e3d54',
      s: '0x6b53878fc99d26047f4d7e8c90eb98955a109f44209163f52d8dc4278cbbd9f5',
      v: 27,
    });
  });

  it('matches the official SDK signature for a testnet order with a cloid', async () => {
    const action = orderAction({
      a: 1,
      b: true,
      p: '100',
      s: '100',
      r: false,
      t: { limit: { tif: 'Gtc' } },
      c: '0x00000000000000000000000000000001',
    });
    expect(await signTestnetAction(SDK_TEST_KEY, action, 0)).toEqual({
      r: '0xeba0664bed2676fc4e5a743bf89e5c7501aa6d870bdb9446e122c9466c5cd16d',
      s: '0x7f3e74825c9114bc59086f1eebea2928c190fdfbfde144827cb02b85bbe90988',
      v: 28,
    });
  });
});

describe('formatPerpPrice', () => {
  it.each([
    [1234.56, 0, '1234.6'],
    [0.0012345, 0, '0.001234'],
    [123456.7, 0, '123457'],
    [187.4123, 2, '187.41'],
    [3.123456, 5, '3.1'],
  ])('formats %d with szDecimals %d as %s', (price, szDecimals, expected) => {
    expect(formatPerpPrice(price, szDecimals)).toBe(expected);
  });

  it('refuses a price that rounds to zero', () => {
    expect(formatPerpPrice(0.0000001, 2)).toBeNull();
  });
});

describe('formatSize', () => {
  it('rounds down to the lot size and drops trailing zeros', () => {
    expect([formatSize(0.26789, 2), formatSize(1.5, 3), formatSize(0.0004, 3)]).toEqual([
      '0.26',
      '1.5',
      null,
    ]);
  });
});

describe('cloidOf', () => {
  it('gives a stable 128-bit hex id', async () => {
    const a = await cloidOf('card1-1');
    expect([a, a === (await cloidOf('card1-1')), a === (await cloidOf('card1-2'))]).toEqual([
      expect.stringMatching(/^0x[0-9a-f]{32}$/),
      true,
      false,
    ]);
  });
});
