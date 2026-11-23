export interface Point {
  x: number;
  y: number;
}

export interface SparklineGeometry {
  points: Point[];
  /** Height of the first value, drawn as a reference line so the 24 h direction reads at a glance. */
  baselineY: number;
}

export interface Box {
  width: number;
  height: number;
  padding: number;
}

export function sparkline(values: readonly number[], box: Box): SparklineGeometry | null {
  if (values.length < 2 || !values.every((v) => Number.isFinite(v))) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const innerWidth = box.width - 2 * box.padding;
  const innerHeight = box.height - 2 * box.padding;
  const range = max - min;
  const yOf = (v: number) =>
    range === 0 ? box.height / 2 : box.padding + ((max - v) / range) * innerHeight;
  const step = innerWidth / (values.length - 1);
  return {
    points: values.map((v, i) => ({ x: box.padding + i * step, y: yOf(v) })),
    baselineY: yOf(values[0] ?? min),
  };
}
