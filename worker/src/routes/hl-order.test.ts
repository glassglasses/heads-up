import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { HL_TESTNET_URL, agentAddressOf, cloidOf, type Hex } from '../lib/hyperliquid';
import {
  HL_EXPOSURE_CAP_USD,
  HL_MAX_ORDERS_PER_MINUTE,
  HL_ORDER_TTL_MS,
  HL_REPLY_DEADLINE_MS,
  HL_SETTLE_MARGIN_MS,
} from './hl-order';

const ACCOUNT = '0xAbC0000000000000000000000000000000000001';
const FILL_HASH = `0x${'1'.repeat(64)}`;
const AGENT_KEY: Hex = '0x0123456789012345678901234567890123456789012345678901234567890123';
const env: Env = { APP_KEY: 'secret', HL_AGENT_KEY: AGENT_KEY, HL_ACCOUNT: ACCOUNT };
const headers = { 'x-app-key': 'secret', 'content-type': 'application/json' };

type Json = Record<string, unknown>;

class FakeHyperliquid {
  exchanges: Json[] = [];
  infos: Json[] = [];
  orderStatus: Json = { status: 'unknownOid' };
  fills: Json[] = [];
  mids: Json = { BTC: '95000', SOL: '187.4', SHIB: '0.000048' };
  role: Json = {
    role: 'agent',
    data: { user: ACCOUNT },
  };
  totalNtlPos = '0.0';
  exchange: () => Response | Promise<Response> = () =>
    Response.json({
      status: 'ok',
      response: {
        type: 'order',
        data: { statuses: [{ filled: { totalSz: '0.26', avgPx: '190.1', oid: 7 } }] },
      },
    });

  fetch: typeof fetch = async (input, init) => {
    const url = String(input);
    // Anything but the testnet host would be a mainnet leak.
    if (!url.startsWith(`${HL_TESTNET_URL}/`)) throw new Error(`unexpected host: ${url}`);
    const body = JSON.parse(String(init?.body)) as Json;
    if (url === `${HL_TESTNET_URL}/exchange`) {
      this.exchanges.push(body);
      return this.exchange();
    }
    this.infos.push(body);
    switch (body.type) {
      case 'meta':
        return Response.json({
          universe: [
            { name: 'BTC', szDecimals: 5 },
            { name: 'SHIB', szDecimals: 2 },
            { name: 'SOL', szDecimals: 2 },
          ],
        });
      case 'allMids':
        return Response.json(this.mids);
      case 'orderStatus':
        return Response.json(this.orderStatus);
      case 'userFills':
        return Response.json(this.fills);
      case 'userRole':
        return Response.json(this.role);
      case 'clearinghouseState':
        return Response.json({ marginSummary: { totalNtlPos: this.totalNtlPos } });
      default:
        return new Response('', { status: 400 });
    }
  };
}

describe('Hyperliquid client', () => {
  it('only ever talks to the testnet', () => {
    expect(HL_TESTNET_URL).toBe('https://api.hyperliquid-testnet.xyz');
  });
});

