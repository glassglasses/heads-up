import { beforeEach, describe, expect, it } from 'vitest';
import { OrderRefusedError, type OrderRequest, type OrderResult } from '../api.ts';
import type { Card, CardTimers } from '../cards/controller.ts';
import type { Venue } from '../config.ts';
import {
  CONFIRM_TIMEOUT_MS,
  MAX_POLLS,
  POLL_INTERVAL_MS,
  RESULT_VISIBLE_MS,
  createOrderFlow,
  type OrderFlow,
  type OrderView,
} from './flow.ts';

class ManualTimers implements CardTimers {
  private pending = new Map<number, { at: number; run: () => void }>();
  private next = 1;
  clock = 0;

  setTimeout(run: () => void, ms: number) {
    this.pending.set(this.next, { at: this.clock + ms, run });
    return this.next++;
  }

  clearTimeout(handle: unknown) {
    this.pending.delete(handle as number);
  }

  advance(ms: number) {
    this.clock += ms;
    for (const [handle, timer] of [...this.pending]) {
      if (timer.at <= this.clock) {
        this.pending.delete(handle);
        timer.run();
      }
    }
  }
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

const card: Card = {
  id: 'c0ffee',
  symbol: 'SOL',
  pair: 'SOLUSDT',
  name: 'Solana',
  kind: 'crypto',
  shownAt: 0,
};
const fill = { pair: 'SOLUSDT', qty: 0.25, avgPrice: 200, quoteSpent: 50, partial: false };

describe('createOrderFlow', () => {
  let timers: ManualTimers;
  let views: (OrderView | null)[];
  let placed: OrderRequest[];
  let polled: string[];
  let polledVenues: Venue[];
  let placeResult: () => Promise<OrderResult>;
  let pollResult: () => Promise<OrderResult>;
  let flow: OrderFlow;
  let amount: number;
  let venue: Venue;

  const kinds = () => views.map((v) => v?.kind ?? null);

  const confirmAndSubmit = async () => {
    flow.tap(card);
    flow.tap(card);
    await settle();
  };

  beforeEach(() => {
    timers = new ManualTimers();
    amount = 50;
    venue = 'binance';
    views = [];
    placed = [];
    polled = [];
    polledVenues = [];
    placeResult = () => Promise.resolve({ status: 'filled', fill });
    pollResult = () => Promise.resolve({ status: 'pending' });
    flow = createOrderFlow({
      api: {
        placeOrder: (request) => {
          placed.push(request);
          return placeResult();
        },
        pollOrder: (id, _pair, pollVenue) => {
          polled.push(id);
          polledVenues.push(pollVenue);
          return pollResult();
        },
      },
      quoteUsd: () => amount,
      venue: () => venue,
      amounts: [25, 50, 100],
      timers,
      onView: (view) => views.push(view),
    });
  });

  it('asks for confirmation before anything is sent', () => {
    flow.tap(card);
    expect([kinds(), placed]).toEqual([['confirm'], []]);
  });

  it('cancels by itself after the confirm timeout', () => {
    flow.tap(card);
    timers.advance(CONFIRM_TIMEOUT_MS);
    expect([kinds(), placed]).toEqual([['confirm', null], []]);
  });

  it('cancels on request', () => {
    flow.tap(card);
    flow.cancel();
    expect([kinds(), placed]).toEqual([['confirm', null], []]);
  });

  it('places exactly one order on confirm and shows the fill', async () => {
    flow.tap(card);
    flow.tap(card);
    flow.tap(card);
    await settle();
    expect(placed).toEqual([
      { cardId: 'c0ffee', attempt: 1, pair: 'SOLUSDT', quoteUsd: 50, venue: 'binance' },
    ]);
    expect(kinds()).toEqual(['confirm', 'submitting', 'filled']);
    expect(views.at(-1)).toMatchObject({ earlier: false });
  });

  it('sends the amount shown on the confirm screen, not a later setting', async () => {
    flow.tap(card);
    amount = 100;
    flow.tap(card);
    await settle();
    expect([views[0], placed[0]?.quoteUsd]).toEqual([
      { kind: 'confirm', card, quoteUsd: 50, venue: 'binance', adjustable: true },
      50,
    ]);
  });

  it('does not let the confirm timeout fire after submitting', async () => {
    placeResult = () => new Promise(() => {});
    flow.tap(card);
    flow.tap(card);
    timers.advance(CONFIRM_TIMEOUT_MS);
    expect(kinds()).toEqual(['confirm', 'submitting']);
  });

  it('closes the result after a while', async () => {
    await confirmAndSubmit();
    timers.advance(RESULT_VISIBLE_MS);
    expect(flow.active()).toBe(false);
  });

  it('retries a failed card with the next attempt', async () => {
    placeResult = () => Promise.resolve({ status: 'failed', reason: 'no balance' });
    await confirmAndSubmit();
    flow.cancel();
    placeResult = () => Promise.resolve({ status: 'filled', fill });
    await confirmAndSubmit();
    expect(placed.map((p) => p.attempt)).toEqual([1, 2]);
  });

  it('polls a pending order instead of sending it again', async () => {
    placeResult = () => Promise.resolve({ status: 'pending' });
    await confirmAndSubmit();
    pollResult = () => Promise.resolve({ status: 'filled', fill });
    timers.advance(POLL_INTERVAL_MS);
    await settle();
    expect([placed.length, polled, views.at(-1)?.kind]).toEqual([1, ['c0ffee-1'], 'filled']);
  });

  it('gives up polling with an unknown status and keeps the attempt number', async () => {
    placeResult = () => Promise.resolve({ status: 'pending' });
    await confirmAndSubmit();
    for (let i = 0; i < MAX_POLLS; i++) {
      timers.advance(POLL_INTERVAL_MS);
      await settle();
    }
    expect([polled.length, views.at(-1)?.kind]).toEqual([MAX_POLLS, 'unknown']);
    flow.cancel();
    await confirmAndSubmit();
    expect(placed.map((p) => p.attempt)).toEqual([1, 1]);
  });

  it('retries an unresolved attempt with its original amount', async () => {
    placeResult = () => Promise.resolve({ status: 'pending' });
    await confirmAndSubmit();
    for (let i = 0; i < MAX_POLLS; i++) {
      timers.advance(POLL_INTERVAL_MS);
      await settle();
    }
    flow.cancel();
    amount = 100;
    await confirmAndSubmit();
    expect(placed.map((p) => [p.attempt, p.quoteUsd])).toEqual([
      [1, 50],
      [1, 50],
    ]);
  });

  it('sends and polls on the venue shown on the confirm screen', async () => {
    placeResult = () => Promise.resolve({ status: 'pending' });
    venue = 'hyperliquid';
    flow.tap(card);
    venue = 'binance';
    flow.tap(card);
    await settle();
    timers.advance(POLL_INTERVAL_MS);
    await settle();
    expect([placed[0]?.venue, polledVenues]).toEqual(['hyperliquid', ['hyperliquid']]);
  });

  it('retries an unresolved attempt on its original venue', async () => {
    placeResult = () => Promise.resolve({ status: 'pending' });
    venue = 'hyperliquid';
    await confirmAndSubmit();
    for (let i = 0; i < MAX_POLLS; i++) {
      timers.advance(POLL_INTERVAL_MS);
      await settle();
    }
    flow.cancel();
    venue = 'binance';
    await confirmAndSubmit();
    expect(placed.map((p) => [p.attempt, p.venue])).toEqual([
      [1, 'hyperliquid'],
      [1, 'hyperliquid'],
    ]);
  });

  it('uses the new amount once an attempt has failed', async () => {
    placeResult = () => Promise.resolve({ status: 'failed', reason: 'rejected' });
    await confirmAndSubmit();
    flow.cancel();
    amount = 100;
    await confirmAndSubmit();
    expect(placed.map((p) => [p.attempt, p.quoteUsd])).toEqual([
      [1, 50],
      [2, 100],
    ]);
  });

  it('keeps polling through a failed poll', async () => {
    placeResult = () => Promise.resolve({ status: 'pending' });
    await confirmAndSubmit();
    pollResult = () => Promise.reject(new Error('offline'));
    timers.advance(POLL_INTERVAL_MS);
    await settle();
    pollResult = () => Promise.resolve({ status: 'filled', fill });
    timers.advance(POLL_INTERVAL_MS);
    await settle();
    expect(views.at(-1)?.kind).toBe('filled');
  });

  it('reports a refused request as failed', async () => {
    placeResult = () => Promise.reject(new OrderRefusedError('too many orders, wait a minute'));
    await confirmAndSubmit();
    expect(views.at(-1)).toMatchObject({
      kind: 'failed',
      reason: 'too many orders, wait a minute',
    });
  });

  it('checks an order whose request was cut off instead of sending a second one', async () => {
    placeResult = () => Promise.reject(new DOMException('timed out', 'TimeoutError'));
    await confirmAndSubmit();
    timers.advance(POLL_INTERVAL_MS);
    await settle();
    expect([kinds().at(-1), polled, placed.length]).toEqual(['checking', ['c0ffee-1'], 1]);
  });

  it('closes a result screen on tap so the next tap can retry', async () => {
    placeResult = () => Promise.resolve({ status: 'failed', reason: 'no balance' });
    await confirmAndSubmit();
    flow.tap(card);
    expect(flow.active()).toBe(false);
    flow.tap(card);
    expect(views.at(-1)?.kind).toBe('confirm');
  });

  it('shows the earlier fill instead of buying a card twice', async () => {
    await confirmAndSubmit();
    flow.cancel();
    flow.tap(card);
    expect(views.at(-1)).toMatchObject({ kind: 'filled', earlier: true });
    flow.tap(card);
    await settle();
    expect(placed).toHaveLength(1);
  });

  it('shows a checking screen while polling', async () => {
    placeResult = () => Promise.resolve({ status: 'pending' });
    await confirmAndSubmit();
    expect(views.at(-1)?.kind).toBe('checking');
  });

  it('retries with the next attempt after a poll reports failure', async () => {
    placeResult = () => Promise.resolve({ status: 'pending' });
    await confirmAndSubmit();
    pollResult = () => Promise.resolve({ status: 'failed', reason: 'never reached Binance' });
    timers.advance(POLL_INTERVAL_MS);
    await settle();
    flow.cancel();
    placeResult = () => Promise.resolve({ status: 'filled', fill });
    await confirmAndSubmit();
    expect(placed.map((p) => p.attempt)).toEqual([1, 2]);
  });

  it('ignores cancel while the order is being placed', () => {
    placeResult = () => new Promise(() => {});
    flow.tap(card);
    flow.tap(card);
    flow.cancel();
    expect(flow.active()).toBe(true);
  });

  it('drops late results after dispose', async () => {
    let resolve: (r: OrderResult) => void = () => {};
    placeResult = () => new Promise((r) => (resolve = r));
    flow.tap(card);
    flow.tap(card);
    flow.dispose();
    resolve({ status: 'filled', fill });
    await settle();
    expect(kinds()).toEqual(['confirm', 'submitting']);
  });

  describe('amount by swipe', () => {
    it('steps the confirm amount within the list and sends the one shown', async () => {
      flow.tap(card);
      flow.stepAmount(1);
      flow.stepAmount(1);
      flow.stepAmount(1);
      flow.stepAmount(-1);
      flow.tap(card);
      await settle();
      expect(placed.map((r) => r.quoteUsd)).toEqual([50]);
    });

    it('restarts the auto-cancel when the amount changes', () => {
      flow.tap(card);
      timers.advance(CONFIRM_TIMEOUT_MS - 1);
      flow.stepAmount(1);
      timers.advance(CONFIRM_TIMEOUT_MS - 1);
      expect(views.at(-1)).toMatchObject({ kind: 'confirm', quoteUsd: 100 });
    });

    it('lets a swipe cancel when the amount is not one it can step from', () => {
      const odd = createOrderFlow({
        api: {
          placeOrder: () => Promise.resolve({ status: 'pending' }),
          pollOrder: () => Promise.resolve({ status: 'pending' }),
        },
        quoteUsd: () => 40,
        venue: () => 'binance',
        amounts: [25, 50, 100],
        timers,
        onView: () => {},
      });
      odd.tap(card);
      expect(odd.stepAmount(1)).toBe(false);
    });

    it('does not change the amount once the order is being placed', async () => {
      placeResult = () => new Promise(() => {});
      flow.tap(card);
      flow.tap(card);
      expect([flow.stepAmount(1), placed.map((r) => r.quoteUsd)]).toEqual([false, [50]]);
    });

    it('locks the amount of a retry that reuses an order id', async () => {
      placeResult = () => Promise.resolve({ status: 'pending' });
      pollResult = () => Promise.reject(new Error('offline'));
      flow.tap(card);
      flow.tap(card);
      await settle();
      for (let i = 0; i < MAX_POLLS; i++) {
        timers.advance(POLL_INTERVAL_MS);
        await settle();
      }
      timers.advance(RESULT_VISIBLE_MS);
      flow.tap(card);
      expect([flow.stepAmount(1), views.at(-1)]).toEqual([
        false,
        expect.objectContaining({ kind: 'confirm', quoteUsd: 50, adjustable: false }),
      ]);
    });
  });
});
