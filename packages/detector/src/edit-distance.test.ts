import { describe, expect, it } from 'vitest';
import { withinOneEdit } from './edit-distance.ts';

describe('withinOneEdit', () => {
  it.each([
    ['solana', 'solana', true],
    ['solana', 'solona', true],
    ['hyperliquid', 'hyperliqid', true],
    ['ethereum', 'etherium', true],
    ['cardano', 'cardanos', true],
    ['chainlink', 'chainlnk', true],
    ['solana', 'salona', false],
    ['bitcoin', 'bitcon', true],
    ['bitcoin', 'bit', false],
    ['litecoin', 'lightcoin', false],
  ])('%s vs %s is %s', (a, b, expected) => {
    expect(withinOneEdit(a, b)).toBe(expected);
  });
});
