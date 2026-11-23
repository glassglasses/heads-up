import { describe, expect, it } from 'vitest';
import { createLatencyTracker } from './latency.ts';

describe('createLatencyTracker', () => {
  it('measures each stage from the first time the asset was heard', () => {
    let t = 0;
    const tracker = createLatencyTracker(() => t);
    tracker.heard('SOL');
    t = 100;
    tracker.heard('SOL');
    t = 200;
    tracker.shown('SOL', 'c1');
    t = 900;
    tracker.reached('quote', 'c1');
    t = 2_500;
    tracker.reached('why', 'c1');
    expect(tracker.summary()).toEqual({
      card: { count: 1, p50: 200, p90: 200 },
      quote: { count: 1, p50: 900, p90: 900 },
      why: { count: 1, p50: 2_500, p90: 2_500 },
    });
  });

  it('starts fresh for a later mention even if the earlier card never got its why line', () => {
    let t = 0;
    const tracker = createLatencyTracker(() => t);
    tracker.heard('SOL');
    tracker.shown('SOL', 'c1');
    t = 60_000;
    tracker.heard('SOL');
    t = 60_300;
    tracker.shown('SOL', 'c2');
    expect(tracker.summary().card).toEqual({ count: 2, p50: 0, p90: 300 });
  });

  it('ignores cards whose asset was never heard', () => {
    const tracker = createLatencyTracker(() => 0);
    tracker.shown('BTC', 'c1');
    tracker.reached('quote', 'c1');
    expect(tracker.summary()).toEqual({ card: null, quote: null, why: null });
  });

  it('reports median and 90th percentile', () => {
    let t = 0;
    const tracker = createLatencyTracker(() => t);
    for (let i = 1; i <= 10; i++) {
      t = 0;
      tracker.heard(`A${i}`);
      t = i * 100;
      tracker.shown(`A${i}`, `c${i}`);
    }
    expect(tracker.summary().card).toEqual({ count: 10, p50: 500, p90: 900 });
  });
});
