import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { BINANCE_TESTNET_URL, RECV_WINDOW_MS } from '../lib/binance';
import { MAX_ORDERS_PER_MINUTE, MAX_ORDER_USD, SETTLE_MARGIN_MS, classify } from './order';

const env: Env = {
  APP_KEY: 'secret',
  BINANCE_TESTNET_API_KEY: 'bn-key',
  BINANCE_TESTNET_SECRET: 'bn-secret',
};
const headers = { 'x-app-key': 'secret', 'content-type': 'application/json' };
const FILLED = { status: 'FILLED', executedQty: '0.25', cummulativeQuoteQty: '50.00' };
const UNKNOWN_ORDER = { code: -2013, msg: 'Order does not exist.' };

type Placement = () => Response | Promise<Response>;

class FakeBinance {
  orders = new Map<string, Record<string, unknown>>();
  placements: URL[] = [];
  serverTime = 0;
  placement: Placement = () => Response.json(FILLED);
  lookupOverride: (() => Response) | null = null;
  trades: Record<string, unknown>[] = [];
  calls: { url: URL; init: RequestInit | undefined }[] = [];

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    this.calls.push({ url, init });
    if (url.pathname === '/api/v3/time') return Response.json({ serverTime: this.serverTime });
    if (url.pathname === '/api/v3/myTrades') return Response.json(this.trades);
    if (url.pathname === '/api/v3/account') {
      return Response.json({
        balances: [
          { asset: 'USDT', free: '9950.00' },
          { asset: 'SOL', free: '0.25' },
          { asset: 'BTC', free: '0.00000000' },
        ],
      });
    }
    const id =
      url.searchParams.get('newClientOrderId') ?? url.searchParams.get('origClientOrderId');
    if (init?.method === 'POST') {
      this.placements.push(url);
      const res = await this.placement();
      if (res.ok && id) this.orders.set(id, (await res.clone().json()) as Record<string, unknown>);
      return res;
    }
    if (this.lookupOverride) return this.lookupOverride();
    const order = id ? this.orders.get(id) : undefined;
    return order ? Response.json(order) : Response.json(UNKNOWN_ORDER, { status: 400 });
  };
}

describe('classify', () => {
  it.each([
    [FILLED, 'filled'],
    [{ status: 'EXPIRED', executedQty: '0.1', cummulativeQuoteQty: '20' }, 'filled'],
    [{ status: 'EXPIRED', executedQty: '0', cummulativeQuoteQty: '0' }, 'failed'],
    [{ status: 'REJECTED', executedQty: '0', cummulativeQuoteQty: '0' }, 'failed'],
    [{ status: 'NEW', executedQty: '0', cummulativeQuoteQty: '0' }, 'unknown'],
    [{ status: 'PARTIALLY_FILLED', executedQty: '0.1', cummulativeQuoteQty: '20' }, 'unknown'],
    [{ status: 'FILLED', executedQty: '0.25', cummulativeQuoteQty: '-1' }, 'unknown'],
    [{}, 'unknown'],
  ])('%j is %s', (order, state) => {
    expect(classify('SOLUSDT', order).state).toBe(state);
  });

  it('flags a partial fill on an expired order', () => {
    const outcome = classify('SOLUSDT', {
      status: 'EXPIRED',
      executedQty: '0.1',
      cummulativeQuoteQty: '20',
    });
    expect(outcome).toMatchObject({ fill: { partial: true, qty: 0.1 } });
  });
});

