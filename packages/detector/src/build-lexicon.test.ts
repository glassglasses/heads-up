import { describe, expect, it } from 'vitest';
import { aliasRisk, buildLexicon, type LexiconOverrides } from './build-lexicon.ts';

const overrides: LexiconOverrides = {
  quoteAsset: 'USDT',
  cryptoLimit: 2,
  excludeBases: ['USDC'],
  stocks: {
    NVDAB: { symbol: 'NVDA', name: 'Nvidia' },
    TSLAB: { symbol: 'TSLA', name: 'Tesla' },
    GONEB: { symbol: 'GONE', name: 'Delisted' },
  },
  cryptoNames: { LINK: 'Chainlink' },
  extraAliases: { BTC: ['bitcoins'] },
  riskyWords: ['link', 'one'],
};

const tickers = [
  { symbol: 'USDCUSDT', quoteVolume: '900' },
  { symbol: 'BTCUSDT', quoteVolume: '800' },
  { symbol: 'NVDABUSDT', quoteVolume: '700' },
  { symbol: 'LINKUSDT', quoteVolume: '600' },
  { symbol: 'ZZZUSDT', quoteVolume: '650' },
  { symbol: 'ETHUSDT', quoteVolume: '400' },
  { symbol: 'TSLABUSDT', quoteVolume: '300' },
  { symbol: 'BTCEUR', quoteVolume: '999' },
  { symbol: 'DEADUSDT', quoteVolume: '0' },
];

const markets = [
  { symbol: 'btc', name: 'Bitcoin', market_cap: 100 },
  { symbol: 'link', name: 'Chainlink', market_cap: 10 },
  { symbol: 'link', name: 'Link Impostor', market_cap: 1 },
  { symbol: 'eth', name: 'Ethereum', market_cap: 50 },
];

describe('buildLexicon', () => {
  const { assets, unnamed } = buildLexicon(tickers, markets, overrides);
  const symbols = assets.map((a) => a.symbol);

  it('keeps quote-asset pairs ranked by volume, minus exclusions and dead pairs', () => {
    expect(symbols).toEqual(['BTC', 'NVDA', 'LINK', 'TSLA']);
  });

  it('stops adding crypto at the limit', () => {
    expect(assets.filter((a) => a.kind === 'crypto')).toHaveLength(2);
  });

  it('still adds stocks ranked after the crypto limit', () => {
    expect(symbols).toContain('TSLA');
  });

  it('reports crypto bases with no known name', () => {
    expect(unnamed).toEqual(['ZZZ']);
  });

  it('uses the cryptoNames override when a symbol is ambiguous', () => {
    expect(assets.find((a) => a.symbol === 'LINK')?.name).toBe('Chainlink');
  });

  it('reports override keys that match no ticker', () => {
    expect(buildLexicon(tickers, markets, overrides).unusedOverrides).toEqual(['stocks.GONEB']);
  });

  it('maps stocks to their display symbol and pair', () => {
    expect(assets.find((a) => a.symbol === 'NVDA')).toMatchObject({
      pair: 'NVDABUSDT',
      kind: 'stock',
      name: 'Nvidia',
    });
  });

  it('builds deduplicated normalized aliases with extras', () => {
    expect(assets.find((a) => a.symbol === 'BTC')?.aliases).toEqual([
      { text: 'bitcoin', risk: 'safe' },
      { text: 'btc', risk: 'safe' },
      { text: 'bitcoins', risk: 'safe' },
    ]);
  });

  it('marks common words as risky', () => {
    expect(assets.find((a) => a.symbol === 'LINK')?.aliases).toContainEqual({
      text: 'link',
      risk: 'risky',
    });
  });
});

describe('buildLexicon ambiguity', () => {
  it('skips a symbol shared by several coins when no override names it', () => {
    const result = buildLexicon(
      [{ symbol: 'LINKUSDT', quoteVolume: '1' }],
      [
        { symbol: 'link', name: 'Chainlink', market_cap: 10 },
        { symbol: 'link', name: 'Link Impostor', market_cap: null },
      ],
      { ...overrides, cryptoNames: {} },
    );
    expect(result).toMatchObject({
      assets: [],
      ambiguous: ['LINK (Chainlink / Link Impostor)'],
    });
  });
});

describe('buildLexicon cleanup', () => {
  const limits = { ...overrides, cryptoLimit: 10 };
  const result = buildLexicon(
    [
      { symbol: 'SOXLBUSDT', quoteVolume: '9' },
      { symbol: 'GRAMUSDT', quoteVolume: '8' },
      { symbol: '牛来USDT', quoteVolume: '7' },
    ],
    [
      { symbol: 'soxlb', name: 'Semicon Bull 3X ETF (bStocks Tokenized ETF)', market_cap: 3 },
      { symbol: 'gram', name: 'Gram (prev. Toncoin)', market_cap: 2 },
      { symbol: '牛来', name: '牛来 (Niu Lai)', market_cap: 1 },
    ],
    limits,
  );

  it('skips tokenized products that are not mapped as stocks', () => {
    expect(result.assets.map((a) => a.symbol)).not.toContain('SOXLB');
  });

  it('drops parenthetical notes from names', () => {
    expect(result.assets.find((a) => a.symbol === 'GRAM')?.name).toBe('Gram');
  });

  it('skips assets that have no speakable alias', () => {
    expect(result.assets.map((a) => a.symbol)).toEqual(['GRAM']);
  });
});

describe('aliasRisk', () => {
  const risky = new Set(['one']);

  it('treats aliases of two characters or fewer as risky', () => {
    expect(aliasRisk('op', risky)).toBe('risky');
  });

  it('treats listed common words as risky', () => {
    expect(aliasRisk('one', risky)).toBe('risky');
  });

  it('treats other aliases as safe', () => {
    expect(aliasRisk('solana', risky)).toBe('safe');
  });
});
