export interface Trade {
  id: number;
  qty: number;
  quoteQty: number;
  commission: number;
  commissionAsset: string;
  isBuyer: boolean;
  time: number;
}

export interface Position {
  qty: number;
  avgPrice: number;
}

const QUOTE_ASSET = 'USDT';
// Quantities below this are dust left by rounding, not a position.
const DUST_QTY = 1e-9;

export function baseAssetOf(pair: string): string {
  return pair.slice(0, -QUOTE_ASSET.length);
}

/**
 * Average-cost position built from this account's own trades, capped by the current balance
 * (testnet balances reset without notice). Fees paid in another asset, such as BNB, are ignored.
 */
export function positionFromTrades(
  trades: readonly Trade[],
  baseAsset: string,
  balance: number,
): Position | null {
  let qty = 0;
  let cost = 0;
  for (const trade of [...trades].sort((a, b) => a.time - b.time || a.id - b.id)) {
    if (trade.isBuyer) {
      qty += trade.qty - (trade.commissionAsset === baseAsset ? trade.commission : 0);
      cost += trade.quoteQty + (trade.commissionAsset === QUOTE_ASSET ? trade.commission : 0);
      continue;
    }
    if (qty <= DUST_QTY) continue;
    const sold = Math.min(trade.qty, qty);
    cost -= (cost / qty) * sold;
    qty -= sold;
  }
  const held = Math.min(qty, balance);
  if (held <= DUST_QTY || cost <= 0) return null;
  return { qty: held, avgPrice: cost / qty };
}
