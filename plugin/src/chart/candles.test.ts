import { describe, expect, it } from 'vitest';
import { MIN_BODY_HEIGHT, candlesticks, isCandle, type Candle } from './candles.ts';

const box = { width: 104, height: 54, padding: 2 };
const rising: Candle = [10, 20, 10, 15];
const falling: Candle = [15, 15, 5, 10];

describe('candlesticks', () => {
  it('maps the highest high to the top and the lowest low to the bottom', () => {
    const geometry = candlesticks([rising, falling], box);
    expect([geometry?.bars[0]?.highY, geometry?.bars[1]?.lowY]).toEqual([2, 52]);
  });

  it('marks rising and falling candles', () => {
    const geometry = candlesticks([rising, falling], box);
    expect(geometry?.bars.map((b) => b.rising)).toEqual([true, false]);
  });

  it('places the body between open and close', () => {
    const bar = candlesticks([rising, falling], box)?.bars[0];
    expect([bar?.bodyTop, bar?.bodyHeight]).toEqual([19, 17]);
  });

  it('centres each body on its wick with an odd width', () => {
    const bars = candlesticks([rising, falling], box)?.bars ?? [];
    expect(bars.map((b) => [b.x + (b.width - 1) / 2 === b.wickX, b.width % 2])).toEqual([
      [true, 1],
      [true, 1],
    ]);
  });

  it('grows a tiny body around its price so a falling one can still be hollow', () => {
    const bar = candlesticks([[10, 20, 5, 9.9], rising], box)?.bars[0];
    expect([bar?.bodyHeight, bar?.bodyTop]).toEqual([MIN_BODY_HEIGHT, 35]);
  });

  it('puts the reference line at the first open', () => {
    expect(candlesticks([rising, falling], box)?.baselineY).toBe(35);
  });

  it('draws a flat series across the middle', () => {
    const geometry = candlesticks(
      [
        [5, 5, 5, 5],
        [5, 5, 5, 5],
      ],
      box,
    );
    expect(geometry?.bars.map((b) => b.highY)).toEqual([27, 27]);
  });

  it.each([[[]], [[rising]], [[rising, [10, 9, 8, 10] as Candle]]])('refuses %j', (candles) => {
    expect(candlesticks(candles, box)).toBeNull();
  });
});

describe('isCandle', () => {
  it('rejects non-positive or non-finite prices', () => {
    expect([isCandle([1, 2, 0, 1]), isCandle([1, Number.NaN, 1, 1])]).toEqual([false, false]);
  });
});
