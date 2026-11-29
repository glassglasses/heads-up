import { describe, expect, it, vi } from 'vitest';
import { createApi } from './api.ts';

function apiWith(response: Response) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
  return { api: createApi({ baseUrl: 'https://w.example', appKey: 'k', fetch: fetcher }), fetcher };
}

describe('createApi', () => {
  it('sends the app key and reads a quote', async () => {
    const { api, fetcher } = apiWith(Response.json({ price: 1.5, changePercent: -2 }));
    await expect(api.getQuote('SOLUSDT')).resolves.toEqual({ price: 1.5, changePercent: -2 });
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://w.example/quote/SOLUSDT');
    expect(fetcher.mock.calls[0]?.[1]?.headers).toEqual({ 'x-app-key': 'k' });
  });

  it('reads an STT token', async () => {
    const { api } = apiWith(Response.json({ token: 'jwt', expiresIn: 30 }));
    await expect(api.getSttToken()).resolves.toBe('jwt');
  });

  it('rejects on an error status', async () => {
    const { api } = apiWith(Response.json({ error: 'x' }, { status: 502 }));
    await expect(api.getQuote('SOLUSDT')).rejects.toThrow('502');
  });

  it('reads a testnet position', async () => {
    const { api, fetcher } = apiWith(Response.json({ qty: 0.25, avgPrice: 200 }));
    await expect(api.getPosition('SOLUSDT')).resolves.toEqual({ qty: 0.25, avgPrice: 200 });
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://w.example/position/SOLUSDT');
  });

  it('reads an empty position as null', async () => {
    const { api } = apiWith(Response.json({ qty: 0 }));
    await expect(api.getPosition('SOLUSDT')).resolves.toBeNull();
  });

  it('rejects a malformed position', async () => {
    const { api } = apiWith(Response.json({ qty: 1 }));
    await expect(api.getPosition('SOLUSDT')).rejects.toThrow('invalid position');
  });

  it('keeps valid 24 h closes and drops malformed ones', async () => {
    const good = apiWith(Response.json({ price: 2, changePercent: 1, spark: [1, 2] }));
    const bad = apiWith(Response.json({ price: 2, changePercent: 1, spark: [1, 'x'] }));
    expect([await good.api.getQuote('SOLUSDT'), await bad.api.getQuote('SOLUSDT')]).toEqual([
      { price: 2, changePercent: 1, spark: [1, 2] },
      { price: 2, changePercent: 1 },
    ]);
  });

  it('keeps valid candles and drops inconsistent ones', async () => {
    const candles = [
      [1, 2, 1, 2],
      [2, 3, 1, 1.5],
    ];
    const good = apiWith(Response.json({ price: 2, changePercent: 1, candles }));
    const bad = apiWith(
      Response.json({ price: 2, changePercent: 1, candles: [...candles, [2, 1, 1, 2]] }),
    );
    expect([await good.api.getQuote('SOLUSDT'), await bad.api.getQuote('SOLUSDT')]).toEqual([
      { price: 2, changePercent: 1, candles },
      { price: 2, changePercent: 1 },
    ]);
  });

  it('reads Polymarket odds and rejects malformed ones', async () => {
    const odds = { question: 'Will Bitcoin reach $100k?', yes: 0.34, url: 'x', endDate: 'y' };
    const good = apiWith(Response.json({ odds }));
    const none = apiWith(Response.json({ odds: null }));
    const bad = apiWith(Response.json({ odds: { question: 'q', yes: 3 } }));
    expect([await good.api.getOdds('BTCUSDT'), await none.api.getOdds('BTCUSDT')]).toEqual([
      { question: 'Will Bitcoin reach $100k?', yes: 0.34 },
      null,
    ]);
    await expect(bad.api.getOdds('BTCUSDT')).rejects.toThrow('invalid odds');
  });

  it('asks the backend for the odds on a spoken subject', async () => {
    const game = {
      kind: 'game',
      title: 'Paris Saint-Germain FC vs. FC Lorient',
      startsAt: '2026-11-28T19:45:00.000Z',
      outcomes: [
        { label: 'Paris Saint-Germain FC', p: 0.815 },
        { label: 'Draw', p: 0.125 },
        { label: 'FC Lorient', p: 0.065 },
      ],
      chart: {
        label: 'Paris Saint-Germain FC',
        hours: 168,
        candles: [
          [0.8, 0.82, 0.79, 0.81],
          [0.81, 0.82, 0.8, 0.815],
        ],
      },
    };
    const found = apiWith(Response.json({ odds: { ...game, url: 'https://polymarket.com/e' } }));
    const market = apiWith(
      Response.json({ odds: { kind: 'market', question: 'Fed hike?', yes: 0.9, endDate: 'x' } }),
    );
    const none = apiWith(Response.json({ odds: null }));
    expect([
      await found.api.searchOdds('paris saint germain'),
      await market.api.searchOdds('fed'),
      await none.api.searchOdds('zzzz'),
      found.fetcher.mock.calls[0]?.[0],
      found.fetcher.mock.calls[0]?.[1]?.body,
    ]).toEqual([
      game,
      { kind: 'market', question: 'Fed hike?', yes: 0.9 },
      null,
      'https://w.example/odds',
      '{"q":"paris saint germain"}',
    ]);
  });

  it.each([
    { label: 'Yes', hours: 168, candles: [[0.5, 0.4, 0.6, 0.5]] },
    {
      label: 'Yes',
      hours: 0,
      candles: [
        [0.5, 0.6, 0.4, 0.5],
        [0.5, 0.6, 0.4, 0.5],
      ],
    },
    'chart',
  ])('keeps the odds and drops the unreadable chart %j', async (chart) => {
    const { api } = apiWith(
      Response.json({ odds: { kind: 'market', question: 'Fed hike?', yes: 0.9, chart } }),
    );
    await expect(api.searchOdds('fed')).resolves.toEqual({
      kind: 'market',
      question: 'Fed hike?',
      yes: 0.9,
    });
  });

  it.each([
    { kind: 'game', title: 'A vs. B', startsAt: 'x', outcomes: [{ label: 'A', p: 0.5 }] },
    {
      kind: 'game',
      title: 'A vs. B',
      startsAt: 'x',
      outcomes: [
        { label: 'A', p: 2 },
        { label: 'B', p: 0 },
      ],
    },
    { kind: 'market', question: 'q', yes: 3 },
    { kind: 'other' },
    'text',
  ])('rejects the invalid spoken odds %j', async (odds) => {
    const { api } = apiWith(Response.json({ odds }));
    await expect(api.searchOdds('psg')).rejects.toThrow('invalid odds');
  });

  it('posts an alert with its start price and explains a refused move', async () => {
    const ok = apiWith(Response.json({ shared: true }));
    await ok.api.shareAlert('SOLUSDT', 100);
    const refused = apiWith(Response.json({ error: 'alert_not_triggered' }, { status: 400 }));
    expect(ok.fetcher.mock.calls[0]?.[1]?.body).toBe('{"pair":"SOLUSDT","alertBase":100}');
    await expect(refused.api.shareAlert('SOLUSDT', 100)).rejects.toThrow('no longer confirms');
  });

  it('shares a pair and explains a refusal', async () => {
    const ok = apiWith(Response.json({ shared: true }));
    await ok.api.share('SOLUSDT');
    expect(ok.fetcher.mock.calls[0]?.[1]?.body).toBe('{"pair":"SOLUSDT"}');
    const off = apiWith(Response.json({ error: 'share_not_configured' }, { status: 503 }));
    await expect(off.api.share('SOLUSDT')).rejects.toThrow('not set up');
  });

  it('rejects a malformed quote', async () => {
    const { api } = apiWith(Response.json({ price: 'abc' }));
    await expect(api.getQuote('SOLUSDT')).rejects.toThrow('invalid quote');
  });
});

