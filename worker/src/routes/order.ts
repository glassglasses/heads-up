import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { RECV_WINDOW_MS, createBinanceClient, type BinanceClient } from '../lib/binance';
import {
  executionTime,
  receiptId,
  RECEIPT_LOOKUP_MS,
  type OrderReceipt,
} from '../lib/order-receipt';
import {
  createMemoryOrderStore,
  type Fill,
  type OrderRecord,
  type OrderStore,
} from '../lib/order-store';

export const MIN_ORDER_USD = 5;
export const MAX_ORDER_USD = 100;
export const MAX_ORDERS_PER_MINUTE = 10;
export const SETTLE_MARGIN_MS = 2_000;
const MINUTE_MS = 60_000;
const MAX_ATTEMPT = 9;
const CARD_ID = /^[A-Za-z0-9_]{1,32}$/;
const CLIENT_ORDER_ID = /^[A-Za-z0-9_]{1,32}-[1-9]$/;
const PAIR = /^[A-Z0-9]{2,20}USDT$/;
const BINANCE_UNKNOWN_ORDER = -2013;
const TERMINAL_STATUSES = new Set([
  'FILLED',
  'CANCELED',
  'REJECTED',
  'EXPIRED',
  'EXPIRED_IN_MATCH',
]);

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
  orderId?: unknown;
  transactTime?: unknown;
  updateTime?: unknown;
  fills?: unknown;
}

interface BinanceTrade {
  id?: unknown;
  orderId?: unknown;
  time?: unknown;
}

interface BinanceBalance {
  asset?: unknown;
  free?: unknown;
}

type Outcome = OrderRecord | { state: 'unknown' };