describe('order routes', () => {
  let clock: number;
  let binance: FakeBinance;
  let app: ReturnType<typeof createApp>;

  const makeApp = () => createApp({ fetch: binance.fetch, now: () => clock });

  beforeEach(() => {
    clock = 1_000_000;
    binance = new FakeBinance();
    binance.serverTime = clock;
    app = makeApp();
  });

  const order = (body: Record<string, unknown>, e: Env = env, target = app) =>
    target.request('/order', { method: 'POST', headers, body: JSON.stringify(body) }, e);
  const poll = (id: string, pair = 'SOLUSDT') =>
    app.request(`/order/${id}?pair=${pair}`, { headers }, env);
  const valid = { cardId: 'a1b2c3d4e5f60718', attempt: 1, pair: 'SOLUSDT', quoteUsd: 50 };
  const id = 'a1b2c3d4e5f60718-1';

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
    expect(binance.calls).toHaveLength(0);
  });

  it('places a signed testnet MARKET buy and returns the fill', async () => {
    const res = await order(valid);
    expect(await res.json()).toEqual({
      status: 'filled',
      pair: 'SOLUSDT',
      qty: 0.25,
      quoteSpent: 50,
      avgPrice: 200,
      partial: false,
    });
    const call = binance.calls.find((c) => c.init?.method === 'POST');
    expect(call?.url.origin).toBe(BINANCE_TESTNET_URL);
    expect((call?.init?.headers as Record<string, string>)['X-MBX-APIKEY']).toBe('bn-key');
    expect(Object.fromEntries(call?.url.searchParams ?? [])).toMatchObject({
      symbol: 'SOLUSDT',
      side: 'BUY',
      type: 'MARKET',
      quoteOrderQty: '50.00',
      newClientOrderId: id,
      recvWindow: String(RECV_WINDOW_MS),
      timestamp: String(clock),
    });
    expect(call?.url.searchParams.get('signature')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('returns the IDs and execution time from the Binance placement response', async () => {
    binance.placement = () =>
      Response.json({
        ...FILLED,
        orderId: 3189295,
        transactTime: clock,
        fills: [{ tradeId: 725602 }, { tradeId: 725603 }],
      });
    const response = await order(valid);
    expect(await response.json()).toMatchObject({
      receipt: { orderId: '3189295', executedAt: clock, tradeIds: ['725602', '725603'] },
    });
    expect(binance.calls.some(({ url }) => url.pathname === '/api/v3/myTrades')).toBe(false);
  });

  it('reads the matching trade IDs when a fill is recovered by polling', async () => {
    binance.orders.set(id, { ...FILLED, orderId: 3189295, updateTime: clock - 1 });
    binance.trades = [
      { orderId: 123, id: 725601, time: clock + 1 },
      { orderId: 3189295, id: 725602, time: clock },
    ];
    const response = await poll(id);
    expect(await response.json()).toMatchObject({
      receipt: { orderId: '3189295', executedAt: clock, tradeIds: ['725602'] },
    });
    const query = binance.calls.find(({ url }) => url.pathname === '/api/v3/myTrades')?.url
      .searchParams;
    expect(query?.get('orderId')).toBe('3189295');
    expect(binance.placements).toHaveLength(0);
  });

  it('never sends a second order for a filled card attempt', async () => {
    await order(valid);
    expect(await (await order(valid)).json()).toMatchObject({ status: 'filled' });
    expect(binance.placements).toHaveLength(1);
  });

  it('sends one order when two identical requests race in the same isolate', async () => {
    const results = await Promise.all([order(valid), order(valid)]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(binance.placements).toHaveLength(1);
  });

  it('does not re-place an order another isolate already sent', async () => {
    await order(valid);
    const otherIsolate = makeApp();
    const res = await order(valid, env, otherIsolate);
    expect(await res.json()).toMatchObject({ status: 'filled' });
    expect(binance.placements).toHaveLength(1);
  });

  it('reports a Binance rejection and remembers it', async () => {
    binance.placement = () =>
      Response.json({ code: -2010, msg: 'Account has insufficient balance' }, { status: 400 });
    const res = await order(valid);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      status: 'failed',
      reason: 'Account has insufficient balance',
    });
    await order(valid);
    expect(binance.placements).toHaveLength(1);
  });

  it.each([
    ['a network failure', () => Promise.reject(new TypeError('network'))],
    ['a server error', () => new Response('oops', { status: 503 })],
    ['an unreadable success body', () => new Response('<html>', { status: 200 })],
  ])('keeps the attempt pending after %s', async (_name, placement) => {
    binance.placement = placement as Placement;
    const res = await order(valid);
    expect([res.status, await res.json()]).toEqual([202, { status: 'pending' }]);
  });

  it('settles a pending order by polling, without placing again', async () => {
    binance.placement = () => Promise.reject(new TypeError('network'));
    await order(valid);
    binance.orders.set(id, FILLED);
    const res = await poll(id);
    expect(await res.json()).toMatchObject({ status: 'filled' });
    expect(binance.placements).toHaveLength(1);
  });

  it('keeps an order pending while Binance still reports it as NEW', async () => {
    binance.placement = () => Promise.reject(new TypeError('network'));
    await order(valid);
    binance.orders.set(id, { status: 'NEW', executedQty: '0', cummulativeQuoteQty: '0' });
    expect((await poll(id)).status).toBe(202);
  });

  it('marks an unknown order failed only after the recv window on Binance time', async () => {
    binance.placement = () => Promise.reject(new TypeError('network'));
    await order(valid);
    binance.serverTime = clock + RECV_WINDOW_MS;
    expect((await poll(id)).status).toBe(202);
    binance.serverTime = clock + RECV_WINDOW_MS + SETTLE_MARGIN_MS;
    const res = await poll(id);
    expect([res.status, await res.json()]).toEqual([
      409,
      { status: 'failed', reason: 'order never reached Binance' },
    ]);
  });

  it('settles with the stored pair even if a poll names another one', async () => {
    binance.placement = () => Promise.reject(new TypeError('network'));
    await order(valid);
    binance.orders.set(id, FILLED);
    binance.serverTime = clock + RECV_WINDOW_MS + SETTLE_MARGIN_MS;
    const res = await poll(id, 'ETHUSDT');
    expect(await res.json()).toMatchObject({ status: 'filled', pair: 'SOLUSDT' });
  });

  it('keeps the attempt pending when Binance reports an unknown execution status', async () => {
    binance.placement = () =>
      Response.json({ code: -1007, msg: 'Timeout waiting for response' }, { status: 408 });
    expect((await order(valid)).status).toBe(202);
  });

  it('stays pending when the lookup itself fails', async () => {
    binance.placement = () => Promise.reject(new TypeError('network'));
    await order(valid);
    binance.lookupOverride = () => new Response('busy', { status: 503 });
    expect((await poll(id)).status).toBe(202);
  });

  it('never places when an order is only polled', async () => {
    await poll(id);
    expect(binance.placements).toHaveLength(0);
  });

  it('reports a partial fill as filled so the user does not buy twice', async () => {
    binance.placement = () =>
      Response.json({ status: 'EXPIRED', executedQty: '0.1', cummulativeQuoteQty: '20' });
    expect(await (await order(valid)).json()).toMatchObject({ status: 'filled', partial: true });
  });

  it('lets the user retry a failed card with the next attempt', async () => {
    binance.placement = () => Response.json({ code: -2010, msg: 'no balance' }, { status: 400 });
    await order(valid);
    binance.placement = () => Response.json(FILLED);
    expect(await (await order({ ...valid, attempt: 2 })).json()).toMatchObject({
      status: 'filled',
    });
  });

  it('caps orders per minute', async () => {
    for (let i = 0; i < MAX_ORDERS_PER_MINUTE; i++) {
      await order({ ...valid, cardId: `card${i}` });
    }
    expect((await order({ ...valid, cardId: 'onemore' })).status).toBe(429);
  });

  it('rejects malformed poll requests', async () => {
    expect((await poll('nope')).status).toBe(400);
    expect((await poll(id, 'SOL')).status).toBe(400);
  });

  it('lists non-zero testnet balances', async () => {
    const res = await app.request('/account', { headers }, env);
    expect(await res.json()).toEqual({
      balances: [
        { asset: 'USDT', free: 9950 },
        { asset: 'SOL', free: 0.25 },
      ],
    });
  });
});
