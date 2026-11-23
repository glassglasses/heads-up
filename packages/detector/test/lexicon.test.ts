import { describe, expect, it } from 'vitest';
import lexicon from '../src/lexicon.json' with { type: 'json' };
import type { LexiconAsset } from '../src/lexicon-types.ts';
import { COMMON_ENGLISH } from './common-english.ts';

const assets = lexicon as LexiconAsset[];
const aliases = assets.flatMap((a) => a.aliases.map((alias) => ({ ...alias, symbol: a.symbol })));

describe('committed lexicon', () => {
  it('has no common English word tagged safe', () => {
    const offenders = aliases.filter((a) => a.risk === 'safe' && COMMON_ENGLISH.has(a.text));
    expect(offenders).toEqual([]);
  });

  it('never gives the same alias to two assets', () => {
    const owners = new Map<string, string>();
    const clashes = aliases.filter((a) => {
      const owner = owners.get(a.text);
      owners.set(a.text, a.symbol);
      return owner !== undefined && owner !== a.symbol;
    });
    expect(clashes).toEqual([]);
  });

  it('has unique symbols', () => {
    const symbols = assets.map((a) => a.symbol);
    expect(new Set(symbols).size).toBe(symbols.length);
  });
});
