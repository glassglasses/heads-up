import type { Api, OrderFill } from '../api.ts';
import type { Card, CardTimers } from '../cards/controller.ts';

export type OrderView =
  | { kind: 'confirm'; card: Card; quoteUsd: number }
  | { kind: 'submitting'; card: Card }
  | { kind: 'checking'; card: Card }
  | { kind: 'filled'; card: Card; fill: OrderFill; earlier: boolean }
  | { kind: 'failed'; card: Card; reason: string }
  | { kind: 'unknown'; card: Card };

export interface OrderFlowOptions {
  api: Pick<Api, 'placeOrder' | 'pollOrder'>;
  /** Read when the confirm screen opens; that amount is the one sent. */
  quoteUsd(): number;
  timers: CardTimers;
  onView(view: OrderView | null): void;
}

export interface OrderFlow {
  active(): boolean;
  tap(card: Card): void;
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
  const fills = new Map<string, OrderFill>();
  // Until an attempt fails for sure, a retry reuses its order id, so it must show its amount.
  const amounts = new Map<string, number>();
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
      amounts.delete(card.id);
    }
    if (result.kind === 'filled') fills.set(card.id, result.fill);
    show(result);
    closeLater();
  };

  const poll = (card: Card, clientOrderId: string, mySession: number, remaining: number) => {
    timer = options.timers.setTimeout(() => {
      timer = null;
      options.api
        .pollOrder(clientOrderId, card.pair)
        .then((result) => {
          if (mySession !== session) return;
          if (result.status === 'filled')
            finish(card, { kind: 'filled', card, fill: result.fill, earlier: false });
          else if (result.status === 'failed')
            finish(card, { kind: 'failed', card, reason: result.reason });
          else if (remaining > 1) poll(card, clientOrderId, mySession, remaining - 1);
          else finish(card, { kind: 'unknown', card });
        })
        .catch(() => {
          if (mySession !== session) return;
          if (remaining > 1) poll(card, clientOrderId, mySession, remaining - 1);
          else finish(card, { kind: 'unknown', card });
        });
    }, POLL_INTERVAL_MS);
  };

  const submit = (card: Card, quoteUsd: number) => {
    clearTimer();
    const mySession = session;
    const attempt = attempts.get(card.id) ?? 1;
    const clientOrderId = `${card.id}-${attempt}`;
    amounts.set(card.id, quoteUsd);
    show({ kind: 'submitting', card });
    options.api
      .placeOrder({ cardId: card.id, attempt, pair: card.pair, quoteUsd })
      .then((result) => {
        if (mySession !== session) return;
        if (result.status === 'filled')
          finish(card, { kind: 'filled', card, fill: result.fill, earlier: false });
        else if (result.status === 'failed')
          finish(card, { kind: 'failed', card, reason: result.reason });
        else {
          show({ kind: 'checking', card });
          poll(card, clientOrderId, mySession, MAX_POLLS);
        }
      })
      .catch((err: unknown) => {
        if (mySession !== session) return;
        finish(card, { kind: 'failed', card, reason: message(err) });
      });
  };

  return {
    active: () => view !== null,
    tap(card) {
      if (view === null) {
        const earlier = fills.get(card.id);
        if (earlier) {
          show({ kind: 'filled', card, fill: earlier, earlier: true });
          closeLater();
          return;
        }
        show({ kind: 'confirm', card, quoteUsd: amounts.get(card.id) ?? options.quoteUsd() });
        timer = options.timers.setTimeout(close, CONFIRM_TIMEOUT_MS);
        return;
      }
      if (view.kind === 'confirm') submit(view.card, view.quoteUsd);
      else if (CLOSABLE.has(view.kind)) close();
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
