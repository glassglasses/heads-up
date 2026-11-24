import type { Box } from './sparkline.ts';

/** Open, high, low, close. */
export type Candle = readonly [number, number, number, number];

export interface CandleBar {
  /** Left edge of the body, in whole pixels. */
  x: number;
  width: number;
  /** Centre column of the wick. */
  wickX: number;
  highY: number;
  lowY: number;
  bodyTop: number;
  /** Rows bodyTop..bodyTop+bodyHeight-1; at least 3 so a falling body can be drawn hollow. */
  bodyHeight: number;
  rising: boolean;
}

export interface CandleGeometry {
  bars: CandleBar[];
  /** Height of the first open, drawn as a reference line like the 24 h change. */
  baselineY: number;
}

const BODY_SHARE = 0.6;
const MIN_BODY_WIDTH = 3;
export const MIN_BODY_HEIGHT = 3;

export function isCandle(c: readonly number[]): boolean {
  if (c.length !== 4 || !c.every((v) => Number.isFinite(v) && v > 0)) return false;
  const [open, high, low, close] = c as Candle;
  return high >= Math.max(open, close) && low <= Math.min(open, close);
}

export function candlesticks(candles: readonly Candle[], box: Box): CandleGeometry | null {
  if (candles.length < 2 || !candles.every(isCandle)) return null;
  const max = Math.max(...candles.map((c) => c[1]));
  const min = Math.min(...candles.map((c) => c[2]));
  const range = max - min;
  const innerHeight = box.height - 2 * box.padding;
  const yOf = (v: number) =>
    Math.round(range === 0 ? box.height / 2 : box.padding + ((max - v) / range) * innerHeight);
  const slot = (box.width - 2 * box.padding) / candles.length;
  const width = Math.max(MIN_BODY_WIDTH, Math.round(slot * BODY_SHARE) | 1);
  const bars = candles.map(([open, high, low, close], i) => {
    const wickX = Math.round(box.padding + slot * (i + 0.5));
    const top = yOf(Math.max(open, close));
    const exact = yOf(Math.min(open, close)) - top + 1;
    const grown = Math.max(0, MIN_BODY_HEIGHT - exact);
    return {
      x: wickX - (width - 1) / 2,
      width,
      wickX,
      highY: yOf(high),
      lowY: yOf(low),
      bodyTop: top - Math.floor(grown / 2),
      bodyHeight: exact + grown,
      rising: close >= open,
    };
  });
  return { bars, baselineY: yOf(candles[0]?.[0] ?? min) };
}
