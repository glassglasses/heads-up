import { isCandle, type Candle } from './chart/candles.ts';
import type { Holding, Odds, QuoteView } from './cards/format.ts';
import type { Venue } from './config.ts';
import type { GameOutcome, MarketOdds, OddsChart } from './odds/format.ts';

export interface OrderReceipt {
  orderId: string;
  executedAt?: number;
  tradeIds?: string[];
  transactionHashes?: string[];
}

export interface OrderFill {
  pair: string;
  qty: number;
  avgPrice: number;
  quoteSpent: number;
  partial: boolean;
  receipt?: OrderReceipt;
}

export type OrderResult =
  | { status: 'filled'; fill: OrderFill }
  | { status: 'pending' }
  | { status: 'failed'; reason: string };

export interface OrderRequest {
  cardId: string;
  attempt: number;
  pair: string;
  quoteUsd: number;
  venue: Venue;
}

const ORDER_PATHS: Record<Venue, string> = { binance: '/order', hyperliquid: '/hl/order' };

export interface WhyRequest {
  symbol: string;
  name: string;
  kind: 'crypto' | 'stock';
  changePercent: number;
}

export interface WhyResult {
  reason: string;
  kind: 'flat' | 'none' | 'news';
}

export interface Api {
  getSttToken(): Promise<string>;
  getQuote(pair: string): Promise<QuoteView>;
  getWhy(request: WhyRequest): Promise<WhyResult>;
  placeOrder(request: OrderRequest): Promise<OrderResult>;
  pollOrder(clientOrderId: string, pair: string, venue: Venue): Promise<OrderResult>;
  /** The testnet position on a pair, or null when nothing is held. */
  getPosition(pair: string): Promise<Holding | null>;
  /** The live Polymarket market about the asset, read-only; `null` when none is in play. */
  getOdds(pair: string): Promise<Odds | null>;
  /** The Polymarket answer to a spoken "odds on <subject>", read-only; `null` when nothing is open. */
  searchOdds(subject: string): Promise<MarketOdds | null>;
  /** Posts the asset with its Binance price to the Telegram group set up on the backend. */
  share(pair: string): Promise<void>;
  /** Posts a triggered price alert; the backend checks the move against Binance. */
  shareAlert(pair: string, basePrice: number): Promise<void>;
}

const ORDER_STATUSES = new Set([200, 202, 409]);
// Only these Worker error bodies are sent before any order reaches Binance. A bare status
// (for example a 503 from the platform) proves nothing and is treated as pending.
const REFUSAL_MESSAGES: Record<string, string> = {
  invalid_order: 'order not accepted',
  unauthorized: 'app not authorized',
  order_rate_limited: 'too many orders, wait a minute',
  rate_limited: 'too many requests, wait a minute',
  orders_not_configured: 'orders not set up on the backend',
  hl_not_configured: 'Hyperliquid testnet not set up on the backend',
  hl_misconfigured: 'Hyperliquid agent wallet does not match the account',
};

/** The backend refused the order for sure; no order was placed. */
export class OrderRefusedError extends Error {}

export class ApiError extends Error {
  constructor(
    path: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`${path} answered ${status}`);
  }
}

const SHARE_ERRORS: Record<string, string> = {
  share_not_configured: 'Telegram sharing is not set up on the backend',
  share_rate_limited: 'too many shares, wait a minute',
  share_cooldown: 'this asset was just shared, wait a few minutes',
  share_upstream: 'Telegram is unavailable, try again later',
  alert_not_triggered: 'Binance no longer confirms the move, alert not posted',
  rate_limited: 'too many requests, wait a minute',
};

function errorCode(err: unknown): string | null {
  if (!(err instanceof ApiError) || typeof err.body !== 'object' || err.body === null) return null;
  const code = (err.body as { error?: unknown }).error;
  return typeof code === 'string' ? code : null;
}

function refusalMessage(err: unknown): string | null {
  const code = errorCode(err);
  return code === null ? null : (REFUSAL_MESSAGES[code] ?? null);
}

const ORDER_ID = /^\d{1,24}$/;
export const EXPLORER_HASH = /^0x(?!0{64}$)[0-9a-f]{64}$/i;

function receiptValues(raw: unknown, pattern: RegExp): string[] {
  return Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === 'string' && pattern.test(item))
    : [];
}