interface Reply {
  status: 200 | 202 | 409 | 429;
  body: Record<string, unknown>;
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

function binanceReceipt(order: BinanceOrder): OrderReceipt | undefined {
  const orderId = receiptId(order.orderId);
  if (orderId === undefined) return;
  const executedAt = executionTime(order.transactTime) ?? executionTime(order.updateTime);
  const fills = Array.isArray(order.fills) ? (order.fills as ({ tradeId?: unknown } | null)[]) : [];
  const tradeIds = fills.flatMap((fill) => receiptId(fill?.tradeId) ?? []);
  return {
    orderId,
    ...(executedAt === undefined ? {} : { executedAt }),
    ...(tradeIds.length === 0 ? {} : { tradeIds: [...new Set(tradeIds)] }),
  };
}

async function addBinanceTrades(client: BinanceClient, fill: Fill): Promise<void> {
  const receipt = fill.receipt;
  if (receipt === undefined || receipt.tradeIds !== undefined) return;
  const found = await client.signed<(BinanceTrade | null)[]>(
    'GET',
    '/api/v3/myTrades',
    { symbol: fill.pair, orderId: receipt.orderId },
    RECEIPT_LOOKUP_MS,
  );
  if (!found.ok || !Array.isArray(found.data)) return;
  const trades = found.data.filter((trade) => receiptId(trade?.orderId) === receipt.orderId);
  const tradeIds = trades.flatMap((trade) => receiptId(trade?.id) ?? []);
  const executedAt = trades.reduce((latest, trade) => {
    return Math.max(latest, executionTime(trade?.time) ?? 0);
  }, 0);
  if (tradeIds.length > 0) receipt.tradeIds = [...new Set(tradeIds)];
  if (executedAt > 0) receipt.executedAt = executedAt;
}

export function classify(pair: string, order: BinanceOrder): Outcome {
  const status = typeof order.status === 'string' ? order.status : '';
  if (!TERMINAL_STATUSES.has(status)) return { state: 'unknown' };
  const qty = Number(order.executedQty);
  const quoteSpent = Number(order.cummulativeQuoteQty);
  if (qty > 0 && quoteSpent > 0) {
    const receipt = binanceReceipt(order);
    const fill: Fill = {
      pair,
      qty,
      quoteSpent,
      avgPrice: quoteSpent / qty,
      partial: status !== 'FILLED',
      ...(receipt === undefined ? {} : { receipt }),
    };
    return { state: 'filled', fill };
  }
  if (status === 'FILLED') return { state: 'unknown' };
  return { state: 'failed', reason: `order ${status.toLowerCase()}` };
}

function reply(outcome: Outcome): Reply {
  if (outcome.state === 'filled')
    return { status: 200, body: { status: 'filled', ...outcome.fill } };
  if (outcome.state === 'failed') {
    return { status: 409, body: { status: 'failed', reason: outcome.reason } };
  }
  return { status: 202, body: { status: 'pending' } };
}

export interface OrderRouteOptions {
  fetch: typeof fetch;
  now: () => number;
  store?: OrderStore;
}

export function orderRoutes(options: OrderRouteOptions) {
  const store = options.store ?? createMemoryOrderStore();
  const inFlight = new Map<string, Promise<Reply>>();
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

  const remember = async (id: string, outcome: Outcome) => {
    if (outcome.state !== 'unknown') await store.put(id, outcome);
    return outcome;
  };

  const lookup = async (client: BinanceClient, id: string, pair: string) => {
    const found = await client.signed<BinanceOrder>('GET', '/api/v3/order', {
      symbol: pair,
      origClientOrderId: id,
    });
    if (found.ok) {
      const outcome = classify(pair, found.data);
      if (outcome.state === 'filled') await addBinanceTrades(client, outcome.fill);
      return outcome;
    }
    if (found.error.code === BINANCE_UNKNOWN_ORDER) return 'not_found' as const;
    return { state: 'unknown' } as const;
  };

  const settle = async (client: BinanceClient, id: string, pair: string): Promise<Outcome> => {
    const record = await store.get(id);
    if (record && record.state !== 'pending') return record;
    const found = await lookup(client, id, record?.state === 'pending' ? record.pair : pair);
    if (found !== 'not_found') return remember(id, found);
    if (record?.state !== 'pending') return { state: 'unknown' };
    const serverTime = await client.serverTime();
    if (serverTime < record.sentAt + RECV_WINDOW_MS + SETTLE_MARGIN_MS) return { state: 'unknown' };
    return remember(id, { state: 'failed', reason: 'order never reached Binance' });
  };

  const place = async (
    client: BinanceClient,
    id: string,
    request: OrderRequest,
  ): Promise<Reply> => {
    const record = await store.get(id);
    if (record) return reply(await settle(client, id, request.pair).catch(() => record));
    const existing = await lookup(client, id, request.pair);
    if (existing !== 'not_found') return reply(await remember(id, existing));
    if (!takeOrderSlot()) return { status: 429, body: { error: 'order_rate_limited' } };
    await store.put(id, { state: 'pending', sentAt: options.now(), pair: request.pair });
    const placed = await client.signed<BinanceOrder>('POST', '/api/v3/order', {
      symbol: request.pair,
      side: 'BUY',
      type: 'MARKET',
      quoteOrderQty: request.quoteUsd.toFixed(2),
      newClientOrderId: id,
      newOrderRespType: 'FULL',
    });
    if (placed.ok) return reply(await remember(id, classify(request.pair, placed.data)));
    if (placed.error.uncertain) return reply({ state: 'unknown' });
    return reply(await remember(id, { state: 'failed', reason: placed.error.message }));
  };

  route.post('/order', async (c) => {
    c.header('cache-control', 'no-store');
    const client = clientFor(c.env);
    if (!client) return c.json({ error: 'orders_not_configured' }, 503);
    const request = parseRequest(await c.req.json().catch(() => null));
    if (!request) return c.json({ error: 'invalid_order' }, 400);
    const id = `${request.cardId}-${request.attempt}`;
    let pending = inFlight.get(id);
    if (!pending) {
      pending = place(client, id, request)
        .catch((): Reply => ({ status: 202, body: { status: 'pending' } }))
        .finally(() => inFlight.delete(id));
      inFlight.set(id, pending);
    }
    const result = await pending;
    return c.json(result.body, result.status);
  });

  route.get('/order/:id', async (c) => {
    c.header('cache-control', 'no-store');
    const client = clientFor(c.env);
    if (!client) return c.json({ error: 'orders_not_configured' }, 503);
    const id = c.req.param('id');
    const pair = c.req.query('pair') ?? '';
    if (!CLIENT_ORDER_ID.test(id) || !PAIR.test(pair))
      return c.json({ error: 'invalid_order' }, 400);
    const result = reply(
      await settle(client, id, pair).catch((): Outcome => ({ state: 'unknown' })),
    );
    return c.json(result.body, result.status);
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
      .filter((b) => typeof b.asset === 'string')
      .map((b) => ({ asset: b.asset as string, free: Number(b.free) }))
      .filter((b) => b.free > 0);
    return c.json({ balances });
  });

  return route;
}
