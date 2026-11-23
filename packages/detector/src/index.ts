import lexiconData from './lexicon.json' with { type: 'json' };
import type { LexiconAsset } from './lexicon-types.ts';

export * from './lexicon-types.ts';
export { normalize } from './normalize.ts';
export { createMatcher, type Detection, type Matcher } from './matcher.ts';

export const lexicon: readonly LexiconAsset[] = lexiconData as LexiconAsset[];
