import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { createTtlCache } from '../lib/ttl-cache';

export const BINANCE_MARKET_DATA_URL = 'https://data-api.binance.vision/api/v3/ticker/24hr';
export const QUOTE_TTL_MS = 15_000;
const QUOTE_CACHE_SIZE = 256;
const UPSTREAM_TIMEOUT_MS = 5_000;
const PAIR_PATTERN = /^[A-Z0-9]{2,20}USDT$/;
const BINANCE_BAD_REQUEST = 400;

export interface Quote {
  pair: string;
  price: number;
  changePercent: number;
  high: number;
  low: number;
  closeTime: number;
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

function toQuote(pair: string, raw: BinanceTicker24h): Quote | null {
  const numbers = [raw.lastPrice, raw.priceChangePercent, raw.highPrice, raw.lowPrice].map(Number);
  if (numbers.some((n) => !Number.isFinite(n)) || typeof raw.closeTime !== 'number') return null;
  const [price, changePercent, high, low] = numbers as [number, number, number, number];
  return { pair, price, changePercent, high, low, closeTime: raw.closeTime };
}

async function fetchQuote(fetcher: typeof fetch, pair: string): Promise<Lookup> {
  try {
    const res = await fetcher(`${BINANCE_MARKET_DATA_URL}?symbol=${pair}`, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (res.status === BINANCE_BAD_REQUEST) return { error: 'unknown_pair' };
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

export function quoteRoute(fetcher: typeof fetch, now: () => number) {
  const cache = createTtlCache<Quote>(QUOTE_TTL_MS, QUOTE_CACHE_SIZE, now);
  const route = new Hono<AppEnv>();
  route.get('/quote/:pair', async (c) => {
    const pair = c.req.param('pair').toUpperCase();
    if (!PAIR_PATTERN.test(pair)) return c.json({ error: 'invalid_pair' }, 400);
    const cached = cache.get(pair);
    if (cached) return c.json(cached);
    const result = await fetchQuote(fetcher, pair);
    if ('error' in result) {
      return c.json({ error: result.error }, result.error === 'unknown_pair' ? 404 : 502);
    }
    cache.set(pair, result.quote);
    return c.json(result.quote);
  });
  return route;
}
