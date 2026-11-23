import { lexicon, type LexiconAsset } from '@heads-up/detector';
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { fetchQuote, type Quote } from './quote';

export const TELEGRAM_API_URL = 'https://api.telegram.org';
export const MAX_SHARES_PER_MINUTE = 6;
const MINUTE_MS = 60_000;
const UPSTREAM_TIMEOUT_MS = 5_000;
const CHAT_ID = /^-?\d{1,20}$/;

const byPair = new Map<string, LexiconAsset>(lexicon.map((asset) => [asset.pair, asset]));

function formatUsd(price: number): string {
  const decimals = price >= 1 ? 2 : 6;
  return price.toLocaleString('en-US', { maximumFractionDigits: decimals });
}

/** Only lexicon names and Binance numbers: the app key ships in the plugin, so no free text. */
export function shareText(asset: LexiconAsset, quote: Quote): string {
  const change = `${quote.changePercent > 0 ? '+' : ''}${quote.changePercent.toFixed(2)}%`;
  return [
    `${asset.symbol} (${asset.name}): ${formatUsd(quote.price)} USD, ${change} over 24h`,
    'Heard in a conversation with Heads Up on Even Realities G2.',
    'Market data from Binance. Not financial advice.',
  ].join('\n');
}

export function shareRoute(options: { fetch: typeof fetch; now: () => number }) {
  const route = new Hono<AppEnv>();
  let windowStart = 0;
  let sharesInWindow = 0;

  const takeShareSlot = () => {
    const t = options.now();
    if (t - windowStart >= MINUTE_MS) {
      windowStart = t;
      sharesInWindow = 0;
    }
    if (sharesInWindow >= MAX_SHARES_PER_MINUTE) return false;
    sharesInWindow++;
    return true;
  };

  route.post('/share', async (c) => {
    c.header('cache-control', 'no-store');
    const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chatId } = c.env;
    if (!token || !chatId || !CHAT_ID.test(chatId)) {
      return c.json({ error: 'share_not_configured' }, 503);
    }
    const body = (await c.req.json().catch(() => null)) as { pair?: unknown } | null;
    const asset = typeof body?.pair === 'string' ? byPair.get(body.pair) : undefined;
    if (!asset) return c.json({ error: 'invalid_share' }, 400);
    if (!takeShareSlot()) return c.json({ error: 'share_rate_limited' }, 429);
    const lookup = await fetchQuote(options.fetch, asset.pair);
    if ('error' in lookup) return c.json({ error: 'market_upstream' }, 502);
    try {
      const res = await options.fetch(`${TELEGRAM_API_URL}/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: shareText(asset, lookup.quote),
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      const sent = (await res.json().catch(() => null)) as { ok?: unknown } | null;
      if (!res.ok || sent?.ok !== true) {
        console.error('telegram sendMessage failed', res.status);
        return c.json({ error: 'share_upstream' }, 502);
      }
    } catch (err) {
      console.error('telegram sendMessage error', err instanceof Error ? err.name : 'unknown');
      return c.json({ error: 'share_upstream' }, 502);
    }
    return c.json({ shared: true });
  });

  return route;
}
