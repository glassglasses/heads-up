import { describe, expect, it } from 'vitest';
import type { CardAsset } from './controller.ts';
import {
  LINE_CHARS,
  formatCard,
  formatChange,
  formatIdle,
  formatPrice,
  truncate,
} from './format.ts';

const sol: CardAsset = { symbol: 'SOL', pair: 'SOLUSDT', name: 'Solana', kind: 'crypto' };

describe('formatPrice', () => {
  it.each([
    [62135.4, '62,135'],
    [187.4, '187.40'],
    [1, '1.00'],
    [0.123456, '0.1235'],
    [0.00001234, '0.00001234'],
  ])('%s gives %s', (price, expected) => {
    expect(formatPrice(price)).toBe(expected);
  });
});

describe('formatChange', () => {
  it.each([
    [6.2, '+6.20%'],
    [-4.1, '-4.10%'],
    [0, '0.00%'],
  ])('%s gives %s', (change, expected) => {
    expect(formatChange(change)).toBe(expected);
  });
});

describe('truncate', () => {
  it('keeps short text', () => {
    expect(truncate('short')).toBe('short');
  });

  it('cuts long text to the line width with an ellipsis', () => {
    const cut = truncate('x'.repeat(LINE_CHARS + 10));
    expect(cut).toHaveLength(LINE_CHARS);
    expect(cut.endsWith('...')).toBe(true);
  });
});

describe('formatCard', () => {
  it('lays out a ready card', () => {
    const text = formatCard({
      asset: sol,
      quote: { status: 'ready', quote: { price: 187.4, changePercent: 6.2 } },
      why: 'ETF inflow report lifts large caps',
      listening: true,
    });
    expect(text).toBe(
      [
        '[mic]',
        '',
        '',
        'SOL   Solana',
        '187.40 USD   +6.20%',
        'ETF inflow report lifts large caps',
      ].join('\n'),
    );
  });

  it('shows loading and error states', () => {
    const loading = formatCard({ asset: sol, quote: { status: 'loading' }, listening: true });
    const failed = formatCard({ asset: sol, quote: { status: 'error' }, listening: true });
    expect([loading.split('\n')[4], failed.split('\n')[4]]).toEqual([
      'loading price...',
      'price unavailable',
    ]);
  });

  it('shows the history position and the paused marker', () => {
    const text = formatCard({
      asset: sol,
      quote: { status: 'loading' },
      position: { index: 2, total: 5 },
      listening: false,
    });
    expect(text.split('\n')[0]).toBe('2/5  [mic off]');
  });

  it('never exceeds the line width', () => {
    const text = formatCard({
      asset: { ...sol, name: 'A very long asset name that goes on and on forever' },
      quote: { status: 'loading' },
      why: 'w'.repeat(200),
      listening: true,
    });
    expect(Math.max(...text.split('\n').map((l) => l.length))).toBeLessThanOrEqual(LINE_CHARS);
  });
});

describe('formatIdle', () => {
  it('tells the user how to start listening when paused', () => {
    expect(formatIdle(false)).toContain('Long press to listen');
  });
});
