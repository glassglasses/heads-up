import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { HL_TESTNET_URL, cloidOf } from '../lib/hyperliquid';
import { HL_MAX_ORDERS_PER_MINUTE, HL_ORDER_TTL_MS, HL_SETTLE_MARGIN_MS } from './hl-order';

const ACCOUNT = '0xAbC0000000000000000000000000000000000001';
const env: Env = {
  APP_KEY: 'secret',
  HL_AGENT_KEY: '0x0123456789012345678901234567890123456789012345678901234567890123',
  HL_ACCOUNT: ACCOUNT,
};
const headers = { 'x-app-key': 'secret', 'content-type': 'application/json' };

type Json = Record<string, unknown>;

class FakeHyperliquid {
  exchanges: Json[] = [];
  infos: Json[] = [];
  orderStatus: Json = { status: 'unknownOid' };
  fills: Json[] = [];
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
            { name: 'ETH', szDecimals: 4 },
            { name: 'SOL', szDecimals: 2 },
          ],
        });
      case 'allMids':
        return Response.json({ BTC: '95000', ETH: '3000', SOL: '187.4' });
      case 'orderStatus':
        return Response.json(this.orderStatus);
      case 'userFills':
        return Response.json(this.fills);
      default:
        return new Response('', { status: 400 });
    }
  };
}

describe('POST /hl/order', () => {
  let hl: FakeHyperliquid;
  let clock: number;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    hl = new FakeHyperliquid();
    clock = 1_800_000_000_000;
    app = createApp({ fetch: hl.fetch, now: () => clock });
    vi.spyOn(console, 'error').mockImplementation(() => {});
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
      },
    ]);
  });

  it('refuses an asset that Hyperliquid does not list, without sending an order', async () => {
    const res = await order({ pair: 'NVDABUSDT' });
    expect([res.status, await res.json(), hl.exchanges.length]).toEqual([
      409,
      { status: 'failed', reason: 'NVDA is not listed on Hyperliquid testnet' },
      0,
    ]);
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
      { oid: 9, px: '190', sz: '0.1' },
      { oid: 9, px: '191', sz: '0.16' },
      { oid: 8, px: '1', sz: '5' },
    ];
    const body = (await (await order({})).json()) as Json;
    expect([body.status, body.qty, hl.exchanges.length]).toEqual(['filled', 0.26, 0]);
  });

  it('passes on a rejection from the exchange', async () => {
    hl.exchange = () =>
      Response.json({
        status: 'ok',
        response: {
          type: 'order',
          data: { statuses: [{ error: 'Insufficient margin to place order.' }] },
        },
      });
    const res = await order({});
    expect([res.status, await res.json()]).toEqual([
      409,
      { status: 'failed', reason: 'Insufficient margin to place order.' },
    ]);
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
