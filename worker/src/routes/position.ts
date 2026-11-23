import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { createBinanceClient } from '../lib/binance';
import { baseAssetOf, positionFromTrades, type Trade } from '../lib/position';

const PAIR = /^[A-Z0-9]{2,20}USDT$/;
const MAX_TRADES = '1000';

interface BinanceTrade {
  id?: unknown;
  qty?: unknown;
  quoteQty?: unknown;
  commission?: unknown;
  commissionAsset?: unknown;
  isBuyer?: unknown;
  time?: unknown;
}

interface BinanceBalance {
  asset?: unknown;
  free?: unknown;
  locked?: unknown;
}

function toTrade(raw: BinanceTrade): Trade | null {
  const trade = {
    id: Number(raw.id),
    qty: Number(raw.qty),
    quoteQty: Number(raw.quoteQty),
    commission: Number(raw.commission),
    commissionAsset: typeof raw.commissionAsset === 'string' ? raw.commissionAsset : '',
    isBuyer: raw.isBuyer === true,
    time: Number(raw.time),
  };
  const numbers = [trade.id, trade.qty, trade.quoteQty, trade.commission, trade.time];
  return numbers.every(Number.isFinite) ? trade : null;
}

function balanceOf(balances: BinanceBalance[], asset: string): number {
  const found = balances.find((b) => b.asset === asset);
  if (!found) return 0;
  const total = Number(found.free) + Number(found.locked ?? 0);
  return Number.isFinite(total) ? total : 0;
}

export function positionRoute(options: { fetch: typeof fetch; now: () => number }) {
  const route = new Hono<AppEnv>();

  route.get('/position/:pair', async (c) => {
    c.header('cache-control', 'no-store');
    const { BINANCE_TESTNET_API_KEY: apiKey, BINANCE_TESTNET_SECRET: secret } = c.env;
    if (!apiKey || !secret) return c.json({ error: 'orders_not_configured' }, 503);
    const pair = c.req.param('pair');
    if (!PAIR.test(pair)) return c.json({ error: 'invalid_pair' }, 400);
    const client = createBinanceClient(options.fetch, { apiKey, secret }, options.now);
    const [account, trades] = await Promise.all([
      client.signed<{ balances?: BinanceBalance[] }>('GET', '/api/v3/account', {
        omitZeroBalances: 'true',
      }),
      client.signed<BinanceTrade[]>('GET', '/api/v3/myTrades', {
        symbol: pair,
        limit: MAX_TRADES,
      }),
    ]);
    if (!account.ok || !trades.ok || !Array.isArray(trades.data)) {
      return c.json({ error: 'position_upstream' }, 502);
    }
    const base = baseAssetOf(pair);
    const position = positionFromTrades(
      trades.data.map(toTrade).filter((t): t is Trade => t !== null),
      base,
      balanceOf(account.data.balances ?? [], base),
    );
    return c.json(position ?? { qty: 0 });
  });

  return route;
}
