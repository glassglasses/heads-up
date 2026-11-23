import { lexicon, type LexiconAsset } from '@heads-up/detector';
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { fetchQuote, type Quote } from './quote';

export const TELEGRAM_API_URL = 'https://api.telegram.org';
export const MAX_SHARES_PER_MINUTE = 6;
export const PAIR_COOLDOWN_MS = 5 * 60_000;
const MINUTE_MS = 60_000;
const UPSTREAM_TIMEOUT_MS = 5_000;
const CHAT_ID = /^-?\d{1,20}$/;

const byPair = new Map<string, LexiconAsset>(lexicon.map((asset) => [asset.pair, asset]));

const SIGNIFICANT_BELOW_ONE = 4;

function formatPrice(price: number): string {
  return price >= 1
    ? price.toLocaleString('en-US', { maximumFractionDigits: 2 })
    : price.toLocaleString('en-US', { maximumSignificantDigits: SIGNIFICANT_BELOW_ONE });
}

/** Only lexicon names and Binance numbers: the app key ships in the plugin, so no free text. */
export function shareText(asset: LexiconAsset, quote: Quote): string {
  const change = `${quote.changePercent > 0 ? '+' : ''}${quote.changePercent.toFixed(2)}%`;
  return [
    `${asset.symbol} (${asset.name}): ${formatPrice(quote.price)} USDT, ${change} over 24h`,
    'Heard in a conversation with Heads Up on Even Realities G2.',
    'Market data from Binance. Not financial advice.',
  ].join('\n');
}

export function shareRoute(options: { fetch: typeof fetch; now: () => number }) {
  const route = new Hono<AppEnv>();
  let windowStart = 0;
  let sharesInWindow = 0;
  const lastShared = new Map<string, number>();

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
    const sharedAt = lastShared.get(asset.pair);
    if (sharedAt !== undefined && options.now() - sharedAt < PAIR_COOLDOWN_MS) {
      return c.json({ error: 'share_cooldown' }, 429);
    }
    if (!takeShareSlot()) return c.json({ error: 'share_rate_limited' }, 429);
    // Reserved before the network calls so parallel requests for one pair cannot all pass.
    lastShared.set(asset.pair, options.now());
    const release = () => lastShared.delete(asset.pair);
    const lookup = await fetchQuote(options.fetch, asset.pair);
    if ('error' in lookup) {
      release();
      return c.json({ error: 'market_upstream' }, 502);
    }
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
        release();
        return c.json({ error: 'share_upstream' }, 502);
      }
    } catch (err) {
      console.error('telegram sendMessage error', err instanceof Error ? err.name : 'unknown');
      release();
      return c.json({ error: 'share_upstream' }, 502);
    }
    return c.json({ shared: true });
  });

  return route;
}
