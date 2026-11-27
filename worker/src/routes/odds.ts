import { lexicon, type LexiconAsset } from '@heads-up/detector';
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { createTtlCache } from '../lib/ttl-cache';

// Public, read-only search; no key. https://docs.polymarket.com/api-reference/search/search-markets-events-and-profiles
export const POLYMARKET_SEARCH_URL = 'https://gamma-api.polymarket.com/public-search';
export const ODDS_TTL_MS = 60_000;
const ODDS_CACHE_SIZE = 256;
export const UPSTREAM_TIMEOUT_MS = 5_000;
export const EVENTS_PER_SEARCH = 10;
// Near-certain markets say nothing; keep the ones still in play.
export const MIN_YES = 0.05;
export const MAX_YES = 0.95;

const byPair = new Map<string, LexiconAsset>(lexicon.map((asset) => [asset.pair, asset]));

export interface Odds {
  question: string;
  /** Probability of "Yes", 0..1. */
  yes: number;
  endDate: string;
  url: string;
}

interface GammaMarket {
  question?: unknown;
  outcomes?: unknown;
  outcomePrices?: unknown;
  volumeNum?: unknown;
  closed?: unknown;
  active?: unknown;
  endDate?: unknown;
  slug?: unknown;
  clobTokenIds?: unknown;
}

export function parseList(raw: unknown): unknown[] | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Only the aliases the detector trusts without context: "one" or "dash" would match unrelated markets.
const safeAliases = new Map<string, RegExp[]>(
  lexicon.map((asset) => [
    asset.pair,
    asset.aliases
      .filter((alias) => alias.risk === 'safe' && alias.text.trim() !== '')
      .map((alias) => new RegExp(`\\b${escapeRegExp(alias.text.toLowerCase())}\\b`)),
  ]),
);

function mentions(question: string, asset: LexiconAsset): boolean {
  const text = question.toLowerCase();
  return (safeAliases.get(asset.pair) ?? []).some((alias) => alias.test(text));
}

export interface PickedMarket extends Odds {
  /** CLOB token of "Yes", the key of its price history; null when Gamma gives none. */
  token: string | null;
}

interface Candidate extends PickedMarket {
  volume: number;
}

function candidateOf(
  market: GammaMarket,
  matches: (question: string) => boolean,
  now: number,
): Candidate | null {
  const { question, endDate, slug } = market;
  if (market.closed !== false || market.active !== true) return null;
  if (typeof question !== 'string' || typeof endDate !== 'string' || typeof slug !== 'string') {
    return null;
  }
  if (!(Date.parse(endDate) > now) || !matches(question)) return null;
  const outcomes = parseList(market.outcomes);
  const prices = parseList(market.outcomePrices);
  if (outcomes?.[0] !== 'Yes' || outcomes[1] !== 'No' || !prices) return null;
  const yes = Number(prices[0]);
  if (!Number.isFinite(yes) || yes < MIN_YES || yes > MAX_YES) return null;
  const volume = typeof market.volumeNum === 'number' ? market.volumeNum : 0;
  const token = parseList(market.clobTokenIds)?.[0];
  return {
    question,
    yes,
    endDate,
    url: `https://polymarket.com/market/${slug}`,
    token: typeof token === 'string' ? token : null,
    volume,
  };
}

/** The open yes/no market with a matching question that has traded the most and is still undecided. */
export function pickMarketWhere(
  body: unknown,
  matches: (question: string) => boolean,
  now: number,
): PickedMarket | null {
  const events = (body as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return null;
  let best: Candidate | null = null;
  for (const event of events) {
    const markets = (event as { markets?: unknown } | null)?.markets;
    if (!Array.isArray(markets)) continue;
    for (const market of markets) {
      const candidate = candidateOf(market as GammaMarket, matches, now);
      if (candidate && (!best || candidate.volume > best.volume)) best = candidate;
    }
  }
  if (!best) return null;
  const { question, yes, endDate, url, token } = best;
  return { question, yes, endDate, url, token };
}

/** The open yes/no market about the asset that has traded the most and is still undecided. */
export function pickMarket(body: unknown, asset: LexiconAsset, now: number): Odds | null {
  const picked = pickMarketWhere(body, (question) => mentions(question, asset), now);
  return (
    picked && {
      question: picked.question,
      yes: picked.yes,
      endDate: picked.endDate,
      url: picked.url,
    }
  );
}

export function oddsRoute(options: { fetch: typeof fetch; now: () => number }) {
  const cache = createTtlCache<{ odds: Odds | null }>(ODDS_TTL_MS, ODDS_CACHE_SIZE, options.now);
  const route = new Hono<AppEnv>();
  route.get('/odds/:pair', async (c) => {
    const asset = byPair.get(c.req.param('pair').toUpperCase());
    if (!asset) return c.json({ error: 'invalid_pair' }, 400);
    const cached = cache.get(asset.pair);
    if (cached) return c.json(cached);
    const query = new URLSearchParams({
      q: asset.name,
      limit_per_type: String(EVENTS_PER_SEARCH),
      events_status: 'active',
    });
    try {
      const res = await options.fetch(`${POLYMARKET_SEARCH_URL}?${query.toString()}`, {
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (!res.ok) return c.json({ error: 'odds_upstream' }, 502);
      const body = { odds: pickMarket(await res.json(), asset, options.now()) };
      cache.set(asset.pair, body);
      return c.json(body);
    } catch (err) {
      console.error('polymarket error', err instanceof Error ? err.name : 'unknown');
      return c.json({ error: 'odds_upstream' }, 502);
    }
  });
  return route;
}
