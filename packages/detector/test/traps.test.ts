import { describe, expect, it } from 'vitest';
import lexicon from '../src/lexicon.json' with { type: 'json' };
import type { LexiconAsset } from '../src/lexicon-types.ts';
import { createMatcher } from '../src/matcher.ts';

const matcher = createMatcher(lexicon as LexiconAsset[]);

describe('real lexicon traps', () => {
  it.each([
    'one more thing before we start',
    'can you link me the doc',
    'the cafe is near the station',
    'gas prices are up again',
    'the meteor shower on the horizon was beautiful',
    'I ate an apple and checked the weather',
    "let's meet at the circle in four hours",
    'the graph shows a curve going up',
  ])('finds nothing in "%s"', (sentence) => {
    expect(matcher.match(sentence)).toEqual([]);
  });
});
