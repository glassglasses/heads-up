import { describe, expect, it } from 'vitest';
import { directionOf, sparkPoints } from './phone.ts';

describe('directionOf', () => {
  it('colors by the sign of the change', () => {
    expect([directionOf(2.5), directionOf(-0.4), directionOf(0)]).toEqual(['up', 'down', 'flat']);
  });

  it('treats a change that rounds to zero as flat', () => {
    expect([directionOf(0.001), directionOf(-0.004)]).toEqual(['flat', 'flat']);
  });

  it('treats a non-finite change as flat', () => {
    expect(directionOf(Number.NaN)).toBe('flat');
  });
});

describe('sparkPoints', () => {
  it('maps the series into the tile chart box', () => {
    const chart = sparkPoints([1, 3, 2]);
    expect(chart).toEqual({ points: '3.0,37.0 56.0,3.0 109.0,20.0', baselineY: 37 });
  });

  it('refuses series that cannot be drawn', () => {
    expect([sparkPoints([1]), sparkPoints([1, Number.NaN])]).toEqual([null, null]);
  });
});
