import { describe, expect, it } from 'vitest';
import type { Card } from '../cards/controller.ts';
import { BODY_CHARS, LINE_CHARS } from '../cards/format.ts';
import { screenText } from '../screen.ts';
import { formatOrder as formatScreen } from './format.ts';

const formatOrder = (...args: Parameters<typeof formatScreen>) => screenText(formatScreen(...args));

const card: Card = {
  id: 'c',
  symbol: 'SOL',
  pair: 'SOLUSDT',
  name: 'Solana',
  kind: 'crypto',
  shownAt: 0,
};

describe('formatOrder confirm hints', () => {
  it('fits the bar and offers the swipe only when the amount can change', () => {
    const hints = [true, false].map(
      (adjustable) =>
        formatScreen({ kind: 'confirm', card, quoteUsd: 50, venue: 'binance', adjustable }).hint,
    );
    expect([hints, hints.every((h) => h.length <= LINE_CHARS)]).toEqual([
      ['tap: confirm   swipe: amount   hold: cancel', 'tap: confirm   swipe: cancel'],
      true,
    ]);
  });
});

describe('formatOrder', () => {
  it('always says testnet on the confirm screen', () => {
    const screen = formatScreen({
      kind: 'confirm',
      card,
      quoteUsd: 50,
      venue: 'binance',
      adjustable: true,
    });
    expect([screen.body.split('\n').slice(0, 2), screen.hint]).toEqual([
      ['Buy $50 SOL', 'on Binance testnet?'],
      'tap: confirm   swipe: amount   hold: cancel',
    ]);
  });

  it('shows a fill with quantity, price and amount', () => {
    const text = formatOrder({
      kind: 'filled',
      card,
      fill: {
        pair: 'SOLUSDT',
        qty: 0.2671234567,
        avgPrice: 187.31,
        quoteSpent: 50,
        partial: false,
      },
      earlier: false,
      venue: 'binance',
    });
    expect(text).toContain('Filled 0.267123 SOL');
    expect(text).toContain('at 187.31 (testnet)');
    expect(text).toContain('spent 50.00 USDT');
  });

  it('says when a fill is partial', () => {
    const text = formatOrder({
      kind: 'filled',
      card,
      fill: { pair: 'SOLUSDT', qty: 0.1, avgPrice: 200, quoteSpent: 20, partial: true },
      earlier: false,
      venue: 'binance',
    });
    expect(text).toContain('Partially filled 0.1 SOL');
  });

  it('tells the user a card was already bought', () => {
    const text = formatOrder({
      kind: 'filled',
      card,
      fill: { pair: 'SOLUSDT', qty: 0.1, avgPrice: 200, quoteSpent: 20, partial: false },
      earlier: true,
      venue: 'binance',
    });
    expect(text).toContain('Already bought on this card');
  });

  it('says no new order is sent while checking', () => {
    expect(formatOrder({ kind: 'checking', card })).toContain('no new order is sent');
  });

  it('keeps every line within the width', () => {
    const screen = formatScreen({ kind: 'failed', card, reason: 'x'.repeat(200) });
    const widest = (text: string) => Math.max(...text.split('\n').map((l) => l.length));
    expect([widest(screen.body) <= BODY_CHARS, widest(screen.hint) <= LINE_CHARS]).toEqual([
      true,
      true,
    ]);
  });

  it('keeps every order screen within the frame and moves the retry hint to the bar', () => {
    const fill = {
      pair: 'SOLUSDT',
      qty: 123456.123456,
      avgPrice: 0.0000123,
      quoteSpent: 100,
      partial: true,
    };
    const screens = [
      formatScreen({ kind: 'filled', card, fill, earlier: true, venue: 'hyperliquid' }),
      formatScreen({
        kind: 'confirm',
        card,
        quoteUsd: 100,
        venue: 'hyperliquid',
        adjustable: true,
      }),
      formatScreen({ kind: 'unknown', card }),
      formatScreen({ kind: 'submitting', card }),
    ];
    const widest = Math.max(...screens.flatMap((s) => s.body.split('\n').map((l) => l.length)));
    const failed = formatScreen({ kind: 'failed', card, reason: 'insufficient balance' });
    expect([widest <= BODY_CHARS, failed.hint]).toEqual([true, 'tap to close, tap again to retry']);
  });

  it('names Hyperliquid as a testnet perp long on the confirm screen', () => {
    const screen = formatScreen({
      kind: 'confirm',
      card,
      quoteUsd: 50,
      venue: 'hyperliquid',
      adjustable: false,
    });
    expect(screen.body.split('\n').slice(0, 2)).toEqual([
      'Long $50 SOL perp',
      'on Hyperliquid testnet?',
    ]);
  });

  it('shows a Hyperliquid fill as USDC notional', () => {
    const fill = { pair: 'SOLUSDT', qty: 0.26, avgPrice: 190, quoteSpent: 49.4, partial: false };
    const text = formatOrder({ kind: 'filled', card, fill, earlier: false, venue: 'hyperliquid' });
    expect(text).toContain('notional 49.40 USDC');
  });
});
