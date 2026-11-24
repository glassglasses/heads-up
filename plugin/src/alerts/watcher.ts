import type { QuoteView } from '../cards/format.ts';

export const ALERT_PERCENT = 3;
export const MAX_ALERTS = 5;
export const ALERT_CHECK_MS = 30_000;

export interface AlertAsset {
  pair: string;
  symbol: string;
  name: string;
}

export interface Alert extends AlertAsset {
  /** Price when the alert was set. */
  base: number;
}

export interface AlertHit extends Alert {
  price: number;
  movePercent: number;
}

export interface AlertWatcherOptions {
  getQuote(pair: string): Promise<QuoteView>;
  onTrigger(hit: AlertHit): void;
  onChange(pairs: readonly string[]): void;
  onError(error: Error): void;
}

export interface AlertWatcher {
  /** Watches the asset for a move of ALERT_PERCENT either way from its current price. */
  arm(asset: AlertAsset): Promise<void>;
  disarm(pair: string): void;
  /** Called on a timer while the app runs; alerts live only as long as the app does. */
  check(): Promise<void>;
}

const asError = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));
const usablePrice = (price: number) => Number.isFinite(price) && price > 0;

export function createAlertWatcher(options: AlertWatcherOptions): AlertWatcher {
  const alerts = new Map<string, Alert>();
  let checking = false;
  const changed = () => options.onChange([...alerts.keys()]);

  return {
    async arm(asset) {
      const full = () => !alerts.has(asset.pair) && alerts.size >= MAX_ALERTS;
      const tooMany = () => new Error(`at most ${String(MAX_ALERTS)} alerts at a time`);
      if (full()) throw tooMany();
      const { price } = await options.getQuote(asset.pair);
      if (!usablePrice(price)) throw new Error(`no usable price for ${asset.symbol}`);
      // Checked again: other alerts may have been armed while this quote was loading.
      if (full()) throw tooMany();
      alerts.set(asset.pair, { ...asset, base: price });
      changed();
    },
    disarm(pair) {
      if (alerts.delete(pair)) changed();
    },
    async check() {
      if (checking) return;
      checking = true;
      try {
        for (const alert of [...alerts.values()]) {
          try {
            const { price } = await options.getQuote(alert.pair);
            if (!usablePrice(price)) continue;
            const movePercent = (price / alert.base - 1) * 100;
            // Skips an alert disarmed or re-armed while its quote was in flight.
            if (Math.abs(movePercent) < ALERT_PERCENT || alerts.get(alert.pair) !== alert) continue;
            alerts.delete(alert.pair);
            changed();
            options.onTrigger({ ...alert, price, movePercent });
          } catch (err) {
            options.onError(asError(err));
          }
        }
      } finally {
        checking = false;
      }
    },
  };
}