function receiptOf(raw: unknown): OrderReceipt | undefined {
  if (typeof raw !== 'object' || raw === null) return;
  const { orderId, executedAt, tradeIds, transactionHashes } = raw as Record<string, unknown>;
  if (typeof orderId !== 'string' || !ORDER_ID.test(orderId)) return;
  const ids = receiptValues(tradeIds, ORDER_ID);
  const hashes = receiptValues(transactionHashes, EXPLORER_HASH);
  const validTime =
    typeof executedAt === 'number' &&
    Number.isSafeInteger(executedAt) &&
    executedAt > 0 &&
    executedAt <= 8.64e15;
  return {
    orderId,
    ...(validTime ? { executedAt } : {}),
    ...(ids.length > 0 ? { tradeIds: ids } : {}),
    ...(hashes.length > 0 ? { transactionHashes: hashes } : {}),
  };
}

function toOrderResult(body: Record<string, unknown>): OrderResult {
  if (body.status === 'pending') return { status: 'pending' };
  if (body.status === 'failed') {
    return { status: 'failed', reason: typeof body.reason === 'string' ? body.reason : 'rejected' };
  }
  const { pair, qty, avgPrice, quoteSpent, partial } = body;
  if (
    body.status === 'filled' &&
    typeof pair === 'string' &&
    typeof qty === 'number' &&
    typeof avgPrice === 'number' &&
    typeof quoteSpent === 'number'
  ) {
    const receipt = receiptOf(body.receipt);
    return {
      status: 'filled',
      fill: {
        pair,
        qty,
        avgPrice,
        quoteSpent,
        partial: partial === true,
        ...(receipt ? { receipt } : {}),
      },
    };
  }
  return { status: 'pending' };
}

export interface ApiOptions {
  baseUrl: string;
  appKey: string;
  fetch?: typeof fetch;
}

const REQUEST_TIMEOUT_MS = 8_000;
const MAX_SPARK_POINTS = 48;

function sparkOf(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_SPARK_POINTS) return null;
  return raw.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)
    ? (raw as number[])
    : null;
}

function candlesOf(raw: unknown): Candle[] | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_SPARK_POINTS) return null;
  const valid = raw.every(
    (c) => Array.isArray(c) && c.every((v) => typeof v === 'number') && isCandle(c as number[]),
  );
  return valid ? (raw as Candle[]) : null;
}

const MIN_OUTCOMES = 2;
const MAX_OUTCOMES = 3;

const isShare = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 1;

function outcomesOf(raw: unknown): GameOutcome[] | null {
  if (!Array.isArray(raw) || raw.length < MIN_OUTCOMES || raw.length > MAX_OUTCOMES) return null;
  const outcomes: GameOutcome[] = [];
  for (const entry of raw as ({ label?: unknown; p?: unknown } | null)[]) {
    if (typeof entry?.label !== 'string' || !isShare(entry.p)) return null;
    outcomes.push({ label: entry.label, p: entry.p });
  }
  return outcomes;
}

// A chart that does not parse is left out: the odds are still worth showing.
function oddsChartOf(raw: unknown): { chart?: OddsChart } {
  const chart = (typeof raw === 'object' ? raw : null) as Record<string, unknown> | null;
  const candles = candlesOf(chart?.candles);
  const { label, hours } = chart ?? {};
  if (typeof label !== 'string' || typeof hours !== 'number' || !(hours > 0) || !candles) return {};
  return { chart: { label, candles, hours } };
}

function marketOddsOf(raw: unknown): MarketOdds | null {
  const odds = (typeof raw === 'object' ? raw : null) as Record<string, unknown> | null;
  const chart = oddsChartOf(odds?.chart);
  if (odds?.kind === 'market' && typeof odds.question === 'string' && isShare(odds.yes)) {
    return { kind: 'market', question: odds.question, yes: odds.yes, ...chart };
  }
  const outcomes = outcomesOf(odds?.outcomes);
  if (
    odds?.kind === 'game' &&
    typeof odds.title === 'string' &&
    typeof odds.startsAt === 'string' &&
    outcomes
  ) {
    return { kind: 'game', title: odds.title, startsAt: odds.startsAt, outcomes, ...chart };
  }
  return null;
}

