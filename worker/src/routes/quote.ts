import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { createTtlCache } from '../lib/ttl-cache';

// data-api.binance.vision and api(1-4).binance.com answer 403 to Cloudflare Workers egress
// (checked from a deployed Worker, colo CDG, 2026-11-24); api-gcp.binance.com serves the same
// public market data and answers 200.
export const BINANCE_MARKET_DATA_URL = 'https://api-gcp.binance.com/api/v3/ticker/24hr';
export const BINANCE_KLINES_URL = 'https://api-gcp.binance.com/api/v3/klines';
// 25 hourly closes: the first one is about 24 h old, matching the ticker's 24 h change.
export const SPARK_POINTS = 25;
// One candle per hour of the last 24 h; the newest one is the hour in progress.
export const CANDLE_COUNT = 24;
export const QUOTE_TTL_MS = 15_000;
const QUOTE_CACHE_SIZE = 256;
const UPSTREAM_TIMEOUT_MS = 5_000;
const PAIR_PATTERN = /^[A-Z0-9]{2,20}USDT$/;
const BINANCE_BAD_REQUEST = 400;
const BINANCE_INVALID_SYMBOL = -1121;
const KLINE_OPEN_TIME_INDEX = 0;
const KLINE_OPEN_INDEX = 1;
const DAY_MS = 24 * 3_600_000;
const KLINE_HIGH_INDEX = 2;
const KLINE_LOW_INDEX = 3;
const KLINE_CLOSE_INDEX = 4;

/** Open, high, low, close. */
export type Candle = [number, number, number, number];

export interface Quote {
  pair: string;
  price: number;
  changePercent: number;
  high: number;
  low: number;
  closeTime: number;
  /** Hourly closes over the last 24 h, oldest first; missing when klines are unavailable. */
  spark?: number[];
  /** Hourly candles over the last 24 h, oldest first; missing when klines are unavailable. */
  candles?: Candle[];
}

interface BinanceTicker24h {
  symbol?: unknown;
  lastPrice?: unknown;
  priceChangePercent?: unknown;
  highPrice?: unknown;
  lowPrice?: unknown;
  closeTime?: unknown;
}

type Lookup = { quote: Quote } | { error: 'unknown_pair' | 'market_upstream' };

function decimal(value: unknown): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toQuote(pair: string, raw: BinanceTicker24h): Quote | null {
  const price = decimal(raw.lastPrice);
  const changePercent = decimal(raw.priceChangePercent);
  const high = decimal(raw.highPrice);
  const low = decimal(raw.lowPrice);
  if (price === null || price <= 0 || changePercent === null || high === null || low === null) {
    return null;
  }
  if (!Number.isInteger(raw.closeTime)) return null;
  return { pair, price, changePercent, high, low, closeTime: raw.closeTime as number };
}

async function isInvalidSymbol(res: Response): Promise<boolean> {
  try {
    const body = (await res.json()) as { code?: unknown };
    return body.code === BINANCE_INVALID_SYMBOL;
  } catch {
    return false;
  }
}

export async function fetchQuote(fetcher: typeof fetch, pair: string): Promise<Lookup> {
  try {
    const res = await fetcher(`${BINANCE_MARKET_DATA_URL}?symbol=${pair}`, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (res.status === BINANCE_BAD_REQUEST && (await isInvalidSymbol(res))) {
      return { error: 'unknown_pair' };
    }
    if (!res.ok) {
      console.error('binance ticker failed', res.status);
      return { error: 'market_upstream' };
    }
    const quote = toQuote(pair, (await res.json()) as BinanceTicker24h);
    return quote ? { quote } : { error: 'market_upstream' };
  } catch (err) {
    console.error('binance ticker error', err instanceof Error ? err.name : 'unknown');
    return { error: 'market_upstream' };
  }
}

function candleOf(row: unknown): Candle | null {
  if (!Array.isArray(row)) return null;
  const [open, high, low, close] = [
    KLINE_OPEN_INDEX,
    KLINE_HIGH_INDEX,
    KLINE_LOW_INDEX,
    KLINE_CLOSE_INDEX,
  ].map((index) => decimal(row[index]));
  if (open == null || high == null || low == null || close == null) return null;
  if (low <= 0 || high < Math.max(open, close) || low > Math.min(open, close)) return null;
  return [open, high, low, close];
}

// Binance skips hours without trades, so 25 rows can cover more than 24 h on an illiquid pair.
function coversOneDay(rows: unknown[]): boolean {
  const opens = rows.map((row) => (Array.isArray(row) ? row[KLINE_OPEN_TIME_INDEX] : null));
  if (!opens.every((t): t is number => typeof t === 'number' && Number.isFinite(t))) return false;
  const ascending = opens.every((t, i) => i === 0 || t > (opens[i - 1] ?? t));
  const span = (opens.at(-1) ?? 0) - (opens[0] ?? 0);
  return ascending && span <= DAY_MS;
}

type History = { spark?: number[]; candles?: Candle[] };

async function fetchHistory(fetcher: typeof fetch, pair: string): Promise<History> {
  try {
    const url = `${BINANCE_KLINES_URL}?symbol=${pair}&interval=1h&limit=${SPARK_POINTS}`;
    const res = await fetcher(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    if (!res.ok) return {};
    const rows: unknown = await res.json();
    if (!Array.isArray(rows) || rows.length < 2 || !coversOneDay(rows)) return {};
    const closes = rows.map((row: unknown) =>
      Array.isArray(row) ? decimal(row[KLINE_CLOSE_INDEX]) : null,
    );
    const candles = rows.map(candleOf);
    // Each part is checked on its own: a bad high or low only drops the candles.
    return {
      ...(closes.every((c) => c !== null && c > 0) ? { spark: closes as number[] } : {}),
      ...(candles.every((c) => c !== null)
        ? { candles: (candles as Candle[]).slice(-CANDLE_COUNT) }
        : {}),
    };
  } catch {
    return {};
  }
}

export function quoteRoute(fetcher: typeof fetch, now: () => number) {
  const cache = createTtlCache<Quote>(QUOTE_TTL_MS, QUOTE_CACHE_SIZE, now);
  const route = new Hono<AppEnv>();
  route.get('/quote/:pair', async (c) => {
    const raw = c.req.param('pair');
    if (!PAIR_PATTERN.test(raw.toUpperCase()) || !/^[A-Za-z0-9]+$/.test(raw)) {
      return c.json({ error: 'invalid_pair' }, 400);
    }
    const pair = raw.toUpperCase();
    const cached = cache.get(pair);
    if (cached) return c.json(cached);
    const [result, history] = await Promise.all([
      fetchQuote(fetcher, pair),
      fetchHistory(fetcher, pair),
    ]);
    if ('error' in result) {
      return c.json({ error: result.error }, result.error === 'unknown_pair' ? 404 : 502);
    }
    const quote = { ...result.quote, ...history };
    cache.set(pair, quote);
    return c.json(quote);
  });
  return route;
}
