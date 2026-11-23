import { describe, expect, it } from 'vitest';
import { createHistoryCursor } from './history-cursor.ts';

describe('createHistoryCursor', () => {
  it('starts live and steps into older cards', () => {
    const cursor = createHistoryCursor();
    expect([cursor.position(3), cursor.older(3), cursor.older(3)]).toEqual([null, 0, 1]);
  });

  it('stops at the oldest card', () => {
    const cursor = createHistoryCursor();
    cursor.older(2);
    cursor.older(2);
    expect(cursor.older(2)).toBe(1);
  });

  it('returns to live after the newest card', () => {
    const cursor = createHistoryCursor();
    cursor.older(3);
    expect(cursor.newer(3)).toBeNull();
  });

  it('does nothing with an empty history', () => {
    expect(createHistoryCursor().older(0)).toBeNull();
  });

  it('clamps when the history shrinks', () => {
    const cursor = createHistoryCursor();
    cursor.older(5);
    cursor.older(5);
    cursor.older(5);
    expect(cursor.position(2)).toBe(1);
  });

  it('reset goes back to live', () => {
    const cursor = createHistoryCursor();
    cursor.older(3);
    cursor.reset();
    expect(cursor.position(3)).toBeNull();
  });
});
