import { describe, expect, it } from 'vitest';
import { BESIDE_CHART_CHARS, BODY_CHARS, BODY_LINES, LINE_CHARS } from '../cards/format.ts';
import type { Candle } from '../chart/candles.ts';
import { screenText } from '../screen.ts';
import { formatMarketOdds, formatOddsMiss, type MarketOdds, type OddsChart } from './format.ts';

const rising: Candle[] = [
  [0.8, 0.8, 0.79, 0.79],
  [0.79, 0.82, 0.79, 0.81],
];
const week = (label: string): OddsChart => ({ label, candles: rising, hours: 168 });
const match: MarketOdds = {
  kind: 'game',
  title: 'Paris Saint-Germain FC vs. FC Lorient',
  startsAt: '2026-11-28T19:45:00.000Z',
  outcomes: [
    { label: 'Paris Saint-Germain FC', p: 0.81 },
    { label: 'Draw', p: 0.13 },
    { label: 'FC Lorient', p: 0.06 },
  ],
};
const utc = { listening: true, timeZone: 'UTC' };
const bodyOf = (odds: MarketOdds) => formatMarketOdds(odds, utc).body.split('\n');

describe('formatMarketOdds', () => {
  it('shows a match beside its chart, then one line per outcome and what the chart follows', () => {
    const charted = { ...match, chart: week('Paris Saint-Germain FC') };
    expect(screenText(formatMarketOdds(charted, utc))).toBe(
      [
        'Polymarket   mic on',
        'Paris Saint-Germain',
        'FC vs. FC Lorient',
        'Sat 28 Nov, 19:45',
        'Paris Saint-Germain FC  81%',
        'Draw  13%',
        'FC Lorient  6%',
        '7d: Paris Saint-Germain FC +1 pts',
        'tap: close',
      ].join('\n'),
    );
  });

  it('keeps the outcomes below the chart area when the title is short', () => {
    const lakers: MarketOdds = {
      kind: 'game',
      title: 'Lakers vs. Spurs',
      startsAt: '2026-11-28T02:30:00.000Z',
      outcomes: [
        { label: 'Lakers', p: 0.345 },
        { label: 'Spurs', p: 0.655 },
      ],
    };
    expect(bodyOf(lakers)).toEqual([
      'Lakers vs. Spurs',
      'Sat 28 Nov, 02:30',
      '',
      'Lakers  34.5%',
      'Spurs  65.5%',
    ]);
  });

  it('gives the kick-off in the wearer time zone', () => {
    const paris = formatMarketOdds(match, { listening: true, timeZone: 'Europe/Paris' });
    expect(paris.body).toContain('Sat 28 Nov, 20:45');
  });

  it('shows a yes/no market with its move beside the chart and the question below', () => {
    const market: MarketOdds = {
      kind: 'market',
      question: 'Will the Fed increase interest rates by 25 bps after the December 2026 meeting?',
      yes: 0.945,
      chart: { label: 'Yes', candles: rising, hours: 30 },
    };
    expect(screenText(formatMarketOdds(market, { listening: false }))).toBe(
      [
        'Polymarket   mic off',
        'Yes 94.5%',
        '+1 pts  30h',
        '',
        'Will the Fed increase interest rates by',
        '25 bps after the December 2026 meeting?',
        'tap: close',
      ].join('\n'),
    );
  });

  it('shows a market without its move when there is no chart', () => {
    expect(bodyOf({ kind: 'market', question: 'Fed hike?', yes: 0.5 })).toEqual([
      'Yes 50%',
      '',
      '',
      'Fed hike?',
    ]);
  });

  it('never rounds a live outcome to 0% or 100%', () => {
    const lopsided: MarketOdds = {
      ...match,
      outcomes: [
        { label: 'Favourite', p: 0.9997 },
        { label: 'Underdog', p: 0.0003 },
      ],
    };
    expect(bodyOf(lopsided).slice(-2)).toEqual(['Favourite  >99.9%', 'Underdog  <0.1%']);
  });

  it('says when the side it follows lost ground', () => {
    const falling: Candle[] = [
      [0.4, 0.4, 0.35, 0.35],
      [0.35, 0.35, 0.275, 0.275],
    ];
    const charted = { ...match, chart: { label: 'FC Lorient', candles: falling, hours: 47 } };
    expect(bodyOf(charted).at(-1)).toBe('47h: FC Lorient -12.5 pts');
  });

  it('fits the frame with the longest names, three outcomes and a chart', () => {
    const long: MarketOdds = {
      kind: 'game',
      title: `${'Real Sociedad de Futbol B'.repeat(2)} vs. ${'Club Atletico de Madrid'.repeat(3)}`,
      startsAt: '2026-12-02T18:00:00.000Z',
      outcomes: ['x'.repeat(60), 'Draw', 'y'.repeat(60)].map((label) => ({ label, p: 1 / 3 })),
      chart: week('x'.repeat(60)),
    };
    const screen = formatMarketOdds(long, utc);
    const lines = screen.body.split('\n');
    expect([
      lines.length <= BODY_LINES,
      Math.max(...lines.slice(0, 3).map((l) => l.length)) <= BESIDE_CHART_CHARS,
      Math.max(...lines.map((l) => l.length)) <= BODY_CHARS,
      screen.status.length <= LINE_CHARS,
      lines.at(-1)?.endsWith(' +1 pts'),
    ]).toEqual([true, true, true, true, true]);
  });

  it('drops a kick-off it cannot read', () => {
    expect(bodyOf({ ...match, startsAt: 'soon' }).slice(0, 3)).toEqual([
      'Paris Saint-Germain',
      'FC vs. FC Lorient',
      '',
    ]);
  });
});

describe('formatOddsMiss', () => {
  it('says that nothing is open for the subject, beside the empty chart area', () => {
    expect(screenText(formatOddsMiss('government shutting down again', true))).toBe(
      [
        'Polymarket   mic on',
        'No open market for',
        '"government shutting',
        'down again"',
        'tap: close',
      ].join('\n'),
    );
  });
});
