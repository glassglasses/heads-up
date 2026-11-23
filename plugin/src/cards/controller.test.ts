import { beforeEach, describe, expect, it } from 'vitest';
import {
  ASSET_COOLDOWN_MS,
  CARD_VISIBLE_MS,
  MAX_HISTORY,
  MAX_QUEUE,
  createCardController,
  randomCardId,
  type Card,
  type CardAsset,
  type CardTimers,
} from './controller.ts';

class ManualTimers implements CardTimers {
  private pending = new Map<number, { at: number; handler: () => void }>();
  private nextHandle = 1;
  clock = 0;

  setTimeout(handler: () => void, ms: number) {
    const handle = this.nextHandle++;
    this.pending.set(handle, { at: this.clock + ms, handler });
    return handle;
  }

  clearTimeout(handle: unknown) {
    this.pending.delete(handle as number);
  }

  advance(ms: number) {
    this.clock += ms;
    for (const [handle, timer] of [...this.pending]) {
      if (timer.at <= this.clock) {
        this.pending.delete(handle);
        timer.handler();
      }
    }
  }
}

const asset = (symbol: string): CardAsset => ({
  symbol,
  pair: `${symbol}USDT`,
  name: symbol,
  kind: 'crypto',
});

describe('createCardController', () => {
  let timers: ManualTimers;
  let shown: (string | null)[];
  let ids: number;

  const make = () =>
    createCardController({
      onChange: (card: Card | null) => shown.push(card?.symbol ?? null),
      now: () => timers.clock,
      timers,
      newId: () => `card-${++ids}`,
    });

  beforeEach(() => {
    timers = new ManualTimers();
    shown = [];
    ids = 0;
  });

  it('shows the first offered asset immediately', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    expect(cards.current()).toMatchObject({ symbol: 'BTC', id: 'card-1', shownAt: 0 });
  });

  it('hides the card after the visible time', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    timers.advance(CARD_VISIBLE_MS);
    expect(shown).toEqual(['BTC', null]);
  });

  it('queues later assets and shows them in order', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    cards.offer(asset('ETH'));
    cards.offer(asset('SOL'));
    timers.advance(CARD_VISIBLE_MS);
    timers.advance(CARD_VISIBLE_MS);
    timers.advance(CARD_VISIBLE_MS);
    expect(shown).toEqual(['BTC', 'ETH', 'SOL', null]);
  });

  it('drops offers beyond the queue limit', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    const accepted = ['A', 'B', 'C', 'D'].map((s) => cards.offer(asset(s)));
    expect(accepted).toEqual([...Array(MAX_QUEUE).fill(true), false]);
  });

  it('ignores an asset already shown or queued', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    cards.offer(asset('ETH'));
    expect([cards.offer(asset('BTC')), cards.offer(asset('ETH'))]).toEqual([false, false]);
  });

  it('refuses an asset during its cooldown and accepts it after', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    timers.advance(CARD_VISIBLE_MS);
    expect(cards.offer(asset('BTC'))).toBe(false);
    timers.advance(ASSET_COOLDOWN_MS - CARD_VISIBLE_MS);
    expect(cards.offer(asset('BTC'))).toBe(true);
  });

  it('dismiss moves to the next card', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    cards.offer(asset('ETH'));
    cards.dismiss();
    expect(cards.current()?.symbol).toBe('ETH');
  });

  it('hold keeps the card visible until release restarts the timer', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    cards.hold();
    timers.advance(CARD_VISIBLE_MS * 3);
    expect(cards.current()?.symbol).toBe('BTC');
    cards.release();
    timers.advance(CARD_VISIBLE_MS);
    expect(cards.current()).toBeNull();
  });

  it('dismiss ends a hold so the next card hides on time', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    cards.offer(asset('ETH'));
    cards.hold();
    cards.dismiss();
    timers.advance(CARD_VISIBLE_MS);
    expect(shown).toEqual(['BTC', 'ETH', null]);
  });

  it('hold without a current card does not freeze the next one', () => {
    const cards = make();
    cards.hold();
    cards.offer(asset('BTC'));
    timers.advance(CARD_VISIBLE_MS);
    expect(cards.current()).toBeNull();
  });

  it('a stray release does not extend the visible time', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    timers.advance(CARD_VISIBLE_MS / 2);
    cards.release();
    timers.advance(CARD_VISIBLE_MS / 2);
    expect(cards.current()).toBeNull();
  });

  it('gives the next card a full visible time after a dismiss', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    cards.offer(asset('ETH'));
    timers.advance(CARD_VISIBLE_MS - 1);
    cards.dismiss();
    timers.advance(CARD_VISIBLE_MS - 1);
    expect(cards.current()?.symbol).toBe('ETH');
  });

  it('dispose stops the hide timer and drops the queue', () => {
    const cards = make();
    cards.offer(asset('BTC'));
    cards.offer(asset('ETH'));
    cards.dispose();
    timers.advance(CARD_VISIBLE_MS * 2);
    expect(shown).toEqual(['BTC']);
  });

  it('keeps a bounded most-recent-first history', () => {
    const cards = make();
    for (let i = 0; i < MAX_HISTORY + 5; i++) {
      cards.offer(asset(`A${i}`));
      cards.dismiss();
    }
    expect(cards.history()).toHaveLength(MAX_HISTORY);
    expect(cards.history()[0]?.symbol).toBe(`A${MAX_HISTORY + 4}`);
  });
});

describe('randomCardId', () => {
  it('leaves room for an attempt suffix within a 36 character order id', () => {
    expect(randomCardId()).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
  });

  it('is random', () => {
    expect(randomCardId()).not.toBe(randomCardId());
  });
});
