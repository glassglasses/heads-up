import Anthropic from '@anthropic-ai/sdk';
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { createClaudeExplainer, type Explain } from '../lib/explainer';
import { fetchHeadlines, type NewsAsset } from '../lib/news';
import { createTtlCache } from '../lib/ttl-cache';

export const FLAT_THRESHOLD_PERCENT = 1.5;
export const WHY_TTL_MS = 10 * 60 * 1000;
export const NO_CATALYST = 'no clear catalyst';
const WHY_CACHE_SIZE = 256;
const SYMBOL = /^[A-Z0-9]{1,15}$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9 .&'-]{0,59}$/;
const MAX_ABS_CHANGE = 1_000;

interface WhyBody {
  reason: string;
  source: string | null;
  kind: 'flat' | 'none' | 'news';
}

export interface WhyRouteOptions {
  fetch: typeof fetch;
  now: () => number;
  explain?: Explain;
}

function parseAsset(query: (key: string) => string | undefined): NewsAsset | null {
  const symbol = query('symbol') ?? '';
  const name = (query('name') ?? '').trim();
  const kind = query('kind');
  if (!SYMBOL.test(symbol) || !NAME.test(name)) return null;
  if (kind !== 'crypto' && kind !== 'stock') return null;
  return { symbol, name, kind };
}

export function whyRoute(options: WhyRouteOptions) {
  const cache = createTtlCache<WhyBody>(WHY_TTL_MS, WHY_CACHE_SIZE, options.now);
  const route = new Hono<AppEnv>();

  let claude: { apiKey: string; explain: Explain } | null = null;
  const explainerFor = (env: AppEnv['Bindings']): Explain | null => {
    if (options.explain) return options.explain;
    if (!env.ANTHROPIC_API_KEY) return null;
    if (claude?.apiKey !== env.ANTHROPIC_API_KEY) {
      const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 0 });
      claude = { apiKey: env.ANTHROPIC_API_KEY, explain: createClaudeExplainer(client) };
    }
    return claude.explain;
  };

  route.get('/why', async (c) => {
    c.header('cache-control', 'no-store');
    const asset = parseAsset((key) => c.req.query(key));
    const rawChange = c.req.query('change');
    const change = rawChange === undefined || rawChange.trim() === '' ? NaN : Number(rawChange);
    if (!asset || !Number.isFinite(change) || Math.abs(change) > MAX_ABS_CHANGE) {
      return c.json({ error: 'invalid_request' }, 400);
    }
    if (Math.abs(change) < FLAT_THRESHOLD_PERCENT) {
      return c.json({ reason: 'flat', source: null, kind: 'flat' } satisfies WhyBody);
    }
    const key = `${asset.kind}:${asset.symbol}:${asset.name.toLowerCase()}:${change > 0 ? 'up' : 'down'}`;
    const cached = cache.get(key);
    if (cached) return c.json(cached);

    const explain = explainerFor(c.env);
    if (!explain || !c.env.FINNHUB_API_KEY) return c.json({ error: 'why_not_configured' }, 503);
    try {
      const now = options.now();
      const headlines = await fetchHeadlines(options.fetch, c.env.FINNHUB_API_KEY, asset, now);
      const explanation = await explain({ asset, changePercent: change, headlines, now });
      const body: WhyBody = explanation
        ? { reason: explanation.reason, source: explanation.headline.source, kind: 'news' }
        : { reason: NO_CATALYST, source: null, kind: 'none' };
      cache.set(key, body);
      return c.json(body);
    } catch (err) {
      console.error('why failed', err instanceof Error ? err.name : 'unknown');
      return c.json({ error: 'why_upstream' }, 502);
    }
  });

  return route;
}
