import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { createTtlCache } from '../lib/ttl-cache';
import {
  EVENTS_PER_SEARCH,
  ODDS_TTL_MS,
  POLYMARKET_SEARCH_URL,
  UPSTREAM_TIMEOUT_MS,
  parseList,
  pickMarketWhere,
  type Odds,
} from './odds';

// Public, read-only team list; no key. https://docs.polymarket.com/api-reference/sports/list-teams
export const POLYMARKET_TEAMS_URL = 'https://gamma-api.polymarket.com/teams';
// Public price history of one outcome token; no key. https://docs.polymarket.com/api-reference/markets/get-prices-history
export const POLYMARKET_HISTORY_URL = 'https://clob.polymarket.com/prices-history';
export const HISTORY_INTERVAL = '1w';
const HISTORY_FIDELITY_MINUTES = 60;
export const CHART_CANDLES = 24;
export const MAX_SUBJECT_CHARS = 48;
export const MAX_SUBJECT_WORDS = 5;
const MIN_SUBJECT_CHARS = 2;
// Match events are titled with full club names, so "psg" alone finds no match.
const MAX_ABBREVIATION_CHARS = 4;
// A match stays the next one while it is being played.
export const IN_PLAY_MS = 150 * 60_000;
// A homonym (reserve side, other sport, other country) trades far less than the club that was meant.
const MIN_VOLUME_SHARE = 0.25;
const MAX_OUTCOMES = 3;
const SEARCH_CACHE_SIZE = 256;
const DRAW = 'Draw';
const YES = 'Yes';
const SECONDS_PER_HOUR = 3_600;

/** Open, high, low, close of a probability, 0..1. */
export type Candle = [number, number, number, number];

export interface PriceSeries {
  candles: Candle[];
  /** Time the candles cover, in hours: a young market has less than the week asked for. */
  hours: number;
}

export interface OddsChart extends PriceSeries {
  /** The outcome the candles follow. */
  label: string;
}

export interface GameOutcome {
  label: string;
  /** Probability, 0..1. */
  p: number;
}

export interface GameOdds {
  kind: 'game';
  title: string;
  /** Kick-off, ISO 8601. */
  startsAt: string;
  outcomes: GameOutcome[];
  url: string;
  chart?: OddsChart;
}

export type MarketOdds = GameOdds | ({ kind: 'market'; chart?: OddsChart } & Odds);

interface GammaGameMarket {
  sportsMarketType?: unknown;
  gameStartTime?: unknown;
  endDate?: unknown;
  closed?: unknown;
  active?: unknown;
  outcomes?: unknown;
  outcomePrices?: unknown;
  groupItemTitle?: unknown;
  clobTokenIds?: unknown;
}

interface GammaEvent {
  title?: unknown;
  slug?: unknown;
  volume?: unknown;
  markets?: unknown;
}

interface PricedOutcome extends GameOutcome {
  token: string | null;
}

interface Fixture {
  title: string;
  slug: string;
  kickoff: number;
  volume: number;
  outcomes: PricedOutcome[];
}

