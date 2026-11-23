import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { RECV_WINDOW_MS, createBinanceClient, type BinanceClient } from '../lib/binance';
import { createMemoryOrderStore, type Fill, type OrderStore } from '../lib/order-store';

export const MIN_ORDER_USD = 5;
export const MAX_ORDER_USD = 100;
export const MAX_ORDERS_PER_MINUTE = 10;
export const SETTLE_MARGIN_MS = 2_000;
const MINUTE_MS = 60_000;
const MAX_ATTEMPT = 9;
const CARD_ID = /^[A-Za-z0-9_]{1,32}$/;
const PAIR = /^[A-Z0-9]{2,20}USDT$/;
const BINANCE_UNKNOWN_ORDER = -2013;

interface OrderRequest {
  cardId: string;
  attempt: number;
  pair: string;
  quoteUsd: number;
}

interface BinanceOrder {
  status?: unknown;
  executedQty?: unknown;
  cummulativeQuoteQty?: unknown;
}

interface BinanceBalance {
  asset?: unknown;
  free?: unknown;
}

function parseRequest(body: unknown): OrderRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { cardId, attempt, pair, quoteUsd } = body as Record<string, unknown>;
  if (typeof cardId !== 'string' || !CARD_ID.test(cardId)) return null;
  if (!Number.isInteger(attempt) || (attempt as number) < 1 || (attempt as number) > MAX_ATTEMPT) {
    return null;
  }
  if (typeof pair !== 'string' || !PAIR.test(pair)) return null;
  if (typeof quoteUsd !== 'number' || quoteUsd < MIN_ORDER_USD || quoteUsd > MAX_ORDER_USD) {
    return null;
  }
  return { cardId, attempt: attempt as number, pair, quoteUsd };
}

function toFill(pair: string, order: BinanceOrder): Fill | null {
  const qty = Number(order.executedQty);
  const quoteSpent = Number(order.cummulativeQuoteQty);
  if (order.status !== 'FILLED' || !(qty > 0) || !(quoteSpent > 0)) return null;
  return { pair, qty, quoteSpent, avgPrice: quoteSpent / qty };
}

export interface OrderRouteOptions {
  fetch: typeof fetch;
  now: () => number;
  store?: OrderStore;
}

export function orderRoutes(options: OrderRouteOptions) {
  const store = options.store ?? createMemoryOrderStore();
  let windowStart = 0;
  let ordersInWindow = 0;
  const route = new Hono<AppEnv>();

  const clientFor = (env: AppEnv['Bindings']): BinanceClient | null => {
    if (!env.BINANCE_TESTNET_API_KEY || !env.BINANCE_TESTNET_SECRET) return null;
    return createBinanceClient(
      options.fetch,
      { apiKey: env.BINANCE_TESTNET_API_KEY, secret: env.BINANCE_TESTNET_SECRET },
      options.now,
    );
  };

  const takeOrderSlot = () => {
    const t = options.now();
    if (t - windowStart >= MINUTE_MS) {
      windowStart = t;
      ordersInWindow = 0;
    }
    if (ordersInWindow >= MAX_ORDERS_PER_MINUTE) return false;
    ordersInWindow++;
    return true;
  };

  const settlePending = async (client: BinanceClient, id: string, pair: string, sentAt: number) => {
    const lookup = await client.signed<BinanceOrder>('GET', '/api/v3/order', {
      symbol: pair,
      origClientOrderId: id,
    });
    if (lookup.ok) {
      const fill = toFill(pair, lookup.data);
      const record = fill
        ? ({ state: 'filled', fill } as const)
        : ({ state: 'failed', reason: `order ${String(lookup.data.status)}` } as const);
      await store.put(id, record);
      return record;
    }
    if (lookup.error.code !== BINANCE_UNKNOWN_ORDER) return null;
    const serverTime = await client.serverTime();
    if (serverTime < sentAt + RECV_WINDOW_MS + SETTLE_MARGIN_MS) return null;
    const record = { state: 'failed', reason: 'order never reached Binance' } as const;
    await store.put(id, record);
    return record;
  };

  route.post('/order', async (c) => {
    c.header('cache-control', 'no-store');
    const client = clientFor(c.env);
    if (!client) return c.json({ error: 'orders_not_configured' }, 503);
    const request = parseRequest(await c.req.json().catch(() => null));
    if (!request) return c.json({ error: 'invalid_order' }, 400);
    const id = `${request.cardId}-${request.attempt}`;

    const existing = await store.get(id);
    if (existing?.state === 'filled') return c.json({ status: 'filled', ...existing.fill });
    if (existing?.state === 'failed') {
      return c.json({ status: 'failed', reason: existing.reason }, 409);
    }
    if (existing?.state === 'pending') {
      const settled = await settlePending(client, id, existing.pair, existing.sentAt).catch(
        () => null,
      );
      if (!settled) return c.json({ status: 'pending' }, 202);
      return settled.state === 'filled'
        ? c.json({ status: 'filled', ...settled.fill })
        : c.json({ status: 'failed', reason: settled.reason }, 409);
    }

    if (!takeOrderSlot()) return c.json({ error: 'order_rate_limited' }, 429);
    const sentAt = options.now();
    await store.put(id, { state: 'pending', sentAt, pair: request.pair });
    const placed = await client.signed<BinanceOrder>('POST', '/api/v3/order', {
      symbol: request.pair,
      side: 'BUY',
      type: 'MARKET',
      quoteOrderQty: request.quoteUsd.toFixed(2),
      newClientOrderId: id,
      newOrderRespType: 'FULL',
    });
    if (!placed.ok) {
      if (placed.error.status === 0 || placed.error.status >= 500) {
        return c.json({ status: 'pending' }, 202);
      }
      await store.put(id, { state: 'failed', reason: placed.error.message });
      return c.json({ status: 'failed', reason: placed.error.message }, 409);
    }
    const fill = toFill(request.pair, placed.data);
    if (!fill) {
      const reason = `order ${String(placed.data.status)}`;
      await store.put(id, { state: 'failed', reason });
      return c.json({ status: 'failed', reason }, 409);
    }
    await store.put(id, { state: 'filled', fill });
    return c.json({ status: 'filled', ...fill });
  });

  route.get('/account', async (c) => {
    c.header('cache-control', 'no-store');
    const client = clientFor(c.env);
    if (!client) return c.json({ error: 'orders_not_configured' }, 503);
    const result = await client.signed<{ balances?: BinanceBalance[] }>('GET', '/api/v3/account', {
      omitZeroBalances: 'true',
    });
    if (!result.ok) return c.json({ error: 'account_upstream' }, 502);
    const balances = (result.data.balances ?? [])
      .map((b) => ({ asset: String(b.asset), free: Number(b.free) }))
      .filter((b) => b.free > 0);
    return c.json({ balances });
  });

  return route;
}
