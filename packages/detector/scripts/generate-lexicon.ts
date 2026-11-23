import { readFile, writeFile } from 'node:fs/promises';
import {
  buildLexicon,
  type BinanceTicker,
  type CoinMarket,
  type LexiconOverrides,
} from '../src/build-lexicon.ts';

const BINANCE_TICKERS = 'https://data-api.binance.vision/api/v3/ticker/24hr?type=MINI';
const COINGECKO_MARKETS =
  'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=';
const COINGECKO_PAGES = 2;
const OVERRIDES = new URL('../data/overrides.json', import.meta.url);
const OUTPUT = new URL('../src/lexicon.json', import.meta.url);

const REQUEST_TIMEOUT_MS = 30_000;

async function fetchArray<T>(url: string): Promise<T[]> {
  const res = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const body: unknown = await res.json();
  if (!Array.isArray(body))
    throw new Error(`${url} did not return an array: ${JSON.stringify(body)}`);
  return body as T[];
}

async function fetchMarkets(): Promise<CoinMarket[]> {
  const pages: CoinMarket[][] = [];
  for (let page = 1; page <= COINGECKO_PAGES; page++) {
    pages.push(await fetchArray<CoinMarket>(`${COINGECKO_MARKETS}${page}`));
  }
  return pages.flat();
}

const overrides = JSON.parse(await readFile(OVERRIDES, 'utf8')) as LexiconOverrides;
const [tickers, markets] = await Promise.all([
  fetchArray<BinanceTicker>(BINANCE_TICKERS),
  fetchMarkets(),
]);
const { assets, unnamed, ambiguous, unusedOverrides } = buildLexicon(tickers, markets, overrides);
await writeFile(OUTPUT, `${JSON.stringify(assets, null, 2)}\n`);

const stocks = assets.filter((a) => a.kind === 'stock').length;
console.log(`lexicon: ${assets.length - stocks} crypto, ${stocks} stocks`);
for (const a of assets) console.log(`  ${a.kind.padEnd(6)} ${a.symbol.padEnd(8)} ${a.name}`);
if (unnamed.length > 0) console.log(`skipped, no name found: ${unnamed.join(' ')}`);
if (ambiguous.length > 0)
  console.log(
    `skipped, ambiguous symbol (add a cryptoNames override):\n  ${ambiguous.join('\n  ')}`,
  );
if (unusedOverrides.length > 0) console.log(`unused overrides: ${unusedOverrides.join(' ')}`);
