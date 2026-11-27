import {
  BESIDE_CHART_CHARS,
  BESIDE_CHART_LINES,
  BODY_CHARS,
  statusLine,
  truncate,
  wrap,
} from '../cards/format.ts';
import type { Candle } from '../chart/candles.ts';
import type { Screen } from '../screen.ts';

export interface GameOutcome {
  label: string;
  /** Probability, 0..1. */
  p: number;
}

export interface OddsChart {
  /** The outcome the candles follow. */
  label: string;
  candles: Candle[];
  /** Time the candles cover, in hours. */
  hours: number;
}

/** A Polymarket answer to a spoken "odds on <subject>": the next match, or a yes/no market. */
export type MarketOdds =
  | { kind: 'game'; title: string; startsAt: string; outcomes: GameOutcome[]; chart?: OddsChart }
  | { kind: 'market'; question: string; yes: number; chart?: OddsChart };

export interface OddsScreenOptions {
  listening: boolean;
  /** IANA zone for the kick-off; the device zone when omitted. */
  timeZone?: string;
}

const STATUS_PREFIX = 'Polymarket   ';
const HINT = 'tap: close';
const TITLE_MAX_LINES = 2;
const QUESTION_MAX_LINES = 4;
const PERCENT = 100;
const TENTHS = 10;
const HOURS_PER_DAY = 24;
const DAYS_FROM_HOURS = 48;
const KICKOFF_FORMAT: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
};

const oneDecimal = (value: number) => Math.round(value * TENTHS) / TENTHS;

function share(p: number): string {
  const shown = oneDecimal(p * PERCENT);
  if (shown === 0 && p > 0) return '<0.1%';
  if (shown === PERCENT && p < 1) return '>99.9%';
  return `${String(shown)}%`;
}

function outcomeLine({ label, p }: GameOutcome): string {
  const shown = share(p);
  return `${truncate(label, BODY_CHARS - shown.length - 2)}  ${shown}`;
}

// Assembled from parts: the separators of a formatted date differ between JavaScript engines.
function kickoffLine(startsAt: string, timeZone: string | undefined): string[] {
  const at = new Date(startsAt);
  if (Number.isNaN(at.getTime())) return [];
  const parts = new Intl.DateTimeFormat('en-GB', {
    ...KICKOFF_FORMAT,
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  const day = `${part('weekday')} ${part('day')} ${part('month')}`;
  return [`${day}, ${part('hour')}:${part('minute')}`];
}

function span(hours: number): string {
  if (hours >= DAYS_FROM_HOURS) return `${String(Math.round(hours / HOURS_PER_DAY))}d`;
  return `${String(Math.max(1, Math.round(hours)))}h`;
}

function move(chart: OddsChart): string {
  const first = chart.candles[0]?.[0] ?? 0;
  const last = chart.candles.at(-1)?.[3] ?? first;
  const points = oneDecimal((last - first) * PERCENT);
  return `${points > 0 ? '+' : ''}${String(points)} pts`;
}

function chartCaption(chart: OddsChart): string {
  const head = `${span(chart.hours)}: `;
  const tail = ` ${move(chart)}`;
  return `${head}${truncate(chart.label, BODY_CHARS - head.length - tail.length)}${tail}`;
}

// The chart covers the right half of the first lines, whether it holds an image or not.
function besideChart(lines: string[]): string[] {
  const blanks = Array<string>(Math.max(0, BESIDE_CHART_LINES - lines.length)).fill('');
  return [...lines, ...blanks].map((line) => truncate(line, BESIDE_CHART_CHARS));
}

function gameLines(odds: Extract<MarketOdds, { kind: 'game' }>, timeZone?: string): string[] {
  return [
    ...besideChart([
      ...wrap(odds.title, TITLE_MAX_LINES, BESIDE_CHART_CHARS),
      ...kickoffLine(odds.startsAt, timeZone),
    ]),
    ...odds.outcomes.map(outcomeLine),
    ...(odds.chart ? [chartCaption(odds.chart)] : []),
  ];
}

function marketLines(odds: Extract<MarketOdds, { kind: 'market' }>): string[] {
  return [
    ...besideChart([
      `Yes ${share(odds.yes)}`,
      ...(odds.chart ? [`${move(odds.chart)}  ${span(odds.chart.hours)}`] : []),
    ]),
    ...wrap(odds.question, QUESTION_MAX_LINES, BODY_CHARS),
  ];
}

export function formatMarketOdds(odds: MarketOdds, options: OddsScreenOptions): Screen {
  const lines = odds.kind === 'game' ? gameLines(odds, options.timeZone) : marketLines(odds);
  return {
    status: statusLine(options.listening, STATUS_PREFIX),
    body: lines.join('\n'),
    hint: HINT,
  };
}

export function formatOddsMiss(subject: string, listening: boolean): Screen {
  const lines = wrap(`No open market for "${subject}"`, BESIDE_CHART_LINES, BESIDE_CHART_CHARS);
  return { status: statusLine(listening, STATUS_PREFIX), body: lines.join('\n'), hint: HINT };
}
