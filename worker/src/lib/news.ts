export const FINNHUB_URL = 'https://finnhub.io/api/v1';
export const HEADLINE_WINDOW_MS = 48 * 60 * 60 * 1000;
export const MAX_HEADLINES = 8;
const UPSTREAM_TIMEOUT_MS = 5_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface NewsAsset {
  symbol: string;
  name: string;
  kind: 'crypto' | 'stock';
}

export interface Headline {
  title: string;
  source: string;
  publishedAt: number;
}

interface FinnhubItem {
  headline?: unknown;
  source?: unknown;
  datetime?: unknown;
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function mentions(asset: NewsAsset, title: string): boolean {
  const terms = [asset.name, asset.symbol].map(escapeRegExp).join('|');
  return new RegExp(`\\b(${terms})\\b`, 'i').test(title);
}

function toHeadlines(items: FinnhubItem[], now: number): Headline[] {
  return items
    .filter((i) => typeof i.headline === 'string' && typeof i.datetime === 'number')
    .map((i) => ({
      title: (i.headline as string).trim(),
      source: typeof i.source === 'string' ? i.source : 'unknown',
      publishedAt: (i.datetime as number) * 1000,
    }))
    .filter((h) => h.title && now - h.publishedAt <= HEADLINE_WINDOW_MS)
    .sort((a, b) => b.publishedAt - a.publishedAt);
}

export async function fetchHeadlines(
  fetcher: typeof fetch,
  apiKey: string,
  asset: NewsAsset,
  now: number,
): Promise<Headline[]> {
  const url =
    asset.kind === 'stock'
      ? `${FINNHUB_URL}/company-news?symbol=${encodeURIComponent(asset.symbol)}&from=${isoDate(now - DAY_MS * 2)}&to=${isoDate(now)}`
      : `${FINNHUB_URL}/news?category=crypto`;
  const res = await fetcher(url, {
    headers: { 'X-Finnhub-Token': apiKey },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`news answered ${res.status}`);
  const body: unknown = await res.json();
  if (!Array.isArray(body)) throw new Error('news returned no list');
  const headlines = toHeadlines(body as FinnhubItem[], now);
  const relevant =
    asset.kind === 'stock' ? headlines : headlines.filter((h) => mentions(asset, h.title));
  return relevant.slice(0, MAX_HEADLINES);
}
