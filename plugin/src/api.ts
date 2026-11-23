import type { QuoteView } from './cards/format.ts';

export interface OrderFill {
  pair: string;
  qty: number;
  avgPrice: number;
  quoteSpent: number;
  partial: boolean;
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
}

export interface Api {
  getSttToken(): Promise<string>;
  getQuote(pair: string): Promise<QuoteView>;
  placeOrder(request: OrderRequest): Promise<OrderResult>;
  pollOrder(clientOrderId: string, pair: string): Promise<OrderResult>;
}

const ORDER_STATUSES = new Set([200, 202, 409]);
// 4xx and the Worker's 503 "not configured" are answered before any order is sent.
const NOTHING_PLACED = /answered (4\d\d|503)/;
const REFUSAL_MESSAGES: Record<string, string> = {
  '400': 'order not accepted',
  '401': 'app not authorized',
  '429': 'too many orders, wait a minute',
  '503': 'orders not set up on the backend',
};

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
    return {
      status: 'filled',
      fill: { pair, qty, avgPrice, quoteSpent, partial: partial === true },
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
    if (!accepted(res.status)) throw new Error(`${path} answered ${res.status}`);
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
      return { price: body.price, changePercent: body.changePercent };
    },
    async placeOrder(order) {
      try {
        const body = await request(
          '/order',
          { method: 'POST', body: JSON.stringify(order) },
          (status) => ORDER_STATUSES.has(status),
        );
        return toOrderResult(body);
      } catch (err) {
        const status = err instanceof Error ? err.message.match(NOTHING_PLACED)?.[1] : undefined;
        if (status) throw new Error(REFUSAL_MESSAGES[status] ?? 'order not sent', { cause: err });
        return { status: 'pending' };
      }
    },
    async pollOrder(clientOrderId, pair) {
      const path = `/order/${encodeURIComponent(clientOrderId)}?pair=${encodeURIComponent(pair)}`;
      return toOrderResult(await request(path, {}, (status) => ORDER_STATUSES.has(status)));
    },
  };
}
