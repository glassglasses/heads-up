import { describe, expect, it } from 'vitest';
import transcripts from './fixtures/transcripts.json' with { type: 'json' };
import lexicon from '../src/lexicon.json' with { type: 'json' };
import type { LexiconAsset } from '../src/lexicon-types.ts';
import { createMatcher, tokenize } from '../src/matcher.ts';

interface Fixture {
  text: string;
  expected: string[];
}

const PRECISION_TARGET = 0.95;
const RECALL_TARGET = 0.9;
const MAX_MS_PER_FRAGMENT = 5;

const matcher = createMatcher(lexicon as LexiconAsset[]);
const fixtures = transcripts as Fixture[];

function score() {
  let truePositives = 0;
  let falsePositives = 0;
  let falseNegatives = 0;
  const misses: string[] = [];
  for (const { text, expected } of fixtures) {
    const found = new Set(matcher.match(text).map((d) => d.symbol));
    const wanted = new Set(expected);
    for (const symbol of found) {
      if (wanted.has(symbol)) truePositives++;
      else {
        falsePositives++;
        misses.push(`unexpected ${symbol} in "${text}"`);
      }
    }
    for (const symbol of wanted) {
      if (!found.has(symbol)) {
        falseNegatives++;
        misses.push(`missed ${symbol} in "${text}"`);
      }
    }
  }
  return {
    precision: truePositives / Math.max(1, truePositives + falsePositives),
    recall: truePositives / Math.max(1, truePositives + falseNegatives),
    misses,
  };
}

describe('detector on annotated transcripts', () => {
  const result = score();

  it(`reaches ${PRECISION_TARGET * 100}% precision`, () => {
    expect(result.precision, result.misses.join('\n')).toBeGreaterThanOrEqual(PRECISION_TARGET);
  });

  it(`reaches ${RECALL_TARGET * 100}% recall`, () => {
    expect(result.recall, result.misses.join('\n')).toBeGreaterThanOrEqual(RECALL_TARGET);
  });

  it('matches the figures published in the README (97.0% precision, 91.4% recall)', () => {
    expect([result.precision, result.recall].map((r) => (r * 100).toFixed(1))).toEqual([
      '97.0',
      '91.4',
    ]);
  });

  it('only uses trap sentences that contain a lexicon alias', () => {
    const aliases = new Set(
      (lexicon as LexiconAsset[]).flatMap((a) => a.aliases.map((alias) => alias.text)),
    );
    const inert = fixtures
      .filter((f) => f.expected.length === 0)
      .filter((f) => !tokenize(f.text).some((token) => aliases.has(token)))
      .map((f) => f.text);
    expect(inert).toEqual([]);
  });

  it(`matches a fragment in under ${MAX_MS_PER_FRAGMENT} ms`, () => {
    const started = performance.now();
    for (const { text } of fixtures) matcher.match(text);
    const perFragment = (performance.now() - started) / fixtures.length;
    expect(perFragment).toBeLessThan(MAX_MS_PER_FRAGMENT);
  });
});
