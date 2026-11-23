import type { QuoteView } from './cards/format.ts';

export interface Api {
  getSttToken(): Promise<string>;
  getQuote(pair: string): Promise<QuoteView>;
}

export interface ApiOptions {
  baseUrl: string;
  appKey: string;
  fetch?: typeof fetch;
}

const REQUEST_TIMEOUT_MS = 8_000;

export function createApi(options: ApiOptions): Api {
  const fetcher = options.fetch ?? ((input, init) => fetch(input, init));

  const getJson = async (path: string): Promise<Record<string, unknown>> => {
    const res = await fetcher(`${options.baseUrl}${path}`, {
      headers: { 'x-app-key': options.appKey },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`${path} answered ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  };

  return {
    async getSttToken() {
      const body = await getJson('/stt-token');
      if (typeof body.token !== 'string') throw new Error('/stt-token returned no token');
      return body.token;
    },
    async getQuote(pair) {
      const body = await getJson(`/quote/${encodeURIComponent(pair)}`);
      if (typeof body.price !== 'number' || typeof body.changePercent !== 'number') {
        throw new Error(`/quote/${pair} returned an invalid quote`);
      }
      return { price: body.price, changePercent: body.changePercent };
    },
  };
}
