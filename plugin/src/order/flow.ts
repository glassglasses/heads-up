import { OrderRefusedError, type Api, type OrderFill } from '../api.ts';
import type { Card, CardTimers } from '../cards/controller.ts';
import type { Venue } from '../config.ts';

export type OrderView =
  | {
      kind: 'confirm';
      card: Card;
      quoteUsd: number;
      venue: Venue;
      /** False for a retry that reuses an order id: its amount cannot change. */
      adjustable: boolean;
    }
  | { kind: 'submitting'; card: Card }
  | { kind: 'checking'; card: Card }
  | { kind: 'filled'; card: Card; fill: OrderFill; earlier: boolean; venue: Venue }
  | { kind: 'failed'; card: Card; reason: string }
  | { kind: 'unknown'; card: Card };

export interface OrderFlowOptions {
  api: Pick<Api, 'placeOrder' | 'pollOrder'>;
  /** Read when the confirm screen opens; that amount is the one sent. */
  quoteUsd(): number;
  /** Read with the amount when the confirm screen opens. */
  venue(): Venue;
  /** Amounts a swipe steps through on the confirm screen, ascending. */
  amounts: readonly number[];
  timers: CardTimers;
  onView(view: OrderView | null): void;
}

export interface OrderFlow {
  active(): boolean;
  tap(card: Card): void;
  /** Moves the confirm amount one step up or down; false when there is nothing to change. */
  stepAmount(direction: 1 | -1): boolean;
  cancel(): void;
  dispose(): void;
}

export const CONFIRM_TIMEOUT_MS = 8_000;
export const RESULT_VISIBLE_MS = 5_000;
export const POLL_INTERVAL_MS = 2_000;
export const MAX_POLLS = 6;

const CLOSABLE: ReadonlySet<OrderView['kind']> = new Set(['filled', 'failed', 'unknown']);

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function createOrderFlow(options: OrderFlowOptions): OrderFlow {
  const attempts = new Map<string, number>();
  const fills = new Map<string, { fill: OrderFill; venue: Venue }>();
  // Until an attempt fails for sure, a retry reuses its order id, so it keeps its amount and venue.
  const pinned = new Map<string, { quoteUsd: number; venue: Venue }>();
  let view: OrderView | null = null;
  let timer: unknown = null;
  let session = 0;

  const clearTimer = () => {
    if (timer !== null) options.timers.clearTimeout(timer);
    timer = null;
  };

  const show = (next: OrderView | null) => {
    view = next;
    options.onView(next);
  };

  const close = () => {
    clearTimer();
    session++;
    show(null);
  };

  const closeLater = () => {
    clearTimer();
    timer = options.timers.setTimeout(close, RESULT_VISIBLE_MS);
  };

  const finish = (card: Card, result: OrderView) => {
    if (result.kind === 'failed') {
      attempts.set(card.id, (attempts.get(card.id) ?? 1) + 1);
      pinned.delete(card.id);
    }
    if (result.kind === 'filled') fills.set(card.id, { fill: result.fill, venue: result.venue });
    show(result);
    closeLater();
  };

  const poll = (
    card: Card,
    venue: Venue,
    clientOrderId: string,
    mySession: number,
    remaining: number,
  ) => {
    timer = options.timers.setTimeout(() => {
      timer = null;
      options.api
        .pollOrder(clientOrderId, card.pair, venue)
        .then((result) => {
          if (mySession !== session) return;
          if (result.status === 'filled')
            finish(card, { kind: 'filled', card, fill: result.fill, earlier: false, venue });
          else if (result.status === 'failed')
            finish(card, { kind: 'failed', card, reason: result.reason });
          else if (remaining > 1) poll(card, venue, clientOrderId, mySession, remaining - 1);
          else finish(card, { kind: 'unknown', card });
        })
        .catch(() => {
          if (mySession !== session) return;
          if (remaining > 1) poll(card, venue, clientOrderId, mySession, remaining - 1);
          else finish(card, { kind: 'unknown', card });
        });
    }, POLL_INTERVAL_MS);
  };

  const submit = (card: Card, quoteUsd: number, venue: Venue) => {
    clearTimer();
    const mySession = session;
    const attempt = attempts.get(card.id) ?? 1;
    const clientOrderId = `${card.id}-${attempt}`;
    pinned.set(card.id, { quoteUsd, venue });
    show({ kind: 'submitting', card });
    options.api
      .placeOrder({ cardId: card.id, attempt, pair: card.pair, quoteUsd, venue })
      .then((result) => {
        if (mySession !== session) return;
        if (result.status === 'filled')
          finish(card, { kind: 'filled', card, fill: result.fill, earlier: false, venue });
        else if (result.status === 'failed')
          finish(card, { kind: 'failed', card, reason: result.reason });
        else {
          show({ kind: 'checking', card });
          poll(card, venue, clientOrderId, mySession, MAX_POLLS);
        }
      })
      .catch((err: unknown) => {
        if (mySession !== session) return;
        if (err instanceof OrderRefusedError) {
          finish(card, { kind: 'failed', card, reason: message(err) });
          return;
        }
        // The order may have been sent: keep its id and ask for its status instead of failing.
        show({ kind: 'checking', card });
        poll(card, venue, clientOrderId, mySession, MAX_POLLS);
      });
  };

  return {
    active: () => view !== null,
    tap(card) {
      if (view === null) {
        const earlier = fills.get(card.id);
        if (earlier) {
          show({ kind: 'filled', card, ...earlier, earlier: true });
          closeLater();
          return;
        }
        const kept = pinned.get(card.id);
        show({
          kind: 'confirm',
          card,
          quoteUsd: kept?.quoteUsd ?? options.quoteUsd(),
          venue: kept?.venue ?? options.venue(),
          adjustable: kept === undefined,
        });
        timer = options.timers.setTimeout(close, CONFIRM_TIMEOUT_MS);
        return;
      }
      if (view.kind === 'confirm') submit(view.card, view.quoteUsd, view.venue);
      else if (CLOSABLE.has(view.kind)) close();
    },
    stepAmount(direction) {
      if (view?.kind !== 'confirm' || !view.adjustable) return false;
      const amounts = options.amounts;
      const index = amounts.indexOf(view.quoteUsd);
      const next = amounts[Math.min(Math.max(index + direction, 0), amounts.length - 1)];
      // An amount outside the list cannot be stepped from, so the swipe cancels instead.
      if (index === -1 || next === undefined) return false;
      if (next === view.quoteUsd) return true;
      clearTimer();
      show({ ...view, quoteUsd: next });
      timer = options.timers.setTimeout(close, CONFIRM_TIMEOUT_MS);
      return true;
    },
    cancel() {
      if (view && (view.kind === 'confirm' || CLOSABLE.has(view.kind))) close();
    },
    dispose() {
      clearTimer();
      session++;
      view = null;
    },
  };
}
