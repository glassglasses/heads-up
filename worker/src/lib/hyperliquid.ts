import { signL1Action, type Signature } from '@nktkas/hyperliquid/signing';
import { privateKeyToAccount } from 'viem/accounts';

/** Testnet only: https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api */
export const HL_TESTNET_URL = 'https://api.hyperliquid-testnet.xyz';
const UPSTREAM_TIMEOUT_MS = 5_000;
// Tick and lot size rules: https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size
const PERP_MAX_DECIMALS = 6;
const PRICE_SIGNIFICANT_FIGURES = 5;
const CLOID_BYTES = 16;

export type Hex = `0x${string}`;

export interface OrderWire {
  a: number;
  b: boolean;
  p: string;
  s: string;
  r: boolean;
  t: { limit: { tif: 'Ioc' | 'Gtc' } };
  c?: Hex;
}

export interface OrderAction {
  type: 'order';
  orders: OrderWire[];
  grouping: 'na';
}

export interface PerpAsset {
  /** Index in the perp universe, which is the order's asset id. */
  index: number;
  szDecimals: number;
}

function stripZeros(text: string): string {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

/** At most 5 significant figures and 6 - szDecimals decimals; integers are always valid. */
export function formatPerpPrice(price: number, szDecimals: number): string | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  const maxDecimals = Math.max(0, PERP_MAX_DECIMALS - szDecimals);
  const magnitude = Math.floor(Math.log10(price)) + 1;
  const decimals = Math.min(maxDecimals, Math.max(0, PRICE_SIGNIFICANT_FIGURES - magnitude));
  const text = stripZeros(price.toFixed(decimals));
  return Number(text) > 0 ? text : null;
}

/** Rounded down to the asset's lot size, so a buy never spends more than asked. */
export function formatSize(size: number, szDecimals: number): string | null {
  if (!Number.isFinite(size) || size <= 0) return null;
  const factor = 10 ** szDecimals;
  const lots = Math.floor(size * factor + 1e-9);
  if (lots <= 0) return null;
  return stripZeros((lots / factor).toFixed(szDecimals));
}

/** Deterministic 128-bit client order id, so a retried request maps to the same order. */
export async function cloidOf(clientOrderId: string): Promise<Hex> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clientOrderId));
  const hex = Array.from(new Uint8Array(digest).slice(0, CLOID_BYTES))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `0x${hex}`;
}

/** Keys in the order the action hash expects (exchange endpoint docs, "Place an order"). */
export function orderAction(order: OrderWire): OrderAction {
  const wire: OrderWire = {
    a: order.a,
    b: order.b,
    p: order.p,
    s: order.s,
    r: order.r,
    t: order.t,
  };
  if (order.c) wire.c = order.c;
  return { type: 'order', orders: [wire], grouping: 'na' };
}

export function signTestnetAction(
  agentKey: Hex,
  action: OrderAction,
  nonce: number,
  expiresAfter?: number,
): Promise<Signature> {
  return signL1Action({
    wallet: privateKeyToAccount(agentKey),
    action: action as unknown as Record<string, unknown>,
    nonce,
    isTestnet: true,
    ...(expiresAfter === undefined ? {} : { expiresAfter }),
  });
}

export interface HyperliquidClient {
  info<T>(body: Record<string, unknown>, timeoutMs?: number): Promise<T>;
  exchange<T>(body: Record<string, unknown>): Promise<T>;
}

export function createHyperliquidClient(fetcher: typeof fetch): HyperliquidClient {
  const post = async <T>(
    path: string,
    body: Record<string, unknown>,
    timeoutMs = UPSTREAM_TIMEOUT_MS,
  ): Promise<T> => {
    const res = await fetcher(`${HL_TESTNET_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`hyperliquid ${path} ${res.status}`);
    return (await res.json()) as T;
  };
  return {
    info: (body, timeoutMs) => post('/info', body, timeoutMs),
    exchange: (body) => post('/exchange', body),
  };
}

// Upstream text can carry addresses, so only these fixed messages reach the glasses.
const EXCHANGE_ERRORS: readonly [RegExp, string][] = [
  [/does not exist/i, 'agent wallet not approved for this account'],
  [/insufficient margin/i, 'not enough testnet margin'],
  [/minimum value/i, 'order below the $10 minimum'],
  [/could not immediately match|no liquidity/i, 'no liquidity at the limit price'],
  [/tick|divisible|invalid price/i, 'price rejected by the exchange'],
  [/rate limit|too many/i, 'Hyperliquid rate limit, try again later'],
];

export function exchangeMessage(text: unknown): string {
  const line = typeof text === 'string' ? text : '';
  const known = EXCHANGE_ERRORS.find(([pattern]) => pattern.test(line));
  return known ? known[1] : 'order rejected by Hyperliquid';
}

export function agentAddressOf(agentKey: Hex): Hex {
  return privateKeyToAccount(agentKey).address.toLowerCase() as Hex;
}
