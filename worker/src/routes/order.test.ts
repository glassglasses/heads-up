import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { BINANCE_TESTNET_URL, RECV_WINDOW_MS } from '../lib/binance';
import { MAX_ORDERS_PER_MINUTE, MAX_ORDER_USD, SETTLE_MARGIN_MS } from './order';

const env: Env = {
  APP_KEY: 'secret',
  BINANCE_TESTNET_API_KEY: 'bn-key',
  BINANCE_TESTNET_SECRET: 'bn-secret',
};
const headers = { 'x-app-key': 'secret', 'content-type': 'application/json' };
const filled = { status: 'FILLED', executedQty: '0.25', cummulativeQuoteQty: '50.00' };

type Handler = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;

describe('order routes', () => {
  let clock: number;
  let handler: Handler;
  let calls: { url: URL; init: RequestInit | undefined }[];
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    clock = 1_000_000;
    calls = [];
    handler = () => Response.json(filled);
    const fetcher = vi.fn<typeof fetch>((input, init) => {
      const url = new URL(String(input));
      calls.push({ url, init });
      return Promise.resolve(handler(url, init));
    });
    app = createApp({ fetch: fetcher, now: () => clock });
  });

  const order = (body: Record<string, unknown>, e: Env = env) =>
    app.request('/order', { method: 'POST', headers, body: JSON.stringify(body) }, e);
  const valid = { cardId: 'a1b2c3d4e5f60718', attempt: 1, pair: 'SOLUSDT', quoteUsd: 50 };
  const orderCalls = () => calls.filter((c) => c.url.pathname === '/api/v3/order');

  it('requires the app key', async () => {
    const res = await app.request('/order', { method: 'POST', body: '{}' }, env);
    expect(res.status).toBe(401);
  });

  it('answers 503 when testnet keys are missing', async () => {
    expect((await order(valid, { APP_KEY: 'secret' })).status).toBe(503);
  });

  it.each([
    { ...valid, cardId: 'bad-id' },
    { ...valid, attempt: 0 },
    { ...valid, pair: 'SOLUSD' },
    { ...valid, quoteUsd: MAX_ORDER_USD + 1 },
    { ...valid, quoteUsd: '50' },
  ])('rejects an invalid order %#', async (body) => {
    expect((await order(body)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('places a signed testnet MARKET buy and returns the fill', async () => {
    const res = await order(valid);
    expect(await res.json()).toEqual({
      status: 'filled',
      pair: 'SOLUSDT',
      qty: 0.25,
      quoteSpent: 50,
      avgPrice: 200,
    });
    const call = orderCalls()[0];
    expect(call?.url.origin).toBe(BINANCE_TESTNET_URL);
    expect(call?.init?.method).toBe('POST');
    expect((call?.init?.headers as Record<string, string>)['X-MBX-APIKEY']).toBe('bn-key');
    expect(Object.fromEntries(call?.url.searchParams ?? [])).toMatchObject({
      symbol: 'SOLUSDT',
      side: 'BUY',
      type: 'MARKET',
      quoteOrderQty: '50.00',
      newClientOrderId: 'a1b2c3d4e5f60718-1',
      recvWindow: String(RECV_WINDOW_MS),
      timestamp: String(clock),
    });
    expect(call?.url.searchParams.get('signature')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never sends a second order for a filled card attempt', async () => {
    await order(valid);
    const again = await order(valid);
    expect(await again.json()).toMatchObject({ status: 'filled', qty: 0.25 });
    expect(orderCalls()).toHaveLength(1);
  });

  it('reports a Binance rejection and remembers it', async () => {
    handler = () =>
      Response.json({ code: -2010, msg: 'Account has insufficient balance' }, { status: 400 });
    const res = await order(valid);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      status: 'failed',
      reason: 'Account has insufficient balance',
    });
    await order(valid);
    expect(orderCalls()).toHaveLength(1);
  });

  it('keeps the attempt pending when Binance cannot be reached, then settles it by lookup', async () => {
    handler = () => {
      throw new TypeError('network');
    };
    expect((await order(valid)).status).toBe(202);
    handler = (url, init) =>
      init?.method === 'GET' && url.pathname === '/api/v3/order'
        ? Response.json(filled)
        : Response.json({}, { status: 500 });
    const settled = await order(valid);
    expect(await settled.json()).toMatchObject({ status: 'filled' });
    expect(orderCalls().filter((c) => c.init?.method === 'POST')).toHaveLength(1);
  });

  it('marks an unknown pending order failed only after the recv window on Binance time', async () => {
    handler = () => {
      throw new TypeError('network');
    };
    await order(valid);
    const sentAt = clock;
    let serverTime = sentAt + RECV_WINDOW_MS;
    handler = (url) =>
      url.pathname === '/api/v3/time'
        ? Response.json({ serverTime })
        : Response.json({ code: -2013, msg: 'Order does not exist.' }, { status: 400 });
    expect((await order(valid)).status).toBe(202);
    serverTime = sentAt + RECV_WINDOW_MS + SETTLE_MARGIN_MS;
    const res = await order(valid);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ status: 'failed' });
  });

  it('lets the user retry a failed card with the next attempt', async () => {
    handler = () => Response.json({ code: -2010, msg: 'no balance' }, { status: 400 });
    await order(valid);
    handler = () => Response.json(filled);
    const retry = await order({ ...valid, attempt: 2 });
    expect(await retry.json()).toMatchObject({ status: 'filled' });
  });

  it('caps orders per minute', async () => {
    for (let i = 0; i < MAX_ORDERS_PER_MINUTE; i++) {
      await order({ ...valid, cardId: `card${i}` });
    }
    expect((await order({ ...valid, cardId: 'onemore' })).status).toBe(429);
  });

  it('lists non-zero testnet balances', async () => {
    handler = () =>
      Response.json({
        balances: [
          { asset: 'USDT', free: '9950.00' },
          { asset: 'SOL', free: '0.25' },
          { asset: 'BTC', free: '0.00000000' },
        ],
      });
    const res = await app.request('/account', { headers }, env);
    expect(await res.json()).toEqual({
      balances: [
        { asset: 'USDT', free: 9950 },
        { asset: 'SOL', free: 0.25 },
      ],
    });
    expect(calls[0]?.url.searchParams.get('omitZeroBalances')).toBe('true');
  });
});
