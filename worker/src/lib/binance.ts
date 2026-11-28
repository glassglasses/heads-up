export const BINANCE_TESTNET_URL = 'https://testnet.binance.vision';
export const RECV_WINDOW_MS = 5_000;
const UPSTREAM_TIMEOUT_MS = 8_000;

export interface BinanceCredentials {
  apiKey: string;
  secret: string;
}

export interface BinanceError {
  status: number;
  code: number | null;
  message: string;
  uncertain: boolean;
}

const SERVER_ERROR = 500;
const UNKNOWN_EXECUTION_CODES = new Set([-1006, -1007]);

export type BinanceResult<T> = { ok: true; data: T } | { ok: false; error: BinanceError };

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sign(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return toHex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
}

export interface BinanceClient {
  signed<T>(
    method: 'GET' | 'POST',
    path: string,
    params: Record<string, string>,
    timeoutMs?: number,
  ): Promise<BinanceResult<T>>;
  serverTime(): Promise<number>;
}

export function createBinanceClient(
  fetcher: typeof fetch,
  credentials: BinanceCredentials,
  now: () => number,
): BinanceClient {
  const call = async <T>(
    url: string,
    init: RequestInit,
    timeoutMs = UPSTREAM_TIMEOUT_MS,
  ): Promise<BinanceResult<T>> => {
    try {
      const res = await fetcher(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      const body = (await res.json().catch(() => null)) as { code?: unknown; msg?: unknown } | null;
      if (res.ok && body !== null && typeof body === 'object') return { ok: true, data: body as T };
      const code = typeof body?.code === 'number' ? body.code : null;
      return {
        ok: false,
        error: {
          status: res.status,
          code,
          message: typeof body?.msg === 'string' ? body.msg : `HTTP ${res.status}`,
          uncertain:
            res.ok ||
            res.status >= SERVER_ERROR ||
            (code !== null && UNKNOWN_EXECUTION_CODES.has(code)),
        },
      };
    } catch (err) {
      const name = err instanceof Error ? err.name : 'unknown';
      return {
        ok: false,
        error: { status: 0, code: null, message: `network ${name}`, uncertain: true },
      };
    }
  };

  return {
    async signed<T>(
      method: 'GET' | 'POST',
      path: string,
      params: Record<string, string>,
      timeoutMs?: number,
    ) {
      const query = new URLSearchParams({
        ...params,
        recvWindow: String(RECV_WINDOW_MS),
        timestamp: String(now()),
      }).toString();
      const signature = await sign(credentials.secret, query);
      return call<T>(
        `${BINANCE_TESTNET_URL}${path}?${query}&signature=${signature}`,
        { method, headers: { 'X-MBX-APIKEY': credentials.apiKey } },
        timeoutMs,
      );
    },
    async serverTime() {
      const result = await call<{ serverTime?: unknown }>(`${BINANCE_TESTNET_URL}/api/v3/time`, {});
      if (!result.ok || typeof result.data.serverTime !== 'number') {
        throw new Error('Binance server time unavailable');
      }
      return result.data.serverTime;
    },
  };
}
