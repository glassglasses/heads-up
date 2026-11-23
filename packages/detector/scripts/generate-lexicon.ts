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

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return (await res.json()) as T;
}

async function fetchMarkets(): Promise<CoinMarket[]> {
  const pages: CoinMarket[][] = [];
  for (let page = 1; page <= COINGECKO_PAGES; page++) {
    pages.push(await fetchJson<CoinMarket[]>(`${COINGECKO_MARKETS}${page}`));
  }
  return pages.flat();
}

const overrides = JSON.parse(await readFile(OVERRIDES, 'utf8')) as LexiconOverrides;
const [tickers, markets] = await Promise.all([
  fetchJson<BinanceTicker[]>(BINANCE_TICKERS),
  fetchMarkets(),
]);
const { assets, unnamed } = buildLexicon(tickers, markets, overrides);
await writeFile(OUTPUT, `${JSON.stringify(assets, null, 2)}\n`);

const stocks = assets.filter((a) => a.kind === 'stock').length;
console.log(`lexicon: ${assets.length - stocks} crypto, ${stocks} stocks`);
if (unnamed.length > 0) console.log(`skipped, no name found: ${unnamed.join(' ')}`);
