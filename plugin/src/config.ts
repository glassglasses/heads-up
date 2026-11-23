export type SttMode = 'deepgram' | 'scripted';

export interface AppConfig {
  apiBaseUrl: string;
  appKey: string;
  sttMode: SttMode;
  orderUsd: number;
}

export const DEFAULT_ORDER_USD = 50;
export const MIN_ORDER_USD = 5;
export const MAX_ORDER_USD = 100;
export const ORDER_AMOUNTS: readonly number[] = [25, 50, 100];

export function storedOrderUsd(raw: string, fallback: number): number {
  const value = Number(raw);
  return ORDER_AMOUNTS.includes(value) ? value : fallback;
}

function orderAmount(raw: string | undefined): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < MIN_ORDER_USD || value > MAX_ORDER_USD) {
    return DEFAULT_ORDER_USD;
  }
  return value;
}

export function readConfig(env: Record<string, string | undefined>): AppConfig {
  return {
    apiBaseUrl: (env.VITE_API_BASE_URL ?? '').replace(/\/+$/, ''),
    appKey: env.VITE_APP_KEY ?? '',
    sttMode: env.VITE_STT_MODE === 'deepgram' ? 'deepgram' : 'scripted',
    orderUsd: orderAmount(env.VITE_ORDER_USD),
  };
}
