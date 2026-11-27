import type { Candle } from '../chart/candles.ts';
import type { Screen } from '../screen.ts';
import type { CardAsset } from './controller.ts';

export interface QuoteView {
  price: number;
  changePercent: number;
  /** Hourly closes over the last 24 h, oldest first. */
  spark?: number[];
  /** Hourly candles over the last 24 h, oldest first. */
  candles?: Candle[];
}

export interface Holding {
  qty: number;
  avgPrice: number;
}

export type QuoteState =
  { status: 'loading' } | { status: 'ready'; quote: QuoteView } | { status: 'error' };

export interface Odds {
  question: string;
  /** Probability of "Yes", 0..1. */
  yes: number;
}

export interface CardView {
  asset: CardAsset;
  quote: QuoteState;
  why?: string;
  odds?: Odds;
  holding?: Holding;
  hint?: string;
  /** 1-based position in the history, when browsing it. */
  position?: { index: number; total: number };
  listening: boolean;
}

export const LINE_CHARS = 44;
// The frame's border and padding take a few characters off each body line.
export const BODY_CHARS = 40;
// The chart image covers the right half of the frame's first lines.
export const BESIDE_CHART_CHARS = 20;
export const WHY_MAX_LINES = 2;
export const ODDS_MAX_LINES = 2;
// Lines the frame holds below the status bar; three of them sit beside the chart.
export const BODY_LINES = 7;
export const BESIDE_CHART_LINES = 3;
const LISTENING_MARK = 'mic on';
const PAUSED_MARK = 'mic off';
const PRICE_DECIMALS_ABOVE_ONE = 2;
const PRICE_SIGNIFICANT_BELOW_ONE = 4;
const PRICE_MAX_DECIMALS = 8;
const LARGE_PRICE = 10_000;
const CHANGE_DECIMALS = 2;
const QTY_DECIMALS = 6;
const USD_DECIMALS = 2;
const ELLIPSIS = '...';

export function formatPrice(price: number): string | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  if (price >= 1) {
    const decimals = price >= LARGE_PRICE ? 0 : PRICE_DECIMALS_ABOVE_ONE;
    return price.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  const leadingZeros = Math.ceil(-Math.log10(price));
  const decimals = Math.min(leadingZeros + PRICE_SIGNIFICANT_BELOW_ONE - 1, PRICE_MAX_DECIMALS);
  return price.toFixed(Math.max(decimals, PRICE_DECIMALS_ABOVE_ONE));
}

export function formatChange(changePercent: number): string | null {
  if (!Number.isFinite(changePercent)) return null;
  const rounded = Number(changePercent.toFixed(CHANGE_DECIMALS));
  if (rounded === 0) return `${(0).toFixed(CHANGE_DECIMALS)}%`;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(CHANGE_DECIMALS)}%`;
}

export function formatQty(qty: number): string {
  return Number(qty.toFixed(QTY_DECIMALS)).toString();
}

function holdingLine(view: CardView): string | null {
  if (!view.holding || view.quote.status !== 'ready') return null;
  const { qty, avgPrice } = view.holding;
  const shownQty = formatQty(qty);
  if (shownQty === '0') return null;
  const pnl = Number((qty * (view.quote.quote.price - avgPrice)).toFixed(USD_DECIMALS));
  const sign = pnl > 0 ? '+' : pnl < 0 ? '-' : '';
  const amount = Math.abs(pnl).toFixed(USD_DECIMALS);
  // PnL first: truncation then shortens the quantity, never the PnL.
  return truncate(
    'PnL ' + sign + amount + ' USD   held ' + shownQty + ' ' + view.asset.symbol,
    BODY_CHARS,
  );
}

function singleLine(text: string): string {
  return text.replace(/[\r\n\t]+/g, ' ').trim();
}

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

export function truncate(text: string, max: number = LINE_CHARS): string {
  const line = singleLine(text);
  return line.length <= max ? line : `${line.slice(0, max - ELLIPSIS.length).trimEnd()}${ELLIPSIS}`;
}

export function wrap(text: string, maxLines: number, width: number = LINE_CHARS): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of words(text)) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length <= width) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = word;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines.map((l) => truncate(l, width));
  const overflow = lines.slice(maxLines - 1).join(' ');
  return [...lines.slice(0, maxLines - 1), truncate(overflow, width)].map((l) =>
    truncate(l, width),
  );
}

export function statusLine(listening: boolean, prefix = ''): string {
  return truncate(`${prefix}${listening ? LISTENING_MARK : PAUSED_MARK}`);
}

function quoteLines(quote: QuoteState): [string, string] {
  if (quote.status === 'loading') return ['loading price...', ''];
  if (quote.status === 'error') return ['price unavailable', ''];
  const price = formatPrice(quote.quote.price);
  if (price === null) return ['price unavailable', ''];
  const change = formatChange(quote.quote.changePercent);
  return [`${price} USD`, change === null ? '' : `${change}  24h`];
}

export function oddsText(odds: Odds): string {
  return `Polymarket ${Math.round(odds.yes * 100)}%: ${odds.question}`;
}

export function formatCard(view: CardView): Screen {
  const [price, change] = quoteLines(view.quote);
  const holding = holdingLine(view);
  const beside = [`${view.asset.symbol}  ${view.asset.name}`, price, change];
  // The why line and the holding come first; the odds take what is left, then a spacer.
  let free = BODY_LINES - BESIDE_CHART_LINES - (holding === null ? 0 : 1);
  const why = wrap(view.why ?? '', Math.min(WHY_MAX_LINES, free), BODY_CHARS);
  free -= why.length;
  const odds = view.odds
    ? wrap(oddsText(view.odds), Math.min(ODDS_MAX_LINES, free), BODY_CHARS)
    : [];
  free -= odds.length;
  const body = [
    ...beside.map((line) => truncate(line, BESIDE_CHART_CHARS)),
    ...(free > 0 ? [''] : []),
    ...why,
    ...odds,
    ...(holding === null ? [] : [holding]),
  ];
  const position = view.position ? `${view.position.index}/${view.position.total}   ` : '';
  return {
    status: statusLine(view.listening, position),
    body: body.join('\n'),
    hint: truncate(view.hint ?? ''),
  };
}

export function formatIdle(
  listening: boolean,
  mode: 'continuous' | 'on-demand' = 'continuous',
): Screen {
  const paused = mode === 'on-demand' ? 'Long press to listen for 10 s' : 'Long press to listen';
  return {
    status: statusLine(listening),
    body: ['Heads Up', '', listening ? 'Listening for assets...' : 'Not listening'].join('\n'),
    hint: listening ? 'Say an asset name, e.g. "solana"' : paused,
  };
}

export function formatListeningNotice(): Screen {
  return {
    status: statusLine(false),
    body: ['Heads Up', '', 'Open Heads Up on your phone', 'to allow listening'].join('\n'),
    hint: 'Double tap to exit',
  };
}
