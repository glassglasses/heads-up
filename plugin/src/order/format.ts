import { BODY_CHARS, formatPrice, formatQty, truncate } from '../cards/format.ts';
import type { Venue } from '../config.ts';
import type { Screen } from '../screen.ts';

const VENUE_NAMES: Record<Venue, string> = { binance: 'Binance', hyperliquid: 'Hyperliquid' };
import type { OrderView } from './flow.ts';

const STATUS = 'order   testnet';

function baseAsset(pair: string): string {
  return pair.replace(/USDT$/, '');
}

function body(view: OrderView): string[] {
  const symbol = view.card.symbol;
  switch (view.kind) {
    case 'confirm':
      return [
        view.venue === 'hyperliquid'
          ? `Long $${view.quoteUsd} ${symbol} perp`
          : `Buy $${view.quoteUsd} ${symbol}`,
        `on ${VENUE_NAMES[view.venue]} testnet?`,
        '',
        'cancels by itself in 8 s',
      ];
    case 'submitting':
      return [`Placing testnet order for ${symbol}...`];
    case 'checking':
      return [`Checking the ${symbol} order status...`, 'no new order is sent'];
    case 'filled': {
      const { fill } = view;
      const verb = fill.partial ? 'Partially filled' : 'Filled';
      return [
        ...(view.earlier ? ['Already bought on this card'] : []),
        `${verb} ${formatQty(fill.qty)} ${baseAsset(fill.pair)}`,
        `at ${formatPrice(fill.avgPrice) ?? '?'} (testnet)`,
        `${view.venue === 'hyperliquid' ? 'notional' : 'spent'} ${fill.quoteSpent.toFixed(2)} ${
          view.venue === 'hyperliquid' ? 'USDC' : 'USDT'
        }`,
      ];
    }
    case 'failed':
      return ['Order failed (testnet)', view.reason];
    case 'unknown':
      return ['Order status unknown', 'check the testnet balance', 'on the phone before retrying'];
  }
}

function hint(view: OrderView): string {
  if (view.kind === 'confirm') {
    return view.adjustable
      ? 'tap: confirm   swipe: amount   hold: cancel'
      : 'tap: confirm   swipe: cancel';
  }
  if (view.kind === 'failed') return 'tap to close, tap again to retry';
  return '';
}

export function formatOrder(view: OrderView): Screen {
  const lines = body(view).map((line) => truncate(line, BODY_CHARS));
  return { status: STATUS, body: lines.join('\n'), hint: hint(view) };
}
