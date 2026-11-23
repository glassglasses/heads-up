import { describe, expect, it } from 'vitest';
import type { LexiconAsset } from './lexicon-types.ts';
import { createMatcher, tokenize } from './matcher.ts';

const assets: LexiconAsset[] = [
  {
    symbol: 'BTC',
    pair: 'BTCUSDT',
    name: 'Bitcoin',
    kind: 'crypto',
    aliases: [
      { text: 'bitcoin', risk: 'safe' },
      { text: 'btc', risk: 'safe' },
    ],
  },
  {
    symbol: 'LINK',
    pair: 'LINKUSDT',
    name: 'Chainlink',
    kind: 'crypto',
    aliases: [
      { text: 'chainlink', risk: 'safe' },
      { text: 'link', risk: 'risky' },
    ],
  },
  {
    symbol: 'BCH',
    pair: 'BCHUSDT',
    name: 'Bitcoin Cash',
    kind: 'crypto',
    aliases: [{ text: 'bitcoin cash', risk: 'safe' }],
  },
  {
    symbol: 'NVDA',
    pair: 'NVDABUSDT',
    name: 'Nvidia',
    kind: 'stock',
    aliases: [
      { text: 'nvidia', risk: 'safe' },
      { text: 'nvda', risk: 'safe' },
    ],
  },
  {
    symbol: 'HYPE',
    pair: 'HYPEUSDT',
    name: 'Hyperliquid',
    kind: 'crypto',
    aliases: [{ text: 'hyperliquid', risk: 'safe' }],
  },
];

const matcher = createMatcher(assets);
const symbols = (text: string) => matcher.match(text).map((d) => d.symbol);

describe('tokenize', () => {
  it('merges spelled-out letters into one token', () => {
    expect(tokenize('Did you see N.V.D.A today')).toEqual(['did', 'you', 'see', 'nvda', 'today']);
  });

  it('keeps ordinary words apart', () => {
    expect(tokenize("Nvidia's earnings")).toEqual(['nvidia', 'earnings']);
  });
});

describe('tokenize edge cases', () => {
  it('keeps the article a apart from a spelled ticker', () => {
    expect(tokenize('I want to buy a b t c')).toEqual(['i', 'want', 'to', 'buy', 'a', 'btc']);
  });

  it('drops contraction tails before merging letters', () => {
    expect(tokenize("it's e t h time")).toEqual(['it', 'eth', 'time']);
  });

  it('does not glue an article to a contraction', () => {
    expect(tokenize("I'm a trader")).toEqual(['i', 'a', 'trader']);
  });
});

describe('createMatcher', () => {
  it('detects a safe alias anywhere', () => {
    expect(symbols('I think Bitcoin will surprise everyone')).toEqual(['BTC']);
  });

  it('prefers the longest alias', () => {
    expect(symbols('bitcoin cash had a good week')).toEqual(['BCH']);
  });

  it('detects spelled tickers', () => {
    expect(symbols('have you looked at n v d a lately')).toEqual(['NVDA']);
  });

  it('accepts one ASR error on a long alias when finance context is present', () => {
    expect(symbols('hyperliqid price is moving')).toEqual(['HYPE']);
  });

  it('ignores a near-miss word without finance context', () => {
    expect(symbols('hyperliqid is moving')).toEqual([]);
  });

  it('ignores a risky alias without finance context', () => {
    expect(symbols('can you send me the link to the doc')).toEqual([]);
  });

  it('accepts a risky alias with finance context nearby', () => {
    expect(symbols('I am buying more link this week')).toEqual(['LINK']);
  });

  it('does not count the risky word itself as context', () => {
    const coin: LexiconAsset = {
      symbol: 'COIN',
      pair: 'COINBUSDT',
      name: 'Coinbase',
      kind: 'stock',
      aliases: [{ text: 'coin', risk: 'risky' }],
    };
    expect(createMatcher([coin]).match('flip a coin')).toEqual([]);
  });

  it('detects a spelled ticker after an article', () => {
    expect(symbols('I want to buy a b t c')).toEqual(['BTC']);
  });

  it('matches aliases that contain single letters', () => {
    const spy: LexiconAsset = {
      symbol: 'SPY',
      pair: 'SPYBUSDT',
      name: 'S&P 500 ETF',
      kind: 'stock',
      aliases: [{ text: 's p 500', risk: 'safe' }],
    };
    expect(
      createMatcher([spy])
        .match('the S&P 500 is up')
        .map((d) => d.symbol),
    ).toEqual(['SPY']);
  });

  it('falls back to a shorter safe alias when a longer risky one lacks context', () => {
    const eth: LexiconAsset = {
      symbol: 'ETH',
      pair: 'ETHUSDT',
      name: 'Ethereum',
      kind: 'crypto',
      aliases: [{ text: 'ethereum', risk: 'safe' }],
    };
    const etc: LexiconAsset = {
      symbol: 'ETC',
      pair: 'ETCUSDT',
      name: 'Ethereum Classic',
      kind: 'crypto',
      aliases: [{ text: 'ethereum classic', risk: 'risky' }],
    };
    const result = createMatcher([eth, etc]).match('ethereum classic is great');
    expect(result.map((d) => d.symbol)).toEqual(['ETH']);
  });

  it('counts context exactly twelve words away but not thirteen', () => {
    const filler = (n: number) => Array.from({ length: n }, () => 'well').join(' ');
    expect(symbols(`link ${filler(11)} price`)).toEqual(['LINK']);
    expect(symbols(`link ${filler(12)} price`)).toEqual([]);
  });

  it('reports each asset once per text, in order of appearance', () => {
    expect(symbols('nvidia then bitcoin then nvidia again')).toEqual(['NVDA', 'BTC']);
  });

  it('returns detection details', () => {
    expect(matcher.match('BTC')[0]).toMatchObject({
      symbol: 'BTC',
      pair: 'BTCUSDT',
      kind: 'crypto',
      alias: 'btc',
      risk: 'safe',
      fuzzy: false,
      wordIndex: 0,
    });
  });
});