export function normalizeSubject(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const mentions = (text: string, subject: string) =>
  ` ${normalizeSubject(text)} `.includes(` ${subject} `);

const tokenAt = (tokens: unknown[] | null, index: number): string | null => {
  const token = tokens?.[index];
  return typeof token === 'string' ? token : null;
};

function kickoffOf(market: GammaGameMarket): number {
  const raw = typeof market.gameStartTime === 'string' ? market.gameStartTime : market.endDate;
  if (typeof raw !== 'string') return NaN;
  // Gamma writes "2026-11-28 19:45:00+00", which is not ISO 8601.
  return Date.parse(raw.replace(' ', 'T').replace(/(T[\d:.]+[+-]\d{2})$/, '$1:00'));
}

function outcomesOf(markets: GammaGameMarket[]): PricedOutcome[] | null {
  const outcomes: PricedOutcome[] = [];
  for (const market of markets) {
    const names = parseList(market.outcomes);
    const prices = parseList(market.outcomePrices)?.map(Number);
    const tokens = parseList(market.clobTokenIds);
    if (!names || !prices) continue;
    if (names[0] === YES && names[1] === 'No') {
      const title = market.groupItemTitle;
      if (typeof title !== 'string') continue;
      const label = /^Draw\b/.test(title) ? DRAW : title;
      outcomes.push({ label, p: prices[0] ?? NaN, token: tokenAt(tokens, 0) });
      continue;
    }
    names.forEach((name, i) => {
      if (typeof name !== 'string') return;
      outcomes.push({ label: name, p: prices[i] ?? NaN, token: tokenAt(tokens, i) });
    });
  }
  const complete = outcomes.length >= 2 && outcomes.length <= MAX_OUTCOMES;
  return complete && outcomes.every((o) => o.p >= 0 && o.p <= 1) ? outcomes : null;
}

function fixtureOf(event: GammaEvent | null, subject: string, now: number): Fixture | null {
  const { title, slug, markets } = event ?? {};
  if (typeof title !== 'string' || typeof slug !== 'string' || !Array.isArray(markets)) return null;
  if (!mentions(title, subject)) return null;
  const moneylines = (markets as (GammaGameMarket | null)[]).filter(
    (m): m is GammaGameMarket =>
      m?.sportsMarketType === 'moneyline' && m.closed === false && m.active === true,
  );
  const first = moneylines[0];
  const kickoff = first ? kickoffOf(first) : NaN;
  if (!(kickoff > now - IN_PLAY_MS)) return null;
  const outcomes = outcomesOf(moneylines);
  if (!outcomes) return null;
  const volume = typeof event?.volume === 'number' ? event.volume : 0;
  return { title, slug, kickoff, volume, outcomes };
}

/** The next open match whose title names the subject; a far less traded homonym is passed over. */
function pickFixture(body: unknown, subject: string, now: number): Fixture | null {
  const events = (body as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return null;
  const fixtures = (events as (GammaEvent | null)[])
    .map((event) => fixtureOf(event, subject, now))
    .filter((fixture) => fixture !== null);
  const floor = Math.max(...fixtures.map((f) => f.volume)) * MIN_VOLUME_SHARE;
  const [next] = fixtures.filter((f) => f.volume >= floor).sort((a, b) => a.kickoff - b.kickoff);
  return next ?? null;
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

async function chartOf(
  fetcher: typeof fetch,
  label: string,
  token: string | null,
): Promise<{ chart?: OddsChart }> {
  if (token === null) return {};
  const query = new URLSearchParams({
    market: token,
    interval: HISTORY_INTERVAL,
    fidelity: String(HISTORY_FIDELITY_MINUTES),
  });
  try {
    const res = await fetcher(`${POLYMARKET_HISTORY_URL}?${query.toString()}`, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) return {};
    const series = candlesOf(((await res.json()) as { history?: unknown } | null)?.history);
    return series ? { chart: { label, ...series } } : {};
  } catch (err) {
    console.error('polymarket history error', err instanceof Error ? err.name : 'unknown');
    return {};
  }
}

async function teamName(fetcher: typeof fetch, abbreviation: string): Promise<string | null> {
  try {
    const res = await fetcher(`${POLYMARKET_TEAMS_URL}?abbreviation=${abbreviation}`, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const rows: unknown = await res.json();
    if (!Array.isArray(rows)) return null;
    const counts = new Map<string, number>();
    for (const row of rows) {
      const name = (row as { name?: unknown } | null)?.name;
      if (typeof name === 'string') counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    // The name most leagues use; the shortest of equals also matches its longer variants.
    const [best] = [...counts].sort(([a, x], [b, y]) => y - x || a.length - b.length);
    return best ? best[0] : null;
  } catch (err) {
    console.error('polymarket teams error', err instanceof Error ? err.name : 'unknown');
    return null;
  }
}

async function search(fetcher: typeof fetch, subject: string): Promise<unknown> {
  const query = new URLSearchParams({
    q: subject,
    limit_per_type: String(EVENTS_PER_SEARCH),
    events_status: 'active',
  });
  const res = await fetcher(`${POLYMARKET_SEARCH_URL}?${query.toString()}`, {
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`polymarket search answered ${res.status}`);
  return (await res.json()) as unknown;
}

async function gameOdds(
  fetcher: typeof fetch,
  fixture: Fixture,
  subject: string,
): Promise<GameOdds> {
  const asked = fixture.outcomes.find((o) => mentions(o.label, subject)) ?? fixture.outcomes[0];
  return {
    kind: 'game',
    title: fixture.title,
    startsAt: new Date(fixture.kickoff).toISOString(),
    outcomes: fixture.outcomes.map(({ label, p }) => ({ label, p })),
    url: `https://polymarket.com/event/${fixture.slug}`,
    ...(asked ? await chartOf(fetcher, asked.label, asked.token) : {}),
  };
}

async function findOdds(
  fetcher: typeof fetch,
  subject: string,
  now: () => number,
): Promise<MarketOdds | null> {
  const abbreviated = !subject.includes(' ') && subject.length <= MAX_ABBREVIATION_CHARS;
  const club = normalizeSubject((abbreviated ? await teamName(fetcher, subject) : null) ?? '');
  if (club !== '' && club !== subject) {
    const fixture = pickFixture(await search(fetcher, club), club, now());
    if (fixture) return gameOdds(fetcher, fixture, club);
  }
  const body = await search(fetcher, subject);
  const fixture = pickFixture(body, subject, now());
  if (fixture) return gameOdds(fetcher, fixture, subject);
  const picked = pickMarketWhere(body, (question) => mentions(question, subject), now());
  if (!picked) return null;
  const { token, ...market } = picked;
  return { kind: 'market', ...market, ...(await chartOf(fetcher, YES, token)) };
}

export function oddsSearchRoute(options: { fetch: typeof fetch; now: () => number }) {
  const cache = createTtlCache<{ odds: MarketOdds | null }>(
    ODDS_TTL_MS,
    SEARCH_CACHE_SIZE,
    options.now,
  );
  const route = new Hono<AppEnv>();
  // POST: the platform logs request URLs, and the subject is what somebody said.
  route.post('/odds', async (c) => {
    const asked = ((await c.req.json().catch(() => null)) as { q?: unknown } | null)?.q;
    const subject = normalizeSubject(typeof asked === 'string' ? asked : '');
    const tooLong =
      subject.length > MAX_SUBJECT_CHARS || subject.split(' ').length > MAX_SUBJECT_WORDS;
    if (subject.length < MIN_SUBJECT_CHARS || tooLong) {
      return c.json({ error: 'invalid_query' }, 400);
    }
    const cached = cache.get(subject);
    if (cached) return c.json(cached);
    try {
      const body = { odds: await findOdds(options.fetch, subject, options.now) };
      cache.set(subject, body);
      return c.json(body);
    } catch (err) {
      console.error('polymarket error', err instanceof Error ? err.name : 'unknown');
      return c.json({ error: 'odds_upstream' }, 502);
    }
  });
  return route;
}
