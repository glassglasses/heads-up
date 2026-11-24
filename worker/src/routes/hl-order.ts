import { lexicon, type LexiconAsset } from '@heads-up/detector';
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import {
  cloidOf,
  createHyperliquidClient,
  formatPerpPrice,
  formatSize,
  orderAction,
  signTestnetAction,
  type Hex,
  type HyperliquidClient,
  type PerpAsset,
} from '../lib/hyperliquid';
import {
  createMemoryOrderStore,
  type Fill,
  type OrderRecord,
  type OrderStore,
} from '../lib/order-store';

// Hyperliquid rejects orders under $10 ("Order must have minimum value of $10", exchange endpoint docs).
export const HL_MIN_ORDER_USD = 10;
export const HL_MAX_ORDER_USD = 100;
export const HL_MAX_ORDERS_PER_MINUTE = 10;
/** An IOC buy priced this far above the mid behaves as a market order with bounded slippage. */
export const HL_SLIPPAGE = 0.05;
/** Sent as `expiresAfter`: past it the exchange drops the action, so a missing order is final. */
export const HL_ORDER_TTL_MS = 30_000;
export const HL_SETTLE_MARGIN_MS = 5_000;
const META_TTL_MS = 10 * 60_000;
const MINUTE_MS = 60_000;
const MAX_ATTEMPT = 9;
const MAX_REASON_CHARS = 120;
const CARD_ID = /^[A-Za-z0-9_]{1,32}$/;
const CLIENT_ORDER_ID = /^[A-Za-z0-9_]{1,32}-[1-9]$/;
const AGENT_KEY = /^0x[0-9a-fA-F]{64}$/;
const ACCOUNT = /^0x[0-9a-fA-F]{40}$/;
const SIZE_TOLERANCE = 1e-9;

const byPair = new Map<string, LexiconAsset>(lexicon.map((asset) => [asset.pair, asset]));

interface HlOrderRequest {
  cardId: string;
  attempt: number;
  pair: string;
  quoteUsd: number;
}

interface Credentials {
  agentKey: Hex;
  account: Hex;
}

type Outcome = OrderRecord | { state: 'unknown' };

interface Reply {
  status: 200 | 202 | 409 | 429;
  body: Record<string, unknown>;
}

interface MetaResponse {
  universe?: { name?: unknown; szDecimals?: unknown; isDelisted?: unknown }[];
}

interface OrderStatusResponse {
  status?: unknown;
  order?: { status?: unknown; order?: { oid?: unknown; sz?: unknown; origSz?: unknown } };
}

interface UserFill {
  oid?: unknown;
  px?: unknown;
  sz?: unknown;
}

interface ExchangeResponse {
  status?: unknown;
  response?: unknown;
}

interface OrderStatusEntry {
  filled?: { totalSz?: unknown; avgPx?: unknown };
  resting?: unknown;
  error?: unknown;
}

function parseRequest(body: unknown): HlOrderRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { cardId, attempt, pair, quoteUsd } = body as Record<string, unknown>;
  if (typeof cardId !== 'string' || !CARD_ID.test(cardId)) return null;
  if (!Number.isInteger(attempt) || (attempt as number) < 1 || (attempt as number) > MAX_ATTEMPT) {
    return null;
  }
  if (typeof pair !== 'string' || !byPair.has(pair)) return null;
  if (typeof quoteUsd !== 'number' || quoteUsd < HL_MIN_ORDER_USD || quoteUsd > HL_MAX_ORDER_USD) {
    return null;
  }
  return { cardId, attempt: attempt as number, pair, quoteUsd };
}

function credentialsOf(env: AppEnv['Bindings']): Credentials | null {
  const key = env.HL_AGENT_KEY ?? '';
  const account = env.HL_ACCOUNT ?? '';
  if (!AGENT_KEY.test(key) || !ACCOUNT.test(account)) return null;
  // The signing docs ask for lowercase addresses.
  return { agentKey: key as Hex, account: account.toLowerCase() as Hex };
}

function reason(text: unknown): string {
  const line = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return (line || 'order rejected').slice(0, MAX_REASON_CHARS);
}

