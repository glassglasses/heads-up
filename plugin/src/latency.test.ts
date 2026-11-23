import { describe, expect, it } from 'vitest';
import { MAX_SAMPLES, createLatencyTracker } from './latency.ts';

describe('createLatencyTracker', () => {
  it('measures the card from its segment and later stages from the card', () => {
    let t = 1_000;
    const tracker = createLatencyTracker(() => t);
    t = 1_040;
    tracker.shown('c1', 1_000);
    t = 1_940;
    tracker.reached('cardToPrice', 'c1');
    t = 3_040;
    tracker.reached('cardToWhy', 'c1');
    expect(tracker.summary()).toEqual({
      audioToInterim: null,
      audioToFinal: null,
      segmentToCard: { count: 1, p50: 40, p90: 40 },
      cardToPrice: { count: 1, p50: 900, p90: 900 },
      cardToWhy: { count: 1, p50: 2_000, p90: 2_000 },
    });
  });

  it('records speech-to-text delays and ignores impossible ones', () => {
    const tracker = createLatencyTracker(() => 0);
    tracker.measured('audioToFinal', 420);
    tracker.measured('audioToFinal', -5);
    tracker.measured('audioToInterim', Number.NaN);
    expect([tracker.summary().audioToFinal, tracker.summary().audioToInterim]).toEqual([
      { count: 1, p50: 420, p90: 420 },
      null,
    ]);
  });

  it('does not count queue time for a card shown later', () => {
    const tracker = createLatencyTracker(() => 50_000);
    tracker.shown('queued', null);
    expect(tracker.summary().segmentToCard).toBeNull();
  });

  it('forgets an abandoned card', () => {
    const tracker = createLatencyTracker(() => 0);
    tracker.shown('c1', null);
    tracker.abandon('c1');
    tracker.reached('cardToWhy', 'c1');
    expect(tracker.summary().cardToWhy).toBeNull();
  });

  it('keeps a bounded number of samples', () => {
    const tracker = createLatencyTracker(() => 0);
    for (let i = 0; i < MAX_SAMPLES + 20; i++) tracker.shown(`c${i}`, 0);
    expect(tracker.summary().segmentToCard?.count).toBe(MAX_SAMPLES);
  });

  it('reports the nearest-rank median and 90th percentile', () => {
    let t = 0;
    const tracker = createLatencyTracker(() => t);
    for (let i = 1; i <= 10; i++) {
      t = i * 100;
      tracker.shown(`c${i}`, 0);
    }
    expect(tracker.summary().segmentToCard).toEqual({ count: 10, p50: 500, p90: 900 });
  });
});
