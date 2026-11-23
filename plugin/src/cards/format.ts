import type { CardAsset } from './controller.ts';

export interface QuoteView {
  price: number;
  changePercent: number;
  /** Hourly closes over the last 24 h, oldest first. */
  spark?: number[];
}

export interface Holding {
  qty: number;
  avgPrice: number;
}

export type QuoteState =
  { status: 'loading' } | { status: 'ready'; quote: QuoteView } | { status: 'error' };

export interface CardView {
  asset: CardAsset;
  quote: QuoteState;
  why?: string;
  holding?: Holding;
  hint?: string;
  /** 1-based position in the history, when browsing it. */
  position?: { index: number; total: number };
  listening: boolean;
}

export const LINE_CHARS = 44;
export const WHY_MAX_LINES = 2;
const TOP_PADDING_LINES = 2;
const SYMBOL_COLUMN = 6;
const LISTENING_MARK = '[mic]';
const PAUSED_MARK = '[mic off]';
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
  return truncate('PnL ' + sign + amount + ' USD   held ' + shownQty + ' ' + view.asset.symbol);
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

function screen(listening: boolean, prefix: string, body: string[]): string {
  const mark = listening ? LISTENING_MARK : PAUSED_MARK;
  const header = truncate(`${prefix}${mark}`);
  return [header, ...Array<string>(TOP_PADDING_LINES).fill(''), ...body].join('\n');
}

function quoteLine(quote: QuoteState): string {
  if (quote.status === 'loading') return 'loading price...';
  const price = quote.status === 'ready' ? formatPrice(quote.quote.price) : null;
  const change = quote.status === 'ready' ? formatChange(quote.quote.changePercent) : null;
  if (price === null) return 'price unavailable';
  return truncate(change === null ? `${price} USD` : `${price} USD   ${change}`);
}

export function formatCard(view: CardView): string {
  const title = truncate(`${view.asset.symbol.padEnd(SYMBOL_COLUMN)}${view.asset.name}`);
  const position = view.position ? `${view.position.index}/${view.position.total}  ` : '';
  const holding = holdingLine(view);
  const body = [
    title,
    quoteLine(view.quote),
    ...(holding === null ? [] : [holding]),
    ...wrap(view.why ?? '', WHY_MAX_LINES),
  ];
  // The holding line takes the spacer's place so the card keeps the same height.
  if (view.hint) body.push(...(holding === null ? [''] : []), truncate(view.hint));
  return screen(view.listening, position, body);
}

export function formatIdle(
  listening: boolean,
  mode: 'continuous' | 'on-demand' = 'continuous',
): string {
  const paused = mode === 'on-demand' ? 'Long press to listen for 10 s' : 'Long press to listen';
  const hint = listening ? 'Listening for assets...' : paused;
  return screen(listening, '', ['Heads Up', hint]);
}
