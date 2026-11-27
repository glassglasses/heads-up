export const CHART_CANDLES = 24;
const SECONDS_PER_HOUR = 3_600;

/** Open, high, low, close of a probability, 0..1. */
export type Candle = [number, number, number, number];

export interface PriceSeries {
  candles: Candle[];
  /** Time the candles cover, in hours: a young market has less than the week asked for. */
  hours: number;
}

/** Evenly spaced candles over the history; a stretch without a trade stays flat at the last price. */
export function candlesOf(history: unknown, count: number = CHART_CANDLES): PriceSeries | null {
  if (!Array.isArray(history)) return null;
  const points = (history as ({ t?: unknown; p?: unknown } | null)[])
    .filter(
      (point): point is { t: number; p: number } =>
        typeof point?.t === 'number' && typeof point.p === 'number' && point.p > 0 && point.p <= 1,
    )
    .sort((a, b) => a.t - b.t);
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || last.t <= first.t) return null;
  const span = (last.t - first.t) / count;
  const candles: Candle[] = [];
  let previous = first.p;
  let next = 0;
  for (let bucket = 1; bucket <= count; bucket++) {
    const end = bucket === count ? Infinity : first.t + span * bucket;
    const prices: number[] = [];
    for (let point = points[next]; point && point.t < end; point = points[++next]) {
      prices.push(point.p);
    }
    const open = prices[0] ?? previous;
    const close = prices.at(-1) ?? previous;
    candles.push([open, Math.max(open, ...prices), Math.min(open, ...prices), close]);
    previous = close;
  }
  return { candles, hours: (last.t - first.t) / SECONDS_PER_HOUR };
}
