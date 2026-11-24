import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { BINANCE_KLINES_URL, BINANCE_MARKET_DATA_URL, QUOTE_TTL_MS } from './quote';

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

const klines = [
  [0, '170.0', '171.0', '169.0', '170.5', '1'],
  [1, '170.5', '188.0', '170.0', '187.4', '1'],
];
const tickerOnly = (input: RequestInfo | URL) =>
  Promise.resolve(
    String(input).startsWith(BINANCE_KLINES_URL) ? Response.json(klines) : Response.json(ticker),
  );

describe('GET /quote/:pair', () => {
  let clock: number;
  let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    clock = 0;
    fetcher = vi.fn<typeof fetch>().mockImplementation(tickerOnly);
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
      spark: [170.5, 187.4],
      candles: [
        [170, 171, 169, 170.5],
        [170.5, 188, 170, 187.4],
      ],
    });
    expect(fetcher.mock.calls[0]?.[0]).toBe(`${BINANCE_MARKET_DATA_URL}?symbol=SOLUSDT`);
    expect(fetcher.mock.calls[1]?.[0]).toBe(
      `${BINANCE_KLINES_URL}?symbol=SOLUSDT&interval=1h&limit=25`,
    );
  });

  it('still returns the quote when the 24 h closes are unavailable', async () => {
    fetcher.mockImplementation((input) =>
      String(input).startsWith(BINANCE_KLINES_URL)
        ? Promise.resolve(new Response('', { status: 500 }))
        : Promise.resolve(Response.json(ticker)),
    );
    const body = (await (await get('SOLUSDT')).json()) as Record<string, unknown>;
    expect([body.price, 'spark' in body, 'candles' in body]).toEqual([187.4, false, false]);
  });

  it('drops 24 h closes with a malformed row', async () => {
    fetcher.mockImplementation((input) =>
      Promise.resolve(
        String(input).startsWith(BINANCE_KLINES_URL)
          ? Response.json([...klines, [2, '1', '1', '1', 'abc']])
          : Response.json(ticker),
      ),
    );
    const body = (await (await get('SOLUSDT')).json()) as Record<string, unknown>;
    expect(['spark' in body, 'candles' in body]).toEqual([false, false]);
  });

  it('drops the history when a candle is inconsistent', async () => {
    fetcher.mockImplementation((input) =>
      Promise.resolve(
        String(input).startsWith(BINANCE_KLINES_URL)
          ? Response.json([...klines, [2, '180', '179', '170', '185', '1']])
          : Response.json(ticker),
      ),
    );
    const body = (await (await get('SOLUSDT')).json()) as Record<string, unknown>;
    expect(['candles' in body, 'spark' in body]).toEqual([false, true]);
  });

  it('drops the history when the hours are out of order or span more than a day', async () => {
    const gap = [klines[0], [1 + 25 * 3_600_000, '170.5', '188.0', '170.0', '187.4', '1']];
    const backwards = [klines[1], klines[0]];
    const bodies: Record<string, unknown>[] = [];
    for (const rows of [gap, backwards]) {
      fetcher.mockImplementation((input) =>
        Promise.resolve(
          String(input).startsWith(BINANCE_KLINES_URL)
            ? Response.json(rows)
            : Response.json(ticker),
        ),
      );
      clock += QUOTE_TTL_MS + 1;
      bodies.push((await (await get('SOLUSDT')).json()) as Record<string, unknown>);
    }
    expect(bodies.map((b) => ['spark' in b, 'candles' in b])).toEqual([
      [false, false],
      [false, false],
    ]);
  });

  it('keeps the newest 24 candles out of the 25 klines', async () => {
    const rows = Array.from({ length: 25 }, (_, i) => [i, '1', '2', '1', String(1 + i / 100), '1']);
    fetcher.mockImplementation((input) =>
      Promise.resolve(
        String(input).startsWith(BINANCE_KLINES_URL) ? Response.json(rows) : Response.json(ticker),
      ),
    );
    const body = (await (await get('SOLUSDT')).json()) as { spark: number[]; candles: number[][] };
    expect([body.spark.length, body.candles.length, body.candles[0]?.[3]]).toEqual([25, 24, 1.01]);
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
    expect(fetcher).toHaveBeenCalledTimes(4);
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
    const withPrice = (lastPrice: string) =>
      fetcher.mockImplementation((input) =>
        Promise.resolve(
          String(input).startsWith(BINANCE_KLINES_URL)
            ? Response.json(klines)
            : Response.json({ ...ticker, lastPrice }),
        ),
      );
    withPrice('');
    const empty = (await get('SOLUSDT')).status;
    withPrice('0');
    expect([empty, (await get('SOLUSDT')).status]).toEqual([502, 502]);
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
