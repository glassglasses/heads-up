import { lexicon, type LexiconAsset } from '@heads-up/detector';
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import {
  agentAddressOf,
  cloidOf,
  createHyperliquidClient,
  exchangeMessage,
  formatPerpPrice,
  formatSize,
  orderAction,
  signTestnetAction,
  type Hex,
  type HyperliquidClient,
  type PerpAsset,
} from '../lib/hyperliquid';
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

// Hyperliquid rejects orders under $10 ("Order must have minimum value of $10", exchange endpoint docs).
export const HL_MIN_ORDER_USD = 10;
export const HL_MAX_ORDER_USD = 100;
export const HL_MAX_ORDERS_PER_MINUTE = 10;
/** Total open position notional the testnet account may reach through this app. */
export const HL_EXPOSURE_CAP_USD = 500;
/** An IOC buy priced this far above the mid behaves as a market order with bounded slippage. */
export const HL_SLIPPAGE = 0.05;
/** Sent as `expiresAfter`: past it the exchange drops the action, so a missing order is final. */
export const HL_ORDER_TTL_MS = 30_000;
export const HL_SETTLE_MARGIN_MS = 5_000;
/** Below the plugin's 8 s request timeout: past it the reply is "pending" and the plugin polls. */
export const HL_REPLY_DEADLINE_MS = 6_000;
const META_TTL_MS = 10 * 60_000;
const MINUTE_MS = 60_000;
const MAX_ATTEMPT = 9;
const CARD_ID = /^[A-Za-z0-9_]{1,32}$/;
const CLIENT_ORDER_ID = /^[A-Za-z0-9_]{1,32}-[1-9]$/;
const AGENT_KEY = /^0x[0-9a-fA-F]{64}$/;
const ACCOUNT = /^0x[0-9a-fA-F]{40}$/;
const STATUS_NAME = /^[A-Za-z]{1,40}$/;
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
  status: 200 | 202 | 409 | 429 | 502 | 503;
  body: Record<string, unknown>;
}

const PENDING: Reply = { status: 202, body: { status: 'pending' } };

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
  hash?: unknown;
  time?: unknown;
}

interface ExchangeResponse {
  status?: unknown;
  response?: unknown;
}

interface OrderStatusEntry {
  filled?: { totalSz?: unknown; avgPx?: unknown; oid?: unknown };
  resting?: unknown;
  error?: unknown;
}

interface UserRoleResponse {
  role?: unknown;
  data?: { user?: unknown };
}