function reply(outcome: Outcome): Reply {
  if (outcome.state === 'filled') {
    return { status: 200, body: { status: 'filled', ...outcome.fill } };
  }
  if (outcome.state === 'failed') {
    return { status: 409, body: { status: 'failed', reason: outcome.reason } };
  }
  return { status: 202, body: { status: 'pending' } };
}

function fillOf(pair: string, qty: number, avgPrice: number, partial: boolean): Outcome {
  if (!(qty > 0) || !(avgPrice > 0)) return { state: 'unknown' };
  const fill: Fill = { pair, qty, avgPrice, quoteSpent: qty * avgPrice, partial };
  return { state: 'filled', fill };
}

export interface HlOrderRouteOptions {
  fetch: typeof fetch;
  now: () => number;
  store?: OrderStore;
}

export function hlOrderRoutes(options: HlOrderRouteOptions) {
  const store = options.store ?? createMemoryOrderStore();
  const client: HyperliquidClient = createHyperliquidClient(options.fetch);
  const inFlight = new Map<string, Promise<Reply>>();
  let meta: { at: number; assets: Map<string, PerpAsset> } | null = null;
  let windowStart = 0;
  let ordersInWindow = 0;
  const route = new Hono<AppEnv>();

  const takeOrderSlot = () => {
    const t = options.now();
    if (t - windowStart >= MINUTE_MS) {
      windowStart = t;
      ordersInWindow = 0;
    }
    if (ordersInWindow >= HL_MAX_ORDERS_PER_MINUTE) return false;
    ordersInWindow++;
    return true;
  };

  const perpAssets = async () => {
    if (meta && options.now() - meta.at < META_TTL_MS) return meta.assets;
    const response = await client.info<MetaResponse>({ type: 'meta' });
    const assets = new Map<string, PerpAsset>();
    (response.universe ?? []).forEach((entry, index) => {
      if (typeof entry.name !== 'string' || typeof entry.szDecimals !== 'number') return;
      if (entry.isDelisted === true) return;
      assets.set(entry.name, { index, szDecimals: entry.szDecimals });
    });
    meta = { at: options.now(), assets };
    return assets;
  };

  const remember = async (id: string, outcome: Outcome) => {
    if (outcome.state !== 'unknown') await store.put(id, outcome);
    return outcome;
  };

  const filledFromFills = async (account: Hex, pair: string, oid: number, partial: boolean) => {
    const fills = await client.info<UserFill[]>({ type: 'userFills', user: account });
    const mine = (Array.isArray(fills) ? fills : []).filter((f) => f.oid === oid);
    const qty = mine.reduce((sum, f) => sum + Number(f.sz), 0);
    const cost = mine.reduce((sum, f) => sum + Number(f.sz) * Number(f.px), 0);
    return fillOf(pair, qty, qty > 0 ? cost / qty : 0, partial);
  };

  const lookup = async (credentials: Credentials, id: string, pair: string) => {
    const found = await client.info<OrderStatusResponse>({
      type: 'orderStatus',
      user: credentials.account,
      oid: await cloidOf(id),
    });
    if (found.status === 'unknownOid') return 'not_found' as const;
    const status = typeof found.order?.status === 'string' ? found.order.status : '';
    const order = found.order?.order;
    const oid = typeof order?.oid === 'number' ? order.oid : null;
    if (found.status !== 'order' || oid === null || status === 'open' || status === '') {
      return { state: 'unknown' } as const;
    }
    const executed = Number(order?.origSz) - Number(order?.sz);
    if (status === 'filled' || executed > SIZE_TOLERANCE) {
      return filledFromFills(credentials.account, pair, oid, status !== 'filled');
    }
    return { state: 'failed', reason: `order ${status}` } as const;
  };

  const settle = async (credentials: Credentials, id: string, pair: string): Promise<Outcome> => {
    const record = await store.get(id);
    if (record && record.state !== 'pending') return record;
    const found = await lookup(credentials, id, record?.state === 'pending' ? record.pair : pair);
    if (found !== 'not_found') return remember(id, found);
    if (record?.state !== 'pending') return { state: 'unknown' };
    if (options.now() < record.sentAt + HL_ORDER_TTL_MS + HL_SETTLE_MARGIN_MS) {
      return { state: 'unknown' };
    }
    return remember(id, { state: 'failed', reason: 'order never reached Hyperliquid' });
  };

  const submit = async (
    credentials: Credentials,
    id: string,
    request: HlOrderRequest,
  ): Promise<Outcome> => {
    const asset = byPair.get(request.pair);
    const coin = asset?.kind === 'crypto' ? asset.symbol : null;
    const perp = coin === null ? undefined : (await perpAssets()).get(coin);
    if (coin === null || !perp) {
      return remember(id, {
        state: 'failed',
        reason: `${asset?.symbol ?? request.pair} is not listed on Hyperliquid testnet`,
      });
    }
    const mids = await client.info<Record<string, unknown>>({ type: 'allMids' });
    const mid = Number(mids[coin]);
    const size = formatSize(request.quoteUsd / mid, perp.szDecimals);
    const price = formatPerpPrice(mid * (1 + HL_SLIPPAGE), perp.szDecimals);
    if (size === null || price === null) {
      return remember(id, { state: 'failed', reason: `no usable ${coin} price` });
    }
    const action = orderAction({
      a: perp.index,
      b: true,
      p: price,
      s: size,
      r: false,
      t: { limit: { tif: 'Ioc' } },
      c: await cloidOf(id),
    });
    const nonce = options.now();
    const expiresAfter = nonce + HL_ORDER_TTL_MS;
    await store.put(id, { state: 'pending', sentAt: nonce, pair: request.pair });
    const signature = await signTestnetAction(credentials.agentKey, action, nonce, expiresAfter);
    const placed = await client.exchange<ExchangeResponse>({
      action,
      nonce,
      signature,
      expiresAfter,
    });
    if (placed.status !== 'ok')
      return remember(id, { state: 'failed', reason: reason(placed.response) });
    const data = (placed.response as { data?: { statuses?: OrderStatusEntry[] } } | undefined)
      ?.data;
    const entry = data?.statuses?.[0];
    if (entry?.error !== undefined)
      return remember(id, { state: 'failed', reason: reason(entry.error) });
    if (!entry?.filled) return { state: 'unknown' };
    const qty = Number(entry.filled.totalSz);
    const partial = qty < Number(size) - SIZE_TOLERANCE;
    return remember(id, fillOf(request.pair, qty, Number(entry.filled.avgPx), partial));
  };

  const place = async (
    credentials: Credentials,
    id: string,
    request: HlOrderRequest,
  ): Promise<Reply> => {
    const record = await store.get(id);
    if (record) {
      return reply(await settle(credentials, id, request.pair).catch((): Outcome => record));
    }
    const existing = await lookup(credentials, id, request.pair);
    if (existing !== 'not_found') return reply(await remember(id, existing));
    if (!takeOrderSlot()) return { status: 429, body: { error: 'order_rate_limited' } };
    return reply(await submit(credentials, id, request));
  };

  route.post('/hl/order', async (c) => {
    c.header('cache-control', 'no-store');
    const credentials = credentialsOf(c.env);
    if (!credentials) return c.json({ error: 'hl_not_configured' }, 503);
    const request = parseRequest(await c.req.json().catch(() => null));
    if (!request) return c.json({ error: 'invalid_order' }, 400);
    const id = `${request.cardId}-${request.attempt}`;
    let pending = inFlight.get(id);
    if (!pending) {
      pending = place(credentials, id, request)
        .catch((err: unknown): Reply => {
          console.error('hyperliquid order error', err instanceof Error ? err.name : 'unknown');
          return { status: 202, body: { status: 'pending' } };
        })
        .finally(() => inFlight.delete(id));
      inFlight.set(id, pending);
    }
    const result = await pending;
    return c.json(result.body, result.status);
  });

  route.get('/hl/order/:id', async (c) => {
    c.header('cache-control', 'no-store');
    const credentials = credentialsOf(c.env);
    if (!credentials) return c.json({ error: 'hl_not_configured' }, 503);
    const id = c.req.param('id');
    const pair = c.req.query('pair') ?? '';
    if (!CLIENT_ORDER_ID.test(id) || !byPair.has(pair)) {
      return c.json({ error: 'invalid_order' }, 400);
    }
    const result = reply(
      await settle(credentials, id, pair).catch((): Outcome => ({ state: 'unknown' })),
    );
    return c.json(result.body, result.status);
  });

  return route;
}
