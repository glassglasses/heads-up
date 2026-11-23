import { describe, expect, it } from 'vitest';
import { normalize } from './normalize.ts';

describe('normalize', () => {
  it('lowercases and turns punctuation into single spaces', () => {
    expect(normalize('Pump.fun')).toBe('pump fun');
  });

  it('strips diacritics', () => {
    expect(normalize('Équité')).toBe('equite');
  });

  it('collapses runs of separators and trims', () => {
    expect(normalize('  Bitcoin --  Cash! ')).toBe('bitcoin cash');
  });
});