describe('orders', () => {
  const sent = { cardId: 'abc', attempt: 1, pair: 'SOLUSDT', quoteUsd: 50 };
  const order = { ...sent, venue: 'binance' as const };
  const fill = { pair: 'SOLUSDT', qty: 0.25, avgPrice: 200, quoteSpent: 50, partial: false };

  it('posts the order and reads a fill', async () => {
    const { api, fetcher } = apiWith(Response.json({ status: 'filled', ...fill }));
    await expect(api.placeOrder(order)).resolves.toEqual({ status: 'filled', fill });
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify(sent),
    });
  });

  it('sends a Hyperliquid order to its own route', async () => {
    const { api, fetcher } = apiWith(Response.json({ status: 'filled', ...fill }));
    await api.placeOrder({ ...order, venue: 'hyperliquid' });
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://w.example/hl/order');
  });

  it('reads a rejection as failed', async () => {
    const { api } = apiWith(
      Response.json({ status: 'failed', reason: 'no balance' }, { status: 409 }),
    );
    await expect(api.placeOrder(order)).resolves.toEqual({
      status: 'failed',
      reason: 'no balance',
    });
  });

  it('keeps valid receipt metadata and ignores invalid explorer hashes', async () => {
    const hash = `0x${'c'.repeat(64)}`;
    const { api } = apiWith(
      Response.json({
        status: 'filled',
        pair: 'SOLUSDT',
        qty: 0.25,
        avgPrice: 200,
        quoteSpent: 50,
        receipt: {
          orderId: '81234',
          executedAt: 1_800_000_000_000,
          tradeIds: ['123'],
          transactionHashes: [hash, 'https://test.example'],
        },
      }),
    );
    await expect(api.pollOrder('abc-1', 'SOLUSDT', 'hyperliquid')).resolves.toMatchObject({
      status: 'filled',
      fill: {
        receipt: {
          orderId: '81234',
          executedAt: 1_800_000_000_000,
          tradeIds: ['123'],
          transactionHashes: [hash],
        },
      },
    });
  });

  it('treats a lost response as pending so the order is polled, not resent', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('network'));
    const api = createApi({ baseUrl: 'https://w.example', appKey: 'k', fetch: fetcher });
    await expect(api.placeOrder(order)).resolves.toEqual({ status: 'pending' });
  });

  it('surfaces a client error such as the rate limit', async () => {
    const { api } = apiWith(Response.json({ error: 'order_rate_limited' }, { status: 429 }));
    await expect(api.placeOrder(order)).rejects.toThrow('too many orders, wait a minute');
  });

  it('surfaces orders not being configured on the backend', async () => {
    const { api } = apiWith(Response.json({ error: 'orders_not_configured' }, { status: 503 }));
    await expect(api.placeOrder(order)).rejects.toThrow('orders not set up on the backend');
  });

  it('treats a 503 that is not the Worker refusal as pending', async () => {
    const { api } = apiWith(new Response('<html>overloaded</html>', { status: 503 }));
    await expect(api.placeOrder(order)).resolves.toEqual({ status: 'pending' });
  });

  it.each([
    ['invalid_order', 400, 'order not accepted'],
    ['unauthorized', 401, 'app not authorized'],
    ['rate_limited', 429, 'too many requests, wait a minute'],
  ])('maps the Worker refusal %s to a message', async (error, status, message) => {
    const { api } = apiWith(Response.json({ error }, { status }));
    await expect(api.placeOrder(order)).rejects.toThrow(message);
  });

  it('treats a gateway error as pending', async () => {
    const { api } = apiWith(new Response('bad gateway', { status: 502 }));
    await expect(api.placeOrder(order)).resolves.toEqual({ status: 'pending' });
  });

  it('polls with the client order id and pair', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(() =>
        Promise.resolve(Response.json({ status: 'pending' }, { status: 202 })),
      );
    const api = createApi({ baseUrl: 'https://w.example', appKey: 'k', fetch: fetcher });
    await expect(api.pollOrder('abc-1', 'SOLUSDT', 'binance')).resolves.toEqual({
      status: 'pending',
    });
    await api.pollOrder('abc-1', 'SOLUSDT', 'hyperliquid');
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
      'https://w.example/order/abc-1?pair=SOLUSDT',
      'https://w.example/hl/order/abc-1?pair=SOLUSDT',
    ]);
  });
});

describe('getWhy', () => {
  const why = { symbol: 'NVDA', name: 'Nvidia', kind: 'stock' as const, changePercent: -4.123 };

  it('asks the Worker with the asset and rounded change', async () => {
    const { api, fetcher } = apiWith(
      Response.json({ reason: 'Export rules', source: 'Reuters', kind: 'news' }),
    );
    await expect(api.getWhy(why)).resolves.toEqual({ reason: 'Export rules', kind: 'news' });
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      'https://w.example/why?symbol=NVDA&name=Nvidia&kind=stock&change=-4.12',
    );
  });

  it('rejects an unexpected answer', async () => {
    const { api } = apiWith(Response.json({ reason: 42 }));
    await expect(api.getWhy(why)).rejects.toThrow('invalid answer');
  });
});
