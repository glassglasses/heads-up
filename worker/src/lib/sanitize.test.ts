import { describe, expect, it } from 'vitest';
import { cleanText, isGroundedReason } from './sanitize';

describe('cleanText', () => {
  it('removes control and bidi characters and collapses whitespace', () => {
    expect(cleanText('a\n\tb‮ c\u0000', 50)).toBe('a b c');
  });

  it('caps by code points without splitting surrogate pairs', () => {
    expect(cleanText('ab\u{1F600}cd', 3)).toBe('ab\u{1F600}');
  });
});

describe('isGroundedReason', () => {
  it('accepts numbers that appear in the headline', () => {
    expect(isGroundedReason('Q3 revenue up 20%', 'Q3 revenue beats, up 20%')).toBe(true);
  });

  it('rejects any currency', () => {
    expect(isGroundedReason('Buy now for 5 USD', 'Buy now for 5 USD')).toBe(false);
  });

  it('rejects numbers not in the headline', () => {
    expect(isGroundedReason('Up 40%', 'Shares rally')).toBe(false);
  });
});