export function createApi(options: ApiOptions): Api {
  const fetcher = options.fetch ?? ((input, init) => fetch(input, init));

  const request = async (
    path: string,
    init: RequestInit = {},
    accepted: (status: number) => boolean = (status) => status >= 200 && status < 300,
  ): Promise<Record<string, unknown>> => {
    const res = await fetcher(`${options.baseUrl}${path}`, {
      ...init,
      headers: {
        'x-app-key': options.appKey,
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!accepted(res.status)) {
      throw new ApiError(path, res.status, await res.json().catch(() => null));
    }
    const body: unknown = await res.json();
    if (typeof body !== 'object' || body === null) throw new Error(`${path} returned no object`);
    return body as Record<string, unknown>;
  };

  return {
    async getSttToken() {
      const body = await request('/stt-token');
      if (typeof body.token !== 'string') throw new Error('/stt-token returned no token');
      return body.token;
    },
    async getQuote(pair) {
      const body = await request(`/quote/${encodeURIComponent(pair)}`);
      if (
        typeof body.price !== 'number' ||
        !(body.price > 0) ||
        typeof body.changePercent !== 'number' ||
        !Number.isFinite(body.changePercent)
      ) {
        throw new Error(`/quote/${pair} returned an invalid quote`);
      }
      const spark = sparkOf(body.spark);
      const candles = candlesOf(body.candles);
      return {
        price: body.price,
        changePercent: body.changePercent,
        ...(spark ? { spark } : {}),
        ...(candles ? { candles } : {}),
      };
    },
    async getWhy(why) {
      const query = new URLSearchParams({
        symbol: why.symbol,
        name: why.name,
        kind: why.kind,
        change: why.changePercent.toFixed(2),
      });
      const body = await request(`/why?${query.toString()}`);
      const kind = body.kind;
      if (
        typeof body.reason !== 'string' ||
        (kind !== 'flat' && kind !== 'none' && kind !== 'news')
      ) {
        throw new Error('/why returned an invalid answer');
      }
      return { reason: body.reason, kind };
    },
    async placeOrder({ venue, ...order }) {
      try {
        const body = await request(
          ORDER_PATHS[venue],
          { method: 'POST', body: JSON.stringify(order) },
          (status) => ORDER_STATUSES.has(status),
        );
        return toOrderResult(body);
      } catch (err) {
        const refusal = refusalMessage(err);
        if (refusal) throw new OrderRefusedError(refusal, { cause: err });
        return { status: 'pending' };
      }
    },
    async getPosition(pair) {
      const body = await request('/position/' + encodeURIComponent(pair));
      if (body.qty === 0) return null;
      const { qty, avgPrice } = body;
      if (
        typeof qty !== 'number' ||
        !(qty > 0) ||
        typeof avgPrice !== 'number' ||
        !(avgPrice > 0)
      ) {
        throw new Error('/position/' + pair + ' returned an invalid position');
      }
      return { qty, avgPrice };
    },
    async getOdds(pair) {
      const body = await request('/odds/' + encodeURIComponent(pair));
      const odds = body.odds as { question?: unknown; yes?: unknown } | null | undefined;
      if (odds === null) return null;
      const { question, yes } = odds ?? {};
      if (typeof question !== 'string' || typeof yes !== 'number' || !(yes >= 0 && yes <= 1)) {
        throw new Error('/odds/' + pair + ' returned invalid odds');
      }
      return { question, yes };
    },
    async searchOdds(subject) {
      const body = await request('/odds', { method: 'POST', body: JSON.stringify({ q: subject }) });
      if (body.odds === null) return null;
      const odds = marketOddsOf(body.odds);
      if (!odds) throw new Error('/odds returned invalid odds');
      return odds;
    },
    async share(pair) {
      try {
        await request('/share', { method: 'POST', body: JSON.stringify({ pair }) });
      } catch (err) {
        throw new Error(SHARE_ERRORS[errorCode(err) ?? ''] ?? 'share failed', { cause: err });
      }
    },
    async shareAlert(pair, basePrice) {
      try {
        await request('/share', {
          method: 'POST',
          body: JSON.stringify({ pair, alertBase: basePrice }),
        });
      } catch (err) {
        throw new Error(SHARE_ERRORS[errorCode(err) ?? ''] ?? 'alert post failed', { cause: err });
      }
    },
    async pollOrder(clientOrderId, pair, venue) {
      const path = `${ORDER_PATHS[venue]}/${encodeURIComponent(clientOrderId)}?pair=${encodeURIComponent(pair)}`;
      return toOrderResult(await request(path, {}, (status) => ORDER_STATUSES.has(status)));
    },
  };
}
