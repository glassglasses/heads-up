import { describe, expect, it } from 'vitest';
import type { CardAsset } from './controller.ts';
import {
  BESIDE_CHART_CHARS,
  BODY_CHARS,
  BODY_LINES,
  LINE_CHARS,
  formatCard,
  formatChange,
  formatIdle,
  formatListeningNotice,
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
  it('lays out a ready card with the price beside the chart and the why line below', () => {
    const screen = formatCard({
      asset: sol,
      quote: { status: 'ready', quote: { price: 187.4, changePercent: 6.2 } },
      why: 'ETF inflow report lifts large caps',
      hint: 'tap: buy $50 (testnet)',
      listening: true,
    });
    expect(screen).toEqual({
      status: 'mic on',
      body: [
        'SOL  Solana',
        '187.40 USD',
        '+6.20%  24h',
        '',
        'ETF inflow report lifts large caps',
      ].join('\n'),
      hint: 'tap: buy $50 (testnet)',
    });
  });

  it('shows loading and error states', () => {
    const loading = formatCard({ asset: sol, quote: { status: 'loading' }, listening: true });
    const failed = formatCard({ asset: sol, quote: { status: 'error' }, listening: true });
    expect([loading.body.split('\n')[1], failed.body.split('\n')[1]]).toEqual([
      'loading price...',
      'price unavailable',
    ]);
  });

  it('shows the history position and the paused marker in the status bar', () => {
    const screen = formatCard({
      asset: sol,
      quote: { status: 'loading' },
      position: { index: 2, total: 5 },
      listening: false,
    });
    expect(screen.status).toBe('2/5   mic off');
  });

  it('never exceeds the widths of the frame, the chart column and the bars', () => {
    const screen = formatCard({
      asset: { ...sol, symbol: 'LONGSYMBOLX', name: 'A very long asset name that goes on forever' },
      quote: { status: 'ready', quote: { price: 1e21, changePercent: -1e9 } },
      why: `${'w'.repeat(200)}\nsecond line`,
      hint: 'h'.repeat(100),
      position: { index: 100, total: 100 },
      listening: false,
    });
    const lines = screen.body.split('\n');
    const widest = (rows: string[]) => Math.max(...rows.map((l) => l.length));
    expect([
      widest(lines.slice(0, 3)) <= BESIDE_CHART_CHARS,
      widest(lines) <= BODY_CHARS,
      widest([screen.status, screen.hint]) <= LINE_CHARS,
    ]).toEqual([true, true, true]);
  });

  it('shows a ready card with a broken quote as unavailable', () => {
    const screen = formatCard({
      asset: sol,
      quote: { status: 'ready', quote: { price: NaN, changePercent: NaN } },
      listening: true,
    });
    expect(screen.body).toContain('price unavailable');
  });

  it('shows the held quantity and PnL as the last line of the frame', () => {
    const screen = formatCard({
      asset: sol,
      quote: { status: 'ready', quote: { price: 150, changePercent: -1 } },
      holding: { qty: 0.25, avgPrice: 200 },
      listening: true,
    });
    expect(screen.body.split('\n').at(-1)).toBe('PnL -12.50 USD   held 0.25 SOL');
  });

  it('keeps the PnL when a long quantity has to be cut', () => {
    const screen = formatCard({
      asset: { ...sol, symbol: 'SHIB' },
      quote: { status: 'ready', quote: { price: 0.00001, changePercent: 1 } },
      holding: { qty: 1234567890.123456, avgPrice: 0.000011 },
      listening: true,
    });
    expect(screen.body.split('\n').at(-1)).toMatch(/^PnL -1234\.57 USD {3}held 12345.*\.\.\.$/);
  });

  it('hides a position too small to show', () => {
    const screen = formatCard({
      asset: sol,
      quote: { status: 'ready', quote: { price: 150, changePercent: 1 } },
      holding: { qty: 1e-8, avgPrice: 100 },
      listening: true,
    });
    expect(screen.body).not.toContain('PnL');
  });

  it('waits for the price before showing a PnL', () => {
    const screen = formatCard({
      asset: sol,
      quote: { status: 'loading' },
      holding: { qty: 0.25, avgPrice: 200 },
      listening: true,
    });
    expect(screen.body).not.toContain('held');
  });

  it('leaves the hint bar empty without an action', () => {
    const screen = formatCard({ asset: sol, quote: { status: 'loading' }, listening: true });
    expect(screen.hint).toBe('');
  });
});

describe('formatCard with Polymarket odds', () => {
  const odds = { question: 'Will Solana dip to $40 by December 31, 2026?', yes: 0.107 };
  const ready = { status: 'ready' as const, quote: { price: 150, changePercent: -3 } };

  it('adds the market with its yes probability below the why line', () => {
    const lines = formatCard({
      asset: sol,
      quote: ready,
      why: 'Exchange outflows',
      odds,
      listening: true,
    }).body.split('\n');
    expect(lines.slice(3)).toEqual([
      '',
      'Exchange outflows',
      'Polymarket 11%: Will Solana dip to $40',
      'by December 31, 2026?',
    ]);
  });

  it('never goes past the frame with a two-line why, odds and a holding', () => {
    const lines = formatCard({
      asset: sol,
      quote: ready,
      why: 'w '.repeat(60),
      odds,
      holding: { qty: 1, avgPrice: 100 },
      listening: true,
    }).body.split('\n');
    expect([
      lines.length,
      lines.at(-1)?.startsWith('PnL'),
      lines.some((l) => l.startsWith('Polymarket')),
    ]).toEqual([BODY_LINES, true, true]);
  });
});

describe('formatCard odds without a why line', () => {
  it('gives the odds two lines and keeps the spacer and the holding', () => {
    const lines = formatCard({
      asset: sol,
      quote: { status: 'ready', quote: { price: 150, changePercent: -3 } },
      odds: { question: 'Will Solana dip to $40 by December 31, 2026?', yes: 0.107 },
      holding: { qty: 1, avgPrice: 100 },
      listening: true,
    }).body.split('\n');
    expect(lines.slice(3)).toEqual([
      '',
      'Polymarket 11%: Will Solana dip to $40',
      'by December 31, 2026?',
      'PnL +50.00 USD   held 1 SOL',
    ]);
  });
});

describe('formatIdle', () => {
  it('tells the user how to start listening when paused', () => {
    expect(formatIdle(false).hint).toBe('Long press to listen');
  });

  it('says it is listening while the mic is on', () => {
    expect(formatIdle(true).body).toContain('Listening for assets...');
  });
});

describe('formatListeningNotice', () => {
  it('sends the wearer to the phone and shows the microphone as off', () => {
    const screen = formatListeningNotice();
    expect([screen.status, screen.body]).toEqual([
      'mic off',
      expect.stringContaining('on your phone'),
    ]);
  });

  it('fits the frame', () => {
    const lines = formatListeningNotice().body.split('\n');
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(BODY_CHARS);
  });
});
