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
  fuzzy: boolean;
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

interface Candidate {
  entry: AliasEntry;
  length: number;
  fuzzy: boolean;
}

export const CONTEXT_WINDOW_WORDS = 12;
const FUZZY_MIN_LENGTH = 7;
const SINGLE_LETTER = /^[a-z]$/;
const STANDALONE_LETTERS = new Set(['a', 'i']);
const CONTRACTION = /['’](s|m|t|d|ll|re|ve)\b/gi;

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

function mergeLetterRun(run: string[]): string[] {
  if (run.length < 2 || run.every((letter) => STANDALONE_LETTERS.has(letter))) return run;
  const [first, ...rest] = run;
  if (first !== undefined && STANDALONE_LETTERS.has(first) && rest.length >= 2) {
    return [first, rest.join('')];
  }
  return [run.join('')];
}

export function tokenize(text: string): string[] {
  const words = normalize(text.replace(CONTRACTION, '')).split(' ').filter(Boolean);
  const tokens: string[] = [];
  let run: string[] = [];
  const flushRun = () => {
    tokens.push(...mergeLetterRun(run));
    run = [];
  };
  for (const word of words) {
    if (SINGLE_LETTER.test(word)) {
      run.push(word);
      continue;
    }
    flushRun();
    tokens.push(word);
  }
  flushRun();
  return tokens;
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
      const key = tokenize(alias.text).join(' ');
      if (!key || exact.has(key)) continue;
      const entry = { asset, text: alias.text, risk: alias.risk };
      exact.set(key, entry);
      const wordCount = key.split(' ').length;
      maxWords = Math.max(maxWords, wordCount);
      if (alias.risk === 'safe' && wordCount === 1 && key.length >= FUZZY_MIN_LENGTH) {
        fuzzy.push(entry);
      }
    }
  }

  const candidatesAt = (words: string[], start: number): Candidate[] => {
    const found: Candidate[] = [];
    for (let n = Math.min(maxWords, words.length - start); n >= 1; n--) {
      const entry = exact.get(words.slice(start, start + n).join(' '));
      if (entry) found.push({ entry, length: n, fuzzy: false });
    }
    const word = words[start];
    if (found.length === 0 && word && word.length >= FUZZY_MIN_LENGTH) {
      const entry = fuzzy.find((f) => withinOneEdit(f.text, word));
      if (entry) found.push({ entry, length: 1, fuzzy: true });
    }
    return found;
  };

  const needsContext = (c: Candidate) => c.entry.risk === 'risky' || c.fuzzy;

  return {
    match(text) {
      const words = tokenize(text);
      const seen = new Set<string>();
      const detections: Detection[] = [];
      let i = 0;
      while (i < words.length) {
        const accepted = candidatesAt(words, i).find(
          (c) => !needsContext(c) || hasContext(words, i, i + c.length),
        );
        if (!accepted) {
          i++;
          continue;
        }
        const { entry, length, fuzzy: isFuzzy } = accepted;
        if (!seen.has(entry.asset.symbol)) {
          seen.add(entry.asset.symbol);
          detections.push({
            symbol: entry.asset.symbol,
            pair: entry.asset.pair,
            name: entry.asset.name,
            kind: entry.asset.kind,
            alias: entry.text,
            risk: entry.risk,
            fuzzy: isFuzzy,
            wordIndex: i,
          });
        }
        i += length;
      }
      return detections;
    },
  };
}
