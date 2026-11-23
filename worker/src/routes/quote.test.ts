import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { BINANCE_MARKET_DATA_URL, QUOTE_TTL_MS } from './quote';

const env: Env = { APP_KEY: 'secret' };
const headers = { 'x-app-key': 'secret' };

const ticker = {
  symbol: 'SOLUSDT',
  lastPrice: '187.40',
  priceChangePercent: '6.2',
  highPrice: '190.1',
  lowPrice: '170.5',
  closeTime: 1795450000000,
};

describe('GET /quote/:pair', () => {
  let clock: number;
  let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    clock = 0;
    fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(Response.json(ticker)));
    app = createApp({ fetch: fetcher, now: () => clock });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  const get = (pair: string) => app.request(`/quote/${pair}`, { headers }, env);

  it('requires the app key', async () => {
    const res = await app.request('/quote/SOLUSDT', {}, env);
    expect(res.status).toBe(401);
  });

  it('returns a typed quote from Binance market data', async () => {
    const res = await get('solusdt');
    expect(await res.json()).toEqual({
      pair: 'SOLUSDT',
      price: 187.4,
      changePercent: 6.2,
      high: 190.1,
      low: 170.5,
      closeTime: 1795450000000,
    });
    expect(fetcher.mock.calls[0]?.[0]).toBe(`${BINANCE_MARKET_DATA_URL}?symbol=SOLUSDT`);
  });

  it('rejects malformed pairs without calling Binance', async () => {
    const res = await get('SOL%26x%3D1');
    expect(res.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('serves repeated requests from cache until the TTL passes', async () => {
    await get('SOLUSDT');
    clock = QUOTE_TTL_MS - 1;
    await get('SOLUSDT');
    clock = QUOTE_TTL_MS;
    await get('SOLUSDT');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('answers 404 for a pair Binance does not know', async () => {
    fetcher.mockResolvedValueOnce(Response.json({ code: -1121 }, { status: 400 }));
    expect((await get('NOPEUSDT')).status).toBe(404);
  });

  it('answers 502 when Binance is unavailable, including geo-blocking', async () => {
    fetcher.mockResolvedValueOnce(new Response('blocked', { status: 451 }));
    const res = await get('SOLUSDT');
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'market_upstream' });
  });

  it('answers 502 on a malformed ticker and does not cache it', async () => {
    fetcher.mockResolvedValueOnce(Response.json({ lastPrice: 'abc' }));
    expect((await get('SOLUSDT')).status).toBe(502);
    expect((await get('SOLUSDT')).status).toBe(200);
  });

  it('rejects an empty or zero price as malformed', async () => {
    fetcher.mockResolvedValueOnce(Response.json({ ...ticker, lastPrice: '' }));
    fetcher.mockResolvedValueOnce(Response.json({ ...ticker, lastPrice: '0' }));
    expect([(await get('SOLUSDT')).status, (await get('SOLUSDT')).status]).toEqual([502, 502]);
  });

  it('treats other Binance 400 errors as upstream failures', async () => {
    fetcher.mockResolvedValueOnce(Response.json({ code: -1100 }, { status: 400 }));
    expect((await get('SOLUSDT')).status).toBe(502);
  });

  it('rejects non-ASCII pairs', async () => {
    expect((await get('%C3%9FUSDT')).status).toBe(400);
  });

  it('answers 502 on a network failure', async () => {
    fetcher.mockRejectedValueOnce(new TypeError('network'));
    expect((await get('SOLUSDT')).status).toBe(502);
  });
});
