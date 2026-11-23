export interface ChartSink {
  /** Shows the series, or clears the chart area with `null`. */
  show(values: readonly number[] | null): void;
}

export interface GlassesChartOptions {
  render(values: readonly number[] | null): Promise<Uint8Array>;
  send(image: Uint8Array): Promise<boolean>;
  onError(error: Error): void;
}

const keyOf = (values: readonly number[] | null) => (values ? values.join(',') : 'none');

/** One image write at a time over BLE; the latest request wins and repeats are skipped. */
export function createGlassesChart(options: GlassesChartOptions): ChartSink {
  // The image container starts with no content: the first request, even a blank one, is sent.
  let shownKey = '';
  let wanted: { key: string; values: readonly number[] | null } | null = null;
  let busy = false;

  const pump = async () => {
    if (busy) return;
    busy = true;
    try {
      while (wanted && wanted.key !== shownKey) {
        const next = wanted;
        const ok = await options.send(await options.render(next.values));
        if (!ok) throw new Error('chart image update rejected');
        shownKey = next.key;
      }
    } catch (err) {
      wanted = null;
      options.onError(err instanceof Error ? err : new Error(String(err)));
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
