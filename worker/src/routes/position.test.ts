import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';

const env: Env = {
  APP_KEY: 'secret',
  BINANCE_TESTNET_API_KEY: 'bn-key',
  BINANCE_TESTNET_SECRET: 'bn-secret',
};
const headers = { 'x-app-key': 'secret' };

const TRADES = [
  {
    id: 7,
    qty: '0.25',
    quoteQty: '50.00',
    commission: '0',
    commissionAsset: 'BNB',
    isBuyer: true,
    time: 1,
  },
];
const ACCOUNT = { balances: [{ asset: 'SOL', free: '0.20', locked: '0.05' }] };

function appWith(routes: Record<string, () => Response>) {
  const calls: URL[] = [];
  const app = createApp({
    now: () => 1_000,
    fetch: async (input) => {
      const url = new URL(String(input));
      calls.push(url);
      const handler = routes[url.pathname];
      return handler ? handler() : Response.json({ code: -1, msg: 'unexpected' }, { status: 400 });
    },
  });
  return { app, calls };
}

const ok = {
  '/api/v3/account': () => Response.json(ACCOUNT),
  '/api/v3/myTrades': () => Response.json(TRADES),
};

describe('GET /position/:pair', () => {
  it('returns the held quantity and average price from the account trades', async () => {
    const { app } = appWith(ok);
    const res = await app.request('/position/SOLUSDT', { headers }, env);
    expect([res.status, await res.json()]).toEqual([200, { qty: 0.25, avgPrice: 200 }]);
  });

  it('signs both read-only calls and asks for the pair trades', async () => {
    const { app, calls } = appWith(ok);
    await app.request('/position/SOLUSDT', { headers }, env);
    const trades = calls.find((u) => u.pathname === '/api/v3/myTrades');
    expect(trades?.searchParams.get('symbol')).toBe('SOLUSDT');
    expect(calls.every((u) => u.searchParams.has('signature'))).toBe(true);
  });

  it('returns a zero quantity when nothing is held', async () => {
    const { app } = appWith({ ...ok, '/api/v3/myTrades': () => Response.json([]) });
    const res = await app.request('/position/SOLUSDT', { headers }, env);
    expect(await res.json()).toEqual({ qty: 0 });
  });

  it('answers 502 when Binance fails', async () => {
    const { app } = appWith({ ...ok, '/api/v3/myTrades': () => new Response('', { status: 500 }) });
    const res = await app.request('/position/SOLUSDT', { headers }, env);
    expect(res.status).toBe(502);
  });

  it('answers 502 when the account call fails', async () => {
    const { app } = appWith({ ...ok, '/api/v3/account': () => new Response('', { status: 500 }) });
    const res = await app.request('/position/SOLUSDT', { headers }, env);
    expect(res.status).toBe(502);
  });

  it('drops malformed trade rows and caps the quantity at the balance', async () => {
    const { app } = appWith({
      '/api/v3/account': () => Response.json({ balances: [{ asset: 'SOL', free: '0.1' }] }),
      '/api/v3/myTrades': () => Response.json([...TRADES, { id: 8, qty: 'x', isBuyer: true }]),
    });
    const res = await app.request('/position/SOLUSDT', { headers }, env);
    expect(await res.json()).toEqual({ qty: 0.1, avgPrice: 200 });
  });

  it('answers 503 without testnet keys', async () => {
    const { app } = appWith(ok);
    const res = await app.request('/position/SOLUSDT', { headers }, { APP_KEY: 'secret' });
    expect([res.status, await res.json()]).toEqual([503, { error: 'orders_not_configured' }]);
  });

  it('rejects an invalid pair before calling Binance', async () => {
    const { app, calls } = appWith(ok);
    const res = await app.request('/position/sol', { headers }, env);
    expect([res.status, calls.length]).toEqual([400, 0]);
  });

  it('requires the app key', async () => {
    const { app } = appWith(ok);
    const res = await app.request('/position/SOLUSDT', {}, env);
    expect(res.status).toBe(401);
  });
});
