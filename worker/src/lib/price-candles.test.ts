import { describe, expect, it } from 'vitest';
import { candlesOf } from './price-candles';

describe('candlesOf', () => {
  const history = [
    { t: 40, p: 0.65 },
    { t: 0, p: 0.5 },
    { t: 10, p: 0.6 },
    { t: 20, p: 0.4 },
    { t: 30, p: 0.7 },
  ];

  it('splits the history into equal spans of open, high, low and close', () => {
    expect(candlesOf(history, 2)?.candles).toEqual([
      [0.5, 0.6, 0.5, 0.6],
      [0.4, 0.7, 0.4, 0.65],
    ]);
  });

  it('keeps a span without a trade flat at the last price', () => {
    const gap = [
      { t: 0, p: 0.5 },
      { t: 1, p: 0.55 },
      { t: 90, p: 0.7 },
    ];
    expect(candlesOf(gap, 3)?.candles).toEqual([
      [0.5, 0.55, 0.5, 0.55],
      [0.55, 0.55, 0.55, 0.55],
      [0.7, 0.7, 0.7, 0.7],
    ]);
  });

  it('says how many hours the candles cover', () => {
    const twoDays = [
      { t: 1_000, p: 0.5 },
      { t: 1_000 + 48 * 3_600, p: 0.6 },
    ];
    expect(candlesOf(twoDays)?.hours).toBe(48);
  });

  it.each([
    ['nothing', undefined],
    ['one point', [{ t: 0, p: 0.5 }]],
    [
      'prices outside 0..1',
      [
        { t: 0, p: 0 },
        { t: 10, p: 1.2 },
        { t: 20, p: 0.5 },
      ],
    ],
    [
      'points at one instant',
      [
        { t: 5, p: 0.5 },
        { t: 5, p: 0.6 },
      ],
    ],
  ])('gives no candles for %s', (_case, points) => {
    expect(candlesOf(points)).toBeNull();
  });
});
