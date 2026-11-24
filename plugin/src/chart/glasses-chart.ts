export interface ChartSink<T> {
  /** Shows the series, or clears the chart area with `null`. */
  show(values: T | null): void;
}

export interface GlassesChartOptions<T> {
  render(values: T | null): Promise<Uint8Array>;
  send(image: Uint8Array): Promise<boolean>;
  onError(error: Error): void;
  /** Waits before each write so the lighter text update goes over BLE first. */
  settle?(): Promise<void>;
}

export const CHART_SETTLE_MS = 300;
// What the container holds is unknown: a new container, or a write that may have half-landed.
const UNKNOWN = '';
const BLANK = 'none';

const keyOf = (values: unknown) => (values === null ? BLANK : JSON.stringify(values));
const asError = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));
const defaultSettle = () =>
  new Promise<void>((resolve) => globalThis.setTimeout(resolve, CHART_SETTLE_MS));

/** One image write at a time; the latest request wins, repeats are skipped. */
export function createGlassesChart<T>(options: GlassesChartOptions<T>): ChartSink<T> {
  const settle = options.settle ?? defaultSettle;
  let shownKey = UNKNOWN;
  let wanted: { key: string; values: T | null } | null = null;
  let busy = false;

  const write = async (values: T | null) => {
    if (!(await options.send(await options.render(values)))) {
      throw new Error('chart image update rejected');
    }
  };

  const pump = async () => {
    if (busy) return;
    busy = true;
    try {
      while (wanted && wanted.key !== shownKey) {
        await settle();
        const next = wanted;
        if (next.key === shownKey) break;
        shownKey = UNKNOWN;
        try {
          await write(next.values);
          shownKey = next.key;
        } catch (err) {
          if (wanted === next) wanted = null;
          options.onError(asError(err));
          // Never leave another asset's chart next to the new card.
          if (next.values !== null) {
            await write(null).then(
              () => (shownKey = BLANK),
              () => {},
            );
          }
        }
      }
    } finally {
      busy = false;
    }
  };

  return {
    show(values) {
      wanted = { key: keyOf(values), values };
      void pump();
    },
  };
}