interface ClearinghouseState {
  marginSummary?: { totalNtlPos?: unknown };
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

function reply(outcome: Outcome): Reply {
  if (outcome.state === 'filled') {
    return { status: 200, body: { status: 'filled', ...outcome.fill } };
  }
  if (outcome.state === 'failed') {
    return { status: 409, body: { status: 'failed', reason: outcome.reason } };
  }
  return PENDING;
}

function hlReceipt(orderId: string, fills: readonly UserFill[]): OrderReceipt {
  const transactionHashes = fills.flatMap(({ hash }) =>
    typeof hash === 'string' && /^0x(?!0{64}$)[0-9a-f]{64}$/i.test(hash) ? hash.toLowerCase() : [],
  );
  const executedAt = fills.reduce(
    (latest, fill) => Math.max(latest, executionTime(fill.time) ?? 0),
    0,
  );
  return {
    orderId,
    ...(executedAt === 0 ? {} : { executedAt }),
    ...(transactionHashes.length === 0
      ? {}
      : { transactionHashes: [...new Set(transactionHashes)] }),
  };
}

function fillOf(
  pair: string,
  qty: number,
  avgPrice: number,
  partial: boolean,
  receipt?: OrderReceipt,
): Outcome {
  if (!(qty > 0) || !(avgPrice > 0)) return { state: 'unknown' };
  const fill: Fill = {
    pair,
    qty,
    avgPrice,
    quoteSpent: qty * avgPrice,
    partial,
    ...(receipt === undefined ? {} : { receipt }),
  };
  return { state: 'filled', fill };
}

function withDeadline(work: Promise<Reply>): Promise<Reply> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const deadline = new Promise<Reply>((resolve) => {
    timer = setTimeout(() => resolve(PENDING), HL_REPLY_DEADLINE_MS);
  });
  return Promise.race([work, deadline]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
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
  let verifiedAgent: string | null = null;
  let lastNonce = 0;
  // Notional of orders between their exposure check and their outcome, in this isolate.
  let reservedUsd = 0;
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

  // Two orders signed in the same millisecond would otherwise share a nonce.
  const nextNonce = () => {
    lastNonce = Math.max(options.now(), lastNonce + 1);
    return lastNonce;
  };

  /** Fails closed when the key is not an API wallet of HL_ACCOUNT, before anything is signed. */
  const agentMatches = async (credentials: Credentials) => {
    const agent = agentAddressOf(credentials.agentKey);
    const key = `${agent}:${credentials.account}`;
    if (verifiedAgent === key) return true;
    const role = await client.info<UserRoleResponse>({ type: 'userRole', user: agent });
    const master = typeof role.data?.user === 'string' ? role.data.user.toLowerCase() : '';
    if (role.role !== 'agent' || master !== credentials.account) return false;
    verifiedAgent = key;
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

  const readFills = async (account: Hex, orderId: string, timeoutMs?: number) => {
    const fills = await client.info<(UserFill | null)[]>(
      { type: 'userFills', user: account },
      timeoutMs,
    );
    return (Array.isArray(fills) ? fills : []).filter(
      (fill): fill is UserFill => fill !== null && receiptId(fill.oid) === orderId,
    );
  };

  const filledFromFills = async (account: Hex, pair: string, orderId: string, partial: boolean) => {
    const mine = await readFills(account, orderId);
    const qty = mine.reduce((sum, f) => sum + Number(f.sz), 0);
    const cost = mine.reduce((sum, f) => sum + Number(f.sz) * Number(f.px), 0);
    return fillOf(pair, qty, qty > 0 ? cost / qty : 0, partial, hlReceipt(orderId, mine));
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
    const orderId = receiptId(order?.oid);
    if (found.status !== 'order' || orderId === undefined || status === 'open' || status === '') {
      return { state: 'unknown' } as const;
    }
    const executed = Number(order?.origSz) - Number(order?.sz);
    if (status === 'filled' || executed > SIZE_TOLERANCE) {
      return filledFromFills(credentials.account, pair, orderId, status !== 'filled');
    }
    const name = STATUS_NAME.test(status) ? status : 'rejected';
    return { state: 'failed', reason: `order ${name}` } as const;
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

  const exposureUsd = async (account: Hex) => {
    const state = await client.info<ClearinghouseState>({
      type: 'clearinghouseState',
      user: account,
    });
    return Number(state.marginSummary?.totalNtlPos);
  };

  const send = async (
    credentials: Credentials,
    id: string,
    request: HlOrderRequest,
    perp: PerpAsset,
    price: string,
    size: string,
  ): Promise<Reply> => {
    const action = orderAction({
      a: perp.index,
      b: true,
      p: price,
      s: size,
      r: false,
      t: { limit: { tif: 'Ioc' } },
      c: await cloidOf(id),
    });
    const nonce = nextNonce();
    const expiresAfter = nonce + HL_ORDER_TTL_MS;
    await store.put(id, { state: 'pending', sentAt: nonce, pair: request.pair });
    const signature = await signTestnetAction(credentials.agentKey, action, nonce, expiresAfter);
    const placed = await client.exchange<ExchangeResponse>({
      action,
      nonce,
      signature,
      expiresAfter,
    });
    if (placed.status !== 'ok') {
      return reply(
        await remember(id, { state: 'failed', reason: exchangeMessage(placed.response) }),
      );
    }
    const data = (placed.response as { data?: { statuses?: OrderStatusEntry[] } } | undefined)
      ?.data;
    const entry = data?.statuses?.[0];
    if (entry?.error !== undefined) {
      return reply(await remember(id, { state: 'failed', reason: exchangeMessage(entry.error) }));
    }
    if (!entry?.filled) return PENDING;
    const qty = Number(entry.filled.totalSz);
    const partial = qty < Number(size) - SIZE_TOLERANCE;
    const orderId = receiptId(entry.filled.oid);
    // Missing history metadata never changes a fill already confirmed by the exchange.
    const receipt =
      orderId === undefined
        ? undefined
        : hlReceipt(
            orderId,
            await readFills(credentials.account, orderId, RECEIPT_LOOKUP_MS).catch(() => []),
          );
    return reply(
      await remember(id, fillOf(request.pair, qty, Number(entry.filled.avgPx), partial, receipt)),
    );
  };

  const submit = async (
    credentials: Credentials,
    id: string,
    request: HlOrderRequest,
  ): Promise<Reply> => {
    const asset = byPair.get(request.pair);
    const coin = asset?.kind === 'crypto' ? asset.symbol : null;
    const perp = coin === null ? undefined : (await perpAssets()).get(coin);
    if (coin === null || !perp) {
      const name = asset?.symbol ?? request.pair;
      return reply(
        await remember(id, {
          state: 'failed',
          reason: `${name} is not listed on Hyperliquid testnet`,
        }),
      );
    }
    const mids = await client.info<Record<string, unknown>>({ type: 'allMids' });
    const mid = Number(mids[coin]);
    const price = formatPerpPrice(mid * (1 + HL_SLIPPAGE), perp.szDecimals);
    const size = formatSize(request.quoteUsd / mid, perp.szDecimals);
    // Rounding to the allowed decimals can push a sub-cent limit far above the mid.
    if (
      !(mid > 0) ||
      price === null ||
      size === null ||
      Number(price) > mid * (1 + 2 * HL_SLIPPAGE)
    ) {
      return reply(await remember(id, { state: 'failed', reason: `no usable ${coin} price` }));
    }
    const exposure = await exposureUsd(credentials.account);
    // Checked and reserved in one synchronous step after the read, so parallel orders queue up.
    const projected = exposure + reservedUsd + request.quoteUsd;
    if (!Number.isFinite(exposure) || projected > HL_EXPOSURE_CAP_USD) {
      const outcome = await remember(id, {
        state: 'failed',
        reason: `exposure cap of $${HL_EXPOSURE_CAP_USD} reached on Hyperliquid testnet`,
      });
      return { status: 409, body: { ...reply(outcome).body, error: 'hl_exposure_cap' } };
    }
    reservedUsd += request.quoteUsd;
    try {
      return await send(credentials, id, request, perp, price, size);
    } finally {
      reservedUsd -= request.quoteUsd;
    }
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
    if (!(await agentMatches(credentials))) {
      return { status: 503, body: { error: 'hl_misconfigured' } };
    }
    const existing = await lookup(credentials, id, request.pair);
    if (existing !== 'not_found') return reply(await remember(id, existing));
    if (!takeOrderSlot()) return { status: 429, body: { error: 'order_rate_limited' } };
    return submit(credentials, id, request);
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
          return PENDING;
        })
        .finally(() => inFlight.delete(id));
      inFlight.set(id, pending);
      try {
        // Keeps the order running after a deadline reply; absent outside the Workers runtime.
        c.executionCtx.waitUntil(pending);
      } catch {
        // No execution context in tests.
      }
    }
    const result = await withDeadline(pending);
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
