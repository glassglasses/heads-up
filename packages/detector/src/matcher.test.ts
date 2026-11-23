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
    expect(tokenize("Nvidia's earnings")).toEqual(['nvidia', 's', 'earnings']);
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

  it('tolerates one ASR error on long safe aliases', () => {
    expect(symbols('hyperliqid is moving')).toEqual(['HYPE']);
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
      wordIndex: 0,
    });
  });
});
