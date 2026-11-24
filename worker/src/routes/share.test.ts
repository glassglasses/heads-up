import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { MAX_SHARES_PER_MINUTE, PAIR_COOLDOWN_MS, TELEGRAM_API_URL } from './share';

const env: Env = { APP_KEY: 'secret', TELEGRAM_BOT_TOKEN: '123:abc', TELEGRAM_CHAT_ID: '-1001' };
const headers = { 'x-app-key': 'secret', 'content-type': 'application/json' };
const ticker = {
  lastPrice: '187.4',
  priceChangePercent: '6.2',
  highPrice: '190',
  lowPrice: '170',
  closeTime: 1,
};

describe('POST /share', () => {
  let sent: { url: string; body: Record<string, unknown> }[];
  let telegram: () => Response;
  let app: ReturnType<typeof createApp>;
  let clock: number;
  let price: string;

  beforeEach(() => {
    sent = [];
    telegram = () => Response.json({ ok: true });
    clock = 0;
    price = '187.4';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    app = createApp({
      now: () => clock,
      fetch: async (input, init) => {
        const url = String(input);
        if (url.startsWith(TELEGRAM_API_URL)) {
          sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
          return telegram();
        }
        if (url.includes('/klines')) return Response.json([]);
        return Response.json({ ...ticker, lastPrice: price });
      },
    });
  });

  const share = (body: unknown, e: Env = env) =>
    app.request('/share', { method: 'POST', headers, body: JSON.stringify(body) }, e);

  it('posts the card with Binance numbers to the configured group', async () => {
    const res = await share({ pair: 'SOLUSDT' });
    expect([res.status, await res.json()]).toEqual([200, { shared: true }]);
    expect(sent[0]?.url).toBe(`${TELEGRAM_API_URL}/bot123:abc/sendMessage`);
    expect(sent[0]?.body).toMatchObject({ chat_id: '-1001' });
    expect(String(sent[0]?.body.text).split('\n')).toEqual([
      'SOL (Solana): 187.4 USDT, +6.20% over 24h',
      'Heard in a conversation with Heads Up on Even Realities G2.',
      'Market data from Binance. Not financial advice.',
    ]);
  });

  it('refuses a pair that is not in the lexicon, so no free text reaches the group', async () => {
    const res = await share({ pair: 'SCAMUSDT', name: 'buy now' });
    expect([res.status, sent.length]).toEqual([400, 0]);
  });

  it('answers 503 without a bot token or with a malformed chat id', async () => {
    const missing = await share({ pair: 'SOLUSDT' }, { APP_KEY: 'secret' });
    const malformed = await share({ pair: 'SOLUSDT' }, { ...env, TELEGRAM_CHAT_ID: '@group' });
    expect([missing.status, malformed.status]).toEqual([503, 503]);
  });

  it('limits shares per minute across pairs', async () => {
    const pairs = ['SOLUSDT', 'BTCUSDT', 'ETHUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'BNBUSDT'];
    let last: Response | null = null;
    for (const pair of pairs.slice(0, MAX_SHARES_PER_MINUTE + 1)) last = await share({ pair });
    expect([last?.status, await last?.json()]).toEqual([429, { error: 'share_rate_limited' }]);
  });

  it('shares the same pair at most once per cooldown', async () => {
    await share({ pair: 'SOLUSDT' });
    const again = await share({ pair: 'SOLUSDT' });
    clock = PAIR_COOLDOWN_MS;
    const later = await share({ pair: 'SOLUSDT' });
    expect([again.status, later.status, sent.length]).toEqual([429, 200, 2]);
  });

  it('lets parallel requests for one pair post once', async () => {
    const results = await Promise.all([share({ pair: 'SOLUSDT' }), share({ pair: 'SOLUSDT' })]);
    expect([results.map((r) => r.status).sort(), sent.length]).toEqual([[200, 429], 1]);
  });

  it('allows a retry right after a failed send', async () => {
    telegram = () => Response.json({ ok: false }, { status: 500 });
    await share({ pair: 'SOLUSDT' });
    telegram = () => Response.json({ ok: true });
    expect((await share({ pair: 'SOLUSDT' })).status).toBe(200);
  });

  it('posts a price alert when Binance confirms the move', async () => {
    const res = await share({ pair: 'SOLUSDT', alertBase: 180 });
    expect([res.status, String(sent[0]?.body.text).split('\n')[0]]).toEqual([
      200,
      'SOL (Solana) price alert: 187.4 USDT, +4.11% since 180',
    ]);
  });

  it('refuses an alert whose move Binance does not confirm', async () => {
    const small = await share({ pair: 'SOLUSDT', alertBase: 186 });
    const huge = await share({ pair: 'SOLUSDT', alertBase: 150 });
    expect([small.status, huge.status, sent.length]).toEqual([400, 400, 0]);
  });

  it.each(['x', null, 0, -5, 'Infinity'])('rejects the alert start price %j', async (alertBase) => {
    const res = await share({ pair: 'SOLUSDT', alertBase });
    expect([res.status, sent.length]).toEqual([400, 0]);
  });

  it('does not let refused alerts use up the posts of the minute', async () => {
    for (let i = 0; i < MAX_SHARES_PER_MINUTE + 2; i++) {
      await share({ pair: 'SOLUSDT', alertBase: 1 });
    }
    expect((await share({ pair: 'SOLUSDT' })).status).toBe(200);
  });

  it('keeps alerts and shares on separate cooldowns', async () => {
    await share({ pair: 'SOLUSDT' });
    const alert = await share({ pair: 'SOLUSDT', alertBase: 180 });
    expect([alert.status, sent.length]).toEqual([200, 2]);
  });

  it('keeps significant digits for very small prices', async () => {
    price = '0.0000045123';
    await share({ pair: 'PEPEUSDT' });
    expect(String(sent[0]?.body.text)).toContain(': 0.000004512 USDT,');
  });

  it('answers 502 when Telegram refuses', async () => {
    telegram = () => Response.json({ ok: false, description: 'chat not found' }, { status: 400 });
    const res = await share({ pair: 'SOLUSDT' });
    expect([res.status, await res.json()]).toEqual([502, { error: 'share_upstream' }]);
  });

  it('requires the app key', async () => {
    const res = await app.request('/share', { method: 'POST' }, env);
    expect(res.status).toBe(401);
  });
});
