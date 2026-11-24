import { BODY_CHARS, formatChange, formatPrice, truncate } from '../cards/format.ts';
import type { Screen } from '../screen.ts';
import type { AlertHit } from './watcher.ts';

export function formatAlert(hit: AlertHit): Screen {
  const lines = [
    `${hit.symbol}  ${hit.name}`,
    `${formatChange(hit.movePercent) ?? '?'} since the alert`,
    `${formatPrice(hit.base) ?? '?'} -> ${formatPrice(hit.price) ?? '?'} USD`,
  ];
  return {
    status: 'price alert',
    body: lines.map((line) => truncate(line, BODY_CHARS)).join('\n'),
    hint: 'tap: close',
  };
}
