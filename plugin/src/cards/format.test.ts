import { describe, expect, it } from 'vitest';
import type { CardAsset } from './controller.ts';
import {
  LINE_CHARS,
  formatCard,
  formatChange,
  formatIdle,
  formatPrice,
  truncate,
  wrap,
} from './format.ts';

const sol: CardAsset = { symbol: 'SOL', pair: 'SOLUSDT', name: 'Solana', kind: 'crypto' };

describe('formatPrice', () => {
  it.each([
    [62135.4, '62,135'],
    [187.4, '187.40'],
    [1, '1.00'],
    [0.123456, '0.1235'],
    [0.00001234, '0.00001234'],
    [0.5, '0.5000'],
    [0.99995, '1.0000'],
    [1e-7, '0.00000010'],
    [1234.5, '1,234.50'],
    [9999.999, '10,000.00'],
  ])('%s gives %s', (price, expected) => {
    expect(formatPrice(price)).toBe(expected);
  });

  it.each([NaN, Infinity, -5, 0])('treats %s as unavailable', (price) => {
    expect(formatPrice(price)).toBeNull();
  });
});

describe('formatChange', () => {
  it.each([
    [6.2, '+6.20%'],
    [-4.1, '-4.10%'],
    [0, '0.00%'],
    [-0.001, '0.00%'],
    [0.004, '0.00%'],
  ])('%s gives %s', (change, expected) => {
    expect(formatChange(change)).toBe(expected);
  });
});

describe('truncate', () => {
  it('keeps short text', () => {
    expect(truncate('short')).toBe('short');
  });

  it('flattens newlines', () => {
    expect(truncate('a\nb')).toBe('a b');
  });

  it('cuts long text to the line width with an ellipsis', () => {
    const cut = truncate('x'.repeat(LINE_CHARS + 10));
    expect(cut).toHaveLength(LINE_CHARS);
    expect(cut.endsWith('...')).toBe(true);
  });
});

describe('wrap', () => {
  it('keeps text that fits on one line', () => {
    expect(wrap('ETF inflows lift large caps', 2)).toEqual(['ETF inflows lift large caps']);
  });

  it('wraps on word boundaries', () => {
    expect(wrap('one two three', 2, 9)).toEqual(['one two', 'three']);
  });

  it('truncates what does not fit in the allowed lines', () => {
    const lines = wrap('aaa bbb ccc ddd eee', 2, 7);
    expect(lines).toEqual(['aaa bbb', 'ccc...']);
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

  it('never exceeds the line width, even with extreme values', () => {
    const text = formatCard({
      asset: { ...sol, symbol: 'LONGSYMBOLX', name: 'A very long asset name that goes on forever' },
      quote: { status: 'ready', quote: { price: 1e21, changePercent: -1e9 } },
      why: `${'w'.repeat(200)}\nsecond line`,
      hint: 'h'.repeat(100),
      position: { index: 100, total: 100 },
      listening: false,
    });
    expect(Math.max(...text.split('\n').map((l) => l.length))).toBeLessThanOrEqual(LINE_CHARS);
  });

  it('shows a ready card with a broken quote as unavailable', () => {
    const text = formatCard({
      asset: sol,
      quote: { status: 'ready', quote: { price: NaN, changePercent: NaN } },
      listening: true,
    });
    expect(text).toContain('price unavailable');
  });

  it('shows the held quantity and PnL in place of the spacer', () => {
    const text = formatCard({
      asset: sol,
      quote: { status: 'ready', quote: { price: 150, changePercent: -1 } },
      holding: { qty: 0.25, avgPrice: 200 },
      hint: 'tap: buy $50 (testnet)',
      listening: true,
    });
    expect(text.split('\n').slice(4)).toEqual([
      '150.00 USD   -1.00%',
      'PnL -12.50 USD   held 0.25 SOL',
      'tap: buy $50 (testnet)',
    ]);
  });

  it('keeps the PnL when a long quantity has to be cut', () => {
    const text = formatCard({
      asset: { ...sol, symbol: 'SHIB' },
      quote: { status: 'ready', quote: { price: 0.00001, changePercent: 1 } },
      holding: { qty: 1234567890.123456, avgPrice: 0.000011 },
      listening: true,
    });
    expect(text.split('\n')[5]).toMatch(/^PnL -1234\.57 USD {3}held 1234567890\.1.*\.\.\.$/);
  });

  it('hides a position too small to show', () => {
    const text = formatCard({
      asset: sol,
      quote: { status: 'ready', quote: { price: 150, changePercent: 1 } },
      holding: { qty: 1e-8, avgPrice: 100 },
      listening: true,
    });
    expect(text).not.toContain('PnL');
  });

  it('waits for the price before showing a PnL', () => {
    const text = formatCard({
      asset: sol,
      quote: { status: 'loading' },
      holding: { qty: 0.25, avgPrice: 200 },
      listening: true,
    });
    expect(text).not.toContain('held');
  });

  it('adds the action hint after a blank line', () => {
    const text = formatCard({
      asset: sol,
      quote: { status: 'loading' },
      hint: 'tap: buy $50 (testnet)',
      listening: true,
    });
    expect(text.split('\n').slice(-2)).toEqual(['', 'tap: buy $50 (testnet)']);
  });
});

describe('formatIdle', () => {
  it('tells the user how to start listening when paused', () => {
    expect(formatIdle(false)).toContain('Long press to listen');
  });
});
