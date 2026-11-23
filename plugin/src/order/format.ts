import { LINE_CHARS, formatPrice, truncate } from '../cards/format.ts';
import type { OrderView } from './flow.ts';

const QTY_DECIMALS = 6;
const HEADER = '[order]';
const TOP_PADDING_LINES = 2;

function baseAsset(pair: string): string {
  return pair.replace(/USDT$/, '');
}

function formatQty(qty: number): string {
  return Number(qty.toFixed(QTY_DECIMALS)).toString();
}

function body(view: OrderView): string[] {
  const symbol = view.card.symbol;
  switch (view.kind) {
    case 'confirm':
      return [
        `Buy $${view.quoteUsd} ${symbol} on Binance testnet?`,
        '',
        'tap: confirm   swipe: cancel',
        'cancels by itself in 8 s',
      ];
    case 'submitting':
      return [`Placing testnet order for ${symbol}...`];
    case 'filled': {
      const { fill } = view;
      const verb = fill.partial ? 'Partially filled' : 'Filled';
      return [
        `${verb} ${formatQty(fill.qty)} ${baseAsset(fill.pair)}`,
        `at ${formatPrice(fill.avgPrice) ?? '?'} (testnet)`,
        `spent ${fill.quoteSpent.toFixed(2)} USDT`,
      ];
    }
    case 'failed':
      return ['Order failed (testnet)', view.reason, '', 'tap the card again to retry'];
    case 'unknown':
      return ['Order status unknown', 'check the testnet balance', 'on the phone before retrying'];
  }
}

export function formatOrder(view: OrderView): string {
  const lines = body(view).map((line) => truncate(line, LINE_CHARS));
  return [HEADER, ...Array<string>(TOP_PADDING_LINES).fill(''), ...lines].join('\n');
}
