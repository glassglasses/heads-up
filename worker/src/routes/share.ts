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
// The plugin fires at 3%; the backend quote may lag a little, so it accepts a bit less.
export const ALERT_MIN_MOVE_PERCENT = 2.5;
// The start price comes from the client and cannot be checked: a tight bound limits how far
// a forged one can push the posted "since" figure.
export const ALERT_MAX_MOVE_PERCENT = 15;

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

function signed(percent: number): string {
  return `${percent > 0 ? '+' : ''}${percent.toFixed(2)}%`;
}

/** Same rule as shareText: lexicon names and numbers checked against Binance, no free text. */
export function alertText(asset: LexiconAsset, quote: Quote, base: number): string {
  const move = (quote.price / base - 1) * 100;
  return [
    `${asset.symbol} (${asset.name}) price alert: ${formatPrice(quote.price)} USDT, ${signed(move)} since ${formatPrice(base)}`,
    'Alert set from Heads Up on Even Realities G2.',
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
    const body = (await c.req.json().catch(() => null)) as {
      pair?: unknown;
      alertBase?: unknown;
    } | null;
    const asset = typeof body?.pair === 'string' ? byPair.get(body.pair) : undefined;
    const base = body?.alertBase;
    const isAlert = base !== undefined;
    if (!asset || (isAlert && !(typeof base === 'number' && base > 0 && Number.isFinite(base)))) {
      return c.json({ error: 'invalid_share' }, 400);
    }
    const cooldownKey = isAlert ? `alert:${asset.pair}` : asset.pair;
    const sharedAt = lastShared.get(cooldownKey);
    if (sharedAt !== undefined && options.now() - sharedAt < PAIR_COOLDOWN_MS) {
      return c.json({ error: 'share_cooldown' }, 429);
    }
    // Shares take a slot up front; alerts only once Binance confirms the move, so refused
    // alerts cannot use up the group's budget.
    if (!isAlert && !takeShareSlot()) return c.json({ error: 'share_rate_limited' }, 429);
    // Reserved before the network calls so parallel requests for one pair cannot all pass.
    lastShared.set(cooldownKey, options.now());
    const release = () => lastShared.delete(cooldownKey);
    const lookup = await fetchQuote(options.fetch, asset.pair);
    if ('error' in lookup) {
      release();
      return c.json({ error: 'market_upstream' }, 502);
    }
    let text = shareText(asset, lookup.quote);
    if (typeof base === 'number') {
      const move = Math.abs(lookup.quote.price / base - 1) * 100;
      if (move < ALERT_MIN_MOVE_PERCENT || move > ALERT_MAX_MOVE_PERCENT) {
        release();
        return c.json({ error: 'alert_not_triggered' }, 400);
      }
      if (!takeShareSlot()) {
        release();
        return c.json({ error: 'share_rate_limited' }, 429);
      }
      text = alertText(asset, lookup.quote, base);
    }
    try {
      const res = await options.fetch(`${TELEGRAM_API_URL}/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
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
