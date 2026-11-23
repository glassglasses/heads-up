export type LatencyStage = 'card' | 'quote' | 'why';

export interface LatencyStats {
  count: number;
  p50: number;
  p90: number;
}

export interface LatencyTracker {
  heard(symbol: string): void;
  shown(symbol: string, cardId: string): void;
  reached(stage: Exclude<LatencyStage, 'card'>, cardId: string): void;
  summary(): Record<LatencyStage, LatencyStats | null>;
}

const MEDIAN = 0.5;
const P90 = 0.9;

function percentile(sorted: number[], q: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function stats(values: number[]): LatencyStats | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return { count: values.length, p50: percentile(sorted, MEDIAN), p90: percentile(sorted, P90) };
}

/** Times each stage from the transcript segment in which the asset was first heard. */
export function createLatencyTracker(now: () => number = () => performance.now()): LatencyTracker {
  const heardAt = new Map<string, number>();
  const cardStart = new Map<string, number>();
  const samples: Record<LatencyStage, number[]> = { card: [], quote: [], why: [] };

  return {
    heard(symbol) {
      if (!heardAt.has(symbol)) heardAt.set(symbol, now());
    },
    shown(symbol, cardId) {
      const start = heardAt.get(symbol);
      heardAt.delete(symbol);
      if (start === undefined) return;
      cardStart.set(cardId, start);
      samples.card.push(now() - start);
    },
    reached(stage, cardId) {
      const start = cardStart.get(cardId);
      if (start === undefined) return;
      samples[stage].push(now() - start);
      if (stage === 'why') cardStart.delete(cardId);
    },
    summary() {
      return { card: stats(samples.card), quote: stats(samples.quote), why: stats(samples.why) };
    },
  };
}
