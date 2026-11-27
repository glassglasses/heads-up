export type SttMode = 'deepgram' | 'scripted';

export interface AppConfig {
  apiBaseUrl: string;
  appKey: string;
  sttMode: SttMode;
  orderUsd: number;
}

export const DEFAULT_ORDER_USD = 50;
export const ORDER_AMOUNTS: readonly number[] = [25, 50, 100];

export type Venue = 'binance' | 'hyperliquid';
export const DEFAULT_VENUE: Venue = 'binance';

export function storedVenue(raw: string): Venue {
  return raw === 'hyperliquid' ? 'hyperliquid' : DEFAULT_VENUE;
}

export const LISTENING_NOTICE_ACCEPTED = '1';

export function needsListeningNotice(sttMode: SttMode, stored: string): boolean {
  return sttMode === 'deepgram' && stored !== LISTENING_NOTICE_ACCEPTED;
}

export function storedOrderUsd(raw: string, fallback: number): number {
  const value = Number(raw);
  return ORDER_AMOUNTS.includes(value) ? value : fallback;
}

export function readConfig(env: Record<string, string | undefined>): AppConfig {
  return {
    apiBaseUrl: (env.VITE_API_BASE_URL ?? '').replace(/\/+$/, ''),
    appKey: env.VITE_APP_KEY ?? '',
    sttMode: env.VITE_STT_MODE === 'deepgram' ? 'deepgram' : 'scripted',
    orderUsd: storedOrderUsd(env.VITE_ORDER_USD ?? '', DEFAULT_ORDER_USD),
  };
}
