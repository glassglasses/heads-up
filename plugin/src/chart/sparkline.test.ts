import { describe, expect, it } from 'vitest';
import { sparkline } from './sparkline.ts';

const box = { width: 104, height: 54, padding: 2 };

describe('sparkline', () => {
  it('spans the box from the first to the last value, highest value at the top', () => {
    const geometry = sparkline([10, 20, 15], box);
    expect(geometry?.points).toEqual([
      { x: 2, y: 52 },
      { x: 52, y: 2 },
      { x: 102, y: 27 },
    ]);
  });

  it('puts the reference line at the first value', () => {
    expect(sparkline([15, 20, 10], box)?.baselineY).toBe(27);
  });

  it('draws a flat series across the middle', () => {
    expect(sparkline([5, 5], box)?.points.map((p) => p.y)).toEqual([27, 27]);
  });

  it.each([[[]], [[1]], [[1, Number.NaN]]])('refuses %j', (values) => {
    expect(sparkline(values, box)).toBeNull();
  });
});
