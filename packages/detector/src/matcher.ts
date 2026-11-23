import { withinOneEdit } from './edit-distance.ts';
import type { AliasRisk, AssetKind, LexiconAsset } from './lexicon-types.ts';
import { normalize } from './normalize.ts';

export interface Detection {
  symbol: string;
  pair: string;
  name: string;
  kind: AssetKind;
  alias: string;
  risk: AliasRisk;
  wordIndex: number;
}

export interface Matcher {
  match(text: string): Detection[];
}

interface AliasEntry {
  asset: LexiconAsset;
  text: string;
  risk: AliasRisk;
}

export const CONTEXT_WINDOW_WORDS = 12;
const FUZZY_MIN_LENGTH = 7;
const SINGLE_LETTER = /^[a-z]$/;

export const CONTEXT_WORDS: ReadonlySet<string> = new Set([
  'coin',
  'coins',
  'token',
  'tokens',
  'price',
  'prices',
  'buy',
  'buying',
  'bought',
  'sell',
  'selling',
  'sold',
  'pump',
  'pumping',
  'dump',
  'dumping',
  'long',
  'short',
  'chart',
  'stock',
  'stocks',
  'shares',
  'earnings',
  'rally',
  'rallying',
  'crash',
  'crashing',
  'bullish',
  'bearish',
  'trading',
  'position',
  'portfolio',
  'percent',
  'ticker',
  'crypto',
  'market',
  'ath',
]);

export function tokenize(text: string): string[] {
  const words = normalize(text).split(' ').filter(Boolean);
  const merged: string[] = [];
  let letters = '';
  const flushLetters = () => {
    if (letters) merged.push(letters);
    letters = '';
  };
  for (const word of words) {
    if (SINGLE_LETTER.test(word)) {
      letters += word;
      continue;
    }
    flushLetters();
    merged.push(word);
  }
  flushLetters();
  return merged;
}

function hasContext(words: string[], start: number, end: number): boolean {
  const from = Math.max(0, start - CONTEXT_WINDOW_WORDS);
  const to = Math.min(words.length, end + CONTEXT_WINDOW_WORDS);
  for (let i = from; i < to; i++) {
    if (i >= start && i < end) continue;
    const word = words[i];
    if (word !== undefined && CONTEXT_WORDS.has(word)) return true;
  }
  return false;
}

export function createMatcher(assets: LexiconAsset[]): Matcher {
  const exact = new Map<string, AliasEntry>();
  const fuzzy: AliasEntry[] = [];
  let maxWords = 1;
  for (const asset of assets) {
    for (const alias of asset.aliases) {
      if (exact.has(alias.text)) continue;
      const entry = { asset, text: alias.text, risk: alias.risk };
      exact.set(alias.text, entry);
      const wordCount = alias.text.split(' ').length;
      maxWords = Math.max(maxWords, wordCount);
      if (alias.risk === 'safe' && wordCount === 1 && alias.text.length >= FUZZY_MIN_LENGTH) {
        fuzzy.push(entry);
      }
    }
  }

  const lookup = (words: string[], start: number): { entry: AliasEntry; length: number } | null => {
    for (let n = Math.min(maxWords, words.length - start); n >= 1; n--) {
      const entry = exact.get(words.slice(start, start + n).join(' '));
      if (entry) return { entry, length: n };
    }
    const word = words[start];
    if (word && word.length >= FUZZY_MIN_LENGTH - 1) {
      const entry = fuzzy.find((f) => withinOneEdit(f.text, word));
      if (entry) return { entry, length: 1 };
    }
    return null;
  };

  return {
    match(text) {
      const words = tokenize(text);
      const seen = new Set<string>();
      const detections: Detection[] = [];
      let i = 0;
      while (i < words.length) {
        const found = lookup(words, i);
        if (!found) {
          i++;
          continue;
        }
        const { entry, length } = found;
        const accepted = entry.risk === 'safe' || hasContext(words, i, i + length);
        if (accepted && !seen.has(entry.asset.symbol)) {
          seen.add(entry.asset.symbol);
          detections.push({
            symbol: entry.asset.symbol,
            pair: entry.asset.pair,
            name: entry.asset.name,
            kind: entry.asset.kind,
            alias: entry.text,
            risk: entry.risk,
            wordIndex: i,
          });
        }
        i += length;
      }
      return detections;
    },
  };
}