describe('POST /hl/order', () => {
  let hl: FakeHyperliquid;
  let clock: number;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    hl = new FakeHyperliquid();
    hl.role = { role: 'agent', data: { user: ACCOUNT } };
    clock = 1_800_000_000_000;
    app = createApp({ fetch: hl.fetch, now: () => clock });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const order = (body: Json, withEnv: Env = env) =>
    app.request(
      '/hl/order',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          cardId: 'card1',
          attempt: 1,
          pair: 'SOLUSDT',
          quoteUsd: 50,
          ...body,
        }),
      },
      withEnv,
    );
  const poll = (id: string) =>
    app.request(`/hl/order/${id}?pair=SOLUSDT`, { headers: { 'x-app-key': 'secret' } }, env);

  it('is off until a testnet agent key and account are set', async () => {
    const res = await order({}, { APP_KEY: 'secret', HL_AGENT_KEY: 'nope', HL_ACCOUNT: ACCOUNT });
    expect([res.status, await res.json()]).toEqual([503, { error: 'hl_not_configured' }]);
  });

  it.each([
    [{ pair: 'FAKEUSDT' }],
    [{ quoteUsd: 5 }],
    [{ quoteUsd: 500 }],
    [{ attempt: 0 }],
    [{ cardId: 'bad id' }],
  ])('rejects %j', async (body) => {
    expect((await order(body)).status).toBe(400);
  });

  it('places a signed IOC buy above the mid, sized to the amount', async () => {
    const res = await order({});
    const sent = hl.exchanges[0] as {
      action: { orders: Json[] };
      nonce: number;
      expiresAfter: number;
      signature: Json;
    };
    expect(sent.action).toEqual({
      type: 'order',
      orders: [
        {
          a: 2,
          b: true,
          p: '196.77',
          s: '0.26',
          r: false,
          t: { limit: { tif: 'Ioc' } },
          c: await cloidOf('card1-1'),
        },
      ],
      grouping: 'na',
    });
    expect([sent.nonce, sent.expiresAfter - sent.nonce, Object.keys(sent.signature)]).toEqual([
      clock,
      HL_ORDER_TTL_MS,
      ['r', 's', 'v'],
    ]);
    expect([res.status, await res.json()]).toEqual([
      200,
      {
        status: 'filled',
        pair: 'SOLUSDT',
        qty: 0.26,
        avgPrice: 190.1,
        quoteSpent: 0.26 * 190.1,
        partial: false,
        receipt: { orderId: '7' },
      },
    ]);
  });

  it('includes the matching Hyperliquid fill hashes and time', async () => {
    hl.fills = [
      { oid: 8, px: '200', sz: '1', hash: `0x${'2'.repeat(64)}`, time: clock + 2 },
      { oid: 7, px: '190', sz: '0.1', hash: FILL_HASH, time: clock },
      { oid: 7, px: '190.2', sz: '0.1', hash: FILL_HASH, time: clock + 1 },
      { oid: 7, px: '190.2', sz: '0.06', hash: `0x${'0'.repeat(64)}`, time: clock + 1 },
    ];
    const body = await (await order({})).json();
    expect(body).toMatchObject({
      receipt: { orderId: '7', transactionHashes: [FILL_HASH], executedAt: clock + 1 },
    });
  });

  it('never reuses a nonce for two orders in the same millisecond', async () => {
    await order({ cardId: 'a' });
    await order({ cardId: 'b' });
    expect(hl.exchanges.map((e) => e.nonce)).toEqual([clock, clock + 1]);
  });

  it('refuses an asset that Hyperliquid does not list, without sending an order', async () => {
    const res = await order({ pair: 'NVDABUSDT' });
    expect([res.status, await res.json(), hl.exchanges.length]).toEqual([
      409,
      { status: 'failed', reason: 'NVDA is not listed on Hyperliquid testnet' },
      0,
    ]);
  });

  it('refuses a sub-cent coin whose limit price cannot be rounded close to the mid', async () => {
    const res = await order({ pair: 'SHIBUSDT' });
    expect([res.status, await res.json(), hl.exchanges.length]).toEqual([
      409,
      { status: 'failed', reason: 'no usable SHIB price' },
      0,
    ]);
  });

  it.each([['abc'], ['0'], [undefined]])('refuses a mid of %j', async (mid) => {
    hl.mids = { SOL: mid };
    const res = await order({});
    expect([res.status, hl.exchanges.length]).toEqual([409, 0]);
  });

  it('refuses an order that would take the account above the exposure cap', async () => {
    hl.totalNtlPos = String(HL_EXPOSURE_CAP_USD - 40);
    const res = await order({ quoteUsd: 50 });
    expect([res.status, await res.json(), hl.exchanges.length]).toEqual([
      409,
      {
        status: 'failed',
        reason: `exposure cap of $${HL_EXPOSURE_CAP_USD} reached on Hyperliquid testnet`,
        error: 'hl_exposure_cap',
      },
      0,
    ]);
  });

  it.each([
    ['450', 0],
    ['300', 2],
  ])('lets parallel orders through the cap one by one with %s held', async (held, passing) => {
    hl.totalNtlPos = held;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const filled = hl.exchange;
    hl.exchange = async () => {
      await gate;
      return filled();
    };
    let answered = 0;
    const requests = ['a', 'b', 'c', 'd', 'e'].map((cardId) =>
      Promise.resolve(order({ cardId, quoteUsd: 100 })).then((res) => {
        answered++;
        return res.status;
      }),
    );
    // Hold every passing order at the exchange until all five have been checked.
    await vi.waitFor(() => expect(answered + hl.exchanges.length).toBe(5));
    release();
    const statuses = await Promise.all(requests);
    expect([statuses.filter((s) => s === 200).length, hl.exchanges.length]).toEqual([
      passing,
      passing,
    ]);
  });

  it('frees the reservation once an order is done', async () => {
    hl.totalNtlPos = '400';
    await order({ cardId: 'a', quoteUsd: 100 });
    const next = await order({ cardId: 'b', quoteUsd: 100 });
    expect(next.status).toBe(200);
  });

  it('frees the reservation when sending throws', async () => {
    hl.totalNtlPos = '400';
    hl.exchange = () => Promise.reject(new Error('network'));
    await order({ cardId: 'a', quoteUsd: 100 });
    hl.exchange = new FakeHyperliquid().exchange;
    const next = await order({ cardId: 'b', quoteUsd: 100 });
    expect(next.status).toBe(200);
  });

  it('fails closed when the exposure cannot be read', async () => {
    hl.totalNtlPos = 'n/a';
    const res = await order({});
    expect([res.status, hl.exchanges.length]).toEqual([409, 0]);
  });

  it('refuses to sign when the key is not an agent of the configured account', async () => {
    hl.role = { role: 'agent', data: { user: '0x0000000000000000000000000000000000000002' } };
    const res = await order({});
    expect([res.status, await res.json(), hl.exchanges.length]).toEqual([
      503,
      { error: 'hl_misconfigured' },
      0,
    ]);
  });

  it('checks the role of the agent address derived from the key, once', async () => {
    await order({ cardId: 'a' });
    await order({ cardId: 'b' });
    const roles = hl.infos.filter((b) => b.type === 'userRole');
    expect(roles).toEqual([{ type: 'userRole', user: agentAddressOf(AGENT_KEY) }]);
  });

  it('sends one order for a repeated request', async () => {
    await order({});
    const again = await order({});
    expect([again.status, hl.exchanges.length]).toEqual([200, 1]);
  });

  it('reports an order that already exists instead of sending it again', async () => {
    hl.orderStatus = {
      status: 'order',
      order: { status: 'filled', order: { oid: 9, sz: '0', origSz: '0.26' } },
    };
    hl.fills = [
      { oid: 9, px: '190', sz: '0.1', hash: FILL_HASH, time: clock },
      { oid: 9, px: '191', sz: '0.16' },
      { oid: 8, px: '1', sz: '5' },
    ];
    const body = (await (await order({})).json()) as Json;
    expect([body.status, body.qty, body.receipt, hl.exchanges.length]).toEqual([
      'filled',
      0.26,
      { orderId: '9', executedAt: clock, transactionHashes: [FILL_HASH] },
      0,
    ]);
  });

  it('maps an exchange rejection to a fixed message, never the upstream text', async () => {
    hl.exchange = () =>
      Response.json({
        status: 'ok',
        response: {
          type: 'order',
          data: { statuses: [{ error: 'Insufficient margin to place order. asset=5 0xabc' }] },
        },
      });
    const res = await order({});
    expect([res.status, await res.json()]).toEqual([
      409,
      { status: 'failed', reason: 'not enough testnet margin' },
    ]);
  });

  it('hides an unknown upstream error behind a generic message', async () => {
    hl.exchange = () =>
      Response.json({ status: 'err', response: 'User 0x1234 something unexpected' });
    const body = (await (await order({})).json()) as Json;
    expect(body.reason).toBe('order rejected by Hyperliquid');
  });

  it('stays pending after a lost response, then fails once the action has expired', async () => {
    hl.exchange = () => Promise.reject(new Error('network'));
    const first = await order({});
    const early = await poll('card1-1');
    clock += HL_ORDER_TTL_MS + HL_SETTLE_MARGIN_MS;
    const late = await poll('card1-1');
    expect([first.status, early.status, late.status, await late.json()]).toEqual([
      202,
      202,
      409,
      { status: 'failed', reason: 'order never reached Hyperliquid' },
    ]);
  });

  it('answers pending before the plugin times out when Hyperliquid is slow', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    hl.exchange = () => new Promise<Response>(() => {});
    const res = order({});
    await vi.advanceTimersByTimeAsync(HL_REPLY_DEADLINE_MS);
    const settled = await res;
    expect([settled.status, await settled.json()]).toEqual([202, { status: 'pending' }]);
  });

  it('hands the running order to waitUntil when the deadline answers first', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const filled = hl.exchange;
    hl.exchange = async () => {
      await gate;
      return filled();
    };
    const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();
    const ctx = { waitUntil, passThroughOnException: () => {}, props: {} };
    const res = app.request(
      '/hl/order',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ cardId: 'slow', attempt: 1, pair: 'SOLUSDT', quoteUsd: 50 }),
      },
      env,
      ctx,
    );
    await vi.advanceTimersByTimeAsync(HL_REPLY_DEADLINE_MS);
    const answered = await res;
    release();
    const continued = (await waitUntil.mock.calls[0]?.[0]) as { body: Json };
    expect([answered.status, waitUntil.mock.calls.length, continued.body.status]).toEqual([
      202,
      1,
      'filled',
    ]);
  });

  it('limits orders per minute', async () => {
    for (let i = 1; i <= HL_MAX_ORDERS_PER_MINUTE; i++) await order({ cardId: `c${i}` });
    const res = await order({ cardId: 'over' });
    expect(res.status).toBe(429);
  });

  it('queries the account in lowercase', async () => {
    await order({});
    const status = hl.infos.find((b) => b.type === 'orderStatus');
    expect(status?.user).toBe(ACCOUNT.toLowerCase());
  });
});
