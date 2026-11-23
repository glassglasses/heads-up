export type LatencyStage =
  'audioToInterim' | 'audioToFinal' | 'segmentToCard' | 'cardToPrice' | 'cardToWhy';

export interface LatencyStats {
  count: number;
  p50: number;
  p90: number;
}

export interface LatencyTracker {
  now(): number;
  /** A card appeared; `segmentAt` is set only when the current transcript segment triggered it. */
  shown(cardId: string, segmentAt: number | null): void;
  reached(stage: 'cardToPrice' | 'cardToWhy', cardId: string): void;
  measured(stage: 'audioToInterim' | 'audioToFinal', ms: number): void;
  abandon(cardId: string): void;
  summary(): Record<LatencyStage, LatencyStats | null>;
}

const MEDIAN = 0.5;
const P90 = 0.9;
export const MAX_SAMPLES = 500;
const MAX_OPEN_CARDS = 50;

// Nearest-rank percentile: for an even count the median is the upper middle value.
function percentile(sorted: number[], q: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function stats(values: number[]): LatencyStats | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return { count: values.length, p50: percentile(sorted, MEDIAN), p90: percentile(sorted, P90) };
}

export function createLatencyTracker(now: () => number = () => performance.now()): LatencyTracker {
  const shownAt = new Map<string, number>();
  const samples: Record<LatencyStage, number[]> = {
    audioToInterim: [],
    audioToFinal: [],
    segmentToCard: [],
    cardToPrice: [],
    cardToWhy: [],
  };

  const record = (stage: LatencyStage, value: number) => {
    const list = samples[stage];
    list.push(value);
    if (list.length > MAX_SAMPLES) list.shift();
  };

  return {
    now,
    shown(cardId, segmentAt) {
      const t = now();
      if (segmentAt !== null) record('segmentToCard', t - segmentAt);
      shownAt.set(cardId, t);
      if (shownAt.size > MAX_OPEN_CARDS) {
        const oldest = shownAt.keys().next().value;
        if (oldest !== undefined) shownAt.delete(oldest);
      }
    },
    reached(stage, cardId) {
      const start = shownAt.get(cardId);
      if (start === undefined) return;
      record(stage, now() - start);
      if (stage === 'cardToWhy') shownAt.delete(cardId);
    },
    measured(stage, ms) {
      if (Number.isFinite(ms) && ms >= 0) record(stage, ms);
    },
    abandon(cardId) {
      shownAt.delete(cardId);
    },
    summary() {
      return {
        audioToInterim: stats(samples.audioToInterim),
        audioToFinal: stats(samples.audioToFinal),
        segmentToCard: stats(samples.segmentToCard),
        cardToPrice: stats(samples.cardToPrice),
        cardToWhy: stats(samples.cardToWhy),
      };
    },
  };
}
