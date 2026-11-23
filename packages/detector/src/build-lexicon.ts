import type { Alias, AliasRisk, LexiconAsset } from './lexicon-types.ts';
import { normalize } from './normalize.ts';

export interface BinanceTicker {
  symbol: string;
  quoteVolume: string;
}

export interface CoinMarket {
  symbol: string;
  name: string;
  market_cap: number | null;
}

export interface StockOverride {
  symbol: string;
  name: string;
}

export interface LexiconOverrides {
  quoteAsset: string;
  cryptoLimit: number;
  excludeBases: string[];
  stocks: Record<string, StockOverride>;
  cryptoNames: Record<string, string>;
  extraAliases: Record<string, string[]>;
  riskyWords: string[];
}

export interface LexiconBuild {
  assets: LexiconAsset[];
  unnamed: string[];
  ambiguous: string[];
  unusedOverrides: string[];
}

const MAX_SAFE_SHORT_ALIAS = 2;
const PARENTHETICAL = /\s*\([^)]*\)/g;
const TOKENIZED_PRODUCT = /tokenized/i;

export function cleanName(name: string): string {
  return name.replace(PARENTHETICAL, '').trim();
}

function byVolumeDesc(a: BinanceTicker, b: BinanceTicker): number {
  return Number(b.quoteVolume) - Number(a.quoteVolume);
}

function namesBySymbol(markets: CoinMarket[]): Map<string, string[]> {
  const ranked = [...markets].sort((a, b) => (b.market_cap ?? 0) - (a.market_cap ?? 0));
  const names = new Map<string, string[]>();
  for (const m of ranked) {
    const symbol = m.symbol.toUpperCase();
    names.set(symbol, [...(names.get(symbol) ?? []), m.name]);
  }
  return names;
}

export function aliasRisk(text: string, riskyWords: ReadonlySet<string>): AliasRisk {
  return text.length <= MAX_SAFE_SHORT_ALIAS || riskyWords.has(text) ? 'risky' : 'safe';
}

function buildAliases(texts: string[], riskyWords: ReadonlySet<string>): Alias[] {
  const unique = [...new Set(texts.map(normalize).filter((t) => t.length > 0))];
  return unique.map((text) => ({ text, risk: aliasRisk(text, riskyWords) }));
}

function unusedKeys(overrides: LexiconOverrides, seenBases: ReadonlySet<string>): string[] {
  const groups = {
    excludeBases: overrides.excludeBases,
    stocks: Object.keys(overrides.stocks),
    cryptoNames: Object.keys(overrides.cryptoNames),
    extraAliases: Object.keys(overrides.extraAliases),
  };
  return Object.entries(groups).flatMap(([group, keys]) =>
    keys.filter((key) => !seenBases.has(key)).map((key) => `${group}.${key}`),
  );
}

export function buildLexicon(
  tickers: BinanceTicker[],
  markets: CoinMarket[],
  overrides: LexiconOverrides,
): LexiconBuild {
  const riskyWords = new Set(overrides.riskyWords.map(normalize));
  const excluded = new Set(overrides.excludeBases);
  const coinNames = namesBySymbol(markets);
  const assets: LexiconAsset[] = [];
  const unnamed: string[] = [];
  const ambiguous: string[] = [];
  const seenBases = new Set<string>();
  let cryptoCount = 0;

  const candidates = tickers
    .filter((t) => t.symbol.endsWith(overrides.quoteAsset) && Number(t.quoteVolume) > 0)
    .sort(byVolumeDesc);

  const pushIfSpoken = (asset: LexiconAsset): boolean => {
    if (asset.aliases.length === 0) return false;
    assets.push(asset);
    return true;
  };

  for (const ticker of candidates) {
    const base = ticker.symbol.slice(0, -overrides.quoteAsset.length);
    seenBases.add(base);
    if (excluded.has(base)) continue;
    const extra = overrides.extraAliases[base] ?? [];
    const stock = overrides.stocks[base];
    if (stock) {
      pushIfSpoken({
        symbol: stock.symbol,
        pair: ticker.symbol,
        name: stock.name,
        kind: 'stock',
        aliases: buildAliases([stock.name, stock.symbol, ...extra], riskyWords),
      });
      continue;
    }
    if (cryptoCount >= overrides.cryptoLimit) continue;
    const found = coinNames.get(base) ?? [];
    const override = overrides.cryptoNames[base];
    if (!override && found.length > 1) {
      ambiguous.push(`${base} (${found.join(' / ')})`);
      continue;
    }
    const rawName = override ?? found[0];
    if (!rawName) {
      unnamed.push(base);
      continue;
    }
    if (TOKENIZED_PRODUCT.test(rawName)) continue;
    const name = cleanName(rawName);
    const added = pushIfSpoken({
      symbol: base,
      pair: ticker.symbol,
      name,
      kind: 'crypto',
      aliases: buildAliases([name, base, ...extra], riskyWords),
    });
    if (added) cryptoCount++;
  }
  return { assets, unnamed, ambiguous, unusedOverrides: unusedKeys(overrides, seenBases) };
}
