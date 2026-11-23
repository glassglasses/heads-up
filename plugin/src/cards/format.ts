import type { CardAsset } from './controller.ts';

export interface QuoteView {
  price: number;
  changePercent: number;
}

export type QuoteState =
  { status: 'loading' } | { status: 'ready'; quote: QuoteView } | { status: 'error' };

export interface CardView {
  asset: CardAsset;
  quote: QuoteState;
  why?: string;
  position?: { index: number; total: number };
  listening: boolean;
}

export const LINE_CHARS = 44;
const TOP_PADDING_LINES = 2;
const SYMBOL_COLUMN = 6;
const LISTENING_MARK = '[mic]';
const PAUSED_MARK = '[mic off]';
const PRICE_DECIMALS_ABOVE_ONE = 2;
const PRICE_SIGNIFICANT_BELOW_ONE = 4;
const LARGE_PRICE = 10_000;
const CHANGE_DECIMALS = 2;

export function formatPrice(price: number): string {
  if (price >= LARGE_PRICE) return Math.round(price).toLocaleString('en-US');
  if (price >= 1) return price.toFixed(PRICE_DECIMALS_ABOVE_ONE);
  return Number(price.toPrecision(PRICE_SIGNIFICANT_BELOW_ONE)).toString();
}

export function formatChange(changePercent: number): string {
  const sign = changePercent > 0 ? '+' : '';
  return `${sign}${changePercent.toFixed(CHANGE_DECIMALS)}%`;
}

export function truncate(text: string, max: number = LINE_CHARS): string {
  return text.length <= max ? text : `${text.slice(0, max - 3).trimEnd()}...`;
}

function header(view: CardView): string {
  const mark = view.listening ? LISTENING_MARK : PAUSED_MARK;
  const position = view.position ? `${view.position.index}/${view.position.total}  ` : '';
  return `${position}${mark}`;
}

function quoteLine(quote: QuoteState): string {
  if (quote.status === 'loading') return 'loading price...';
  if (quote.status === 'error') return 'price unavailable';
  return `${formatPrice(quote.quote.price)} USD   ${formatChange(quote.quote.changePercent)}`;
}

export function formatCard(view: CardView): string {
  const title = `${view.asset.symbol.padEnd(SYMBOL_COLUMN)}${view.asset.name}`;
  const lines = [
    header(view),
    ...Array<string>(TOP_PADDING_LINES).fill(''),
    truncate(title),
    quoteLine(view.quote),
    truncate(view.why ?? ''),
  ];
  return lines.join('\n');
}

export function formatIdle(listening: boolean): string {
  const mark = listening ? LISTENING_MARK : PAUSED_MARK;
  const hint = listening ? 'Listening for assets...' : 'Long press to listen';
  return [mark, ...Array<string>(TOP_PADDING_LINES).fill(''), 'Heads Up', hint].join('\n');
}
