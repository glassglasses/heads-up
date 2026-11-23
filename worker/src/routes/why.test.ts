import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import type { Explain, ExplainInput } from '../lib/explainer';
import { HEADLINE_WINDOW_MS, mentions } from '../lib/news';
import { WHY_TTL_MS } from './why';

const env: Env = { APP_KEY: 'secret', ANTHROPIC_API_KEY: 'ak', FINNHUB_API_KEY: 'fk' };
const headers = { 'x-app-key': 'secret' };
const NOW = 1_800_000_000_000;

const news = [
  {
    headline: 'Solana ETF inflows hit a record',
    source: 'Reuters',
    datetime: (NOW - 3_600_000) / 1000,
  },
  { headline: 'Bitcoin miners sell', source: 'CoinDesk', datetime: (NOW - 3_600_000) / 1000 },
  { headline: 'Old Solana story', source: 'X', datetime: (NOW - HEADLINE_WINDOW_MS - 1) / 1000 },
];

describe('mentions', () => {
  it('matches the name or symbol as a word', () => {
    const sol = { symbol: 'SOL', name: 'Solana', kind: 'crypto' as const };
    expect([
      mentions(sol, 'Solana rallies'),
      mentions(sol, 'SOL up 5%'),
      mentions(sol, 'Solar panels'),
    ]).toEqual([true, true, false]);
  });
});

describe('GET /why', () => {
  let clock: number;
  let explainCalls: ExplainInput[];
  let explain: Explain;
  let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    clock = NOW;
    explainCalls = [];
    explain = (input) => {
      explainCalls.push(input);
      const headline = input.headlines[0];
      return Promise.resolve(headline ? { reason: 'Record ETF inflows', headline } : null);
    };
    fetcher = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(Response.json(news)));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  const app = () =>
    createApp({ fetch: fetcher, now: () => clock, explain: (input) => explain(input) });
  const why = (query: string, e: Env = env, target = app()) =>
    target.request(`/why?${query}`, { headers }, e);
  const sol = 'symbol=SOL&name=Solana&kind=crypto';

  it('requires the app key', async () => {
    expect((await app().request(`/why?${sol}&change=6`, {}, env)).status).toBe(401);
  });

  it.each([
    'symbol=sol&name=Solana&kind=crypto&change=6',
    `${sol}&change=abc`,
    `${sol.replace('crypto', 'etf')}&change=6`,
  ])('rejects %s', async (query) => {
    expect((await why(query)).status).toBe(400);
  });

  it('rejects a missing change and an unsafe name', async () => {
    expect((await why(sol)).status).toBe(400);
    expect((await why('symbol=SOL&name=%3Cscript%3E&kind=crypto&change=6')).status).toBe(400);
  });

  it('keeps one name from poisoning the cache of another', async () => {
    const shared = app();
    await why('symbol=SOL&name=zzz&kind=crypto&change=6', env, shared);
    expect(await (await why(`${sol}&change=6`, env, shared)).json()).toMatchObject({
      kind: 'news',
    });
  });

  it('answers flat for a small move without any upstream call', async () => {
    expect(await (await why(`${sol}&change=0.9`)).json()).toEqual({
      reason: 'flat',
      source: null,
      kind: 'flat',
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('explains a move from recent headlines that mention the asset', async () => {
    expect(await (await why(`${sol}&change=6.2`)).json()).toEqual({
      reason: 'Record ETF inflows',
      source: 'Reuters',
      kind: 'news',
    });
    expect(explainCalls[0]?.headlines.map((h) => h.title)).toEqual([
      'Solana ETF inflows hit a record',
    ]);
  });

  it('says no clear catalyst when the explainer finds none', async () => {
    explain = () => Promise.resolve(null);
    expect(await (await why(`${sol}&change=-4`)).json()).toMatchObject({
      reason: 'no clear catalyst',
      kind: 'none',
    });
  });

  it('uses company news for stocks', async () => {
    await why('symbol=NVDA&name=Nvidia&kind=stock&change=5');
    const url = String(fetcher.mock.calls[0]?.[0]);
    expect(url).toContain('/company-news?symbol=NVDA');
    expect(fetcher.mock.calls[0]?.[1]?.headers).toEqual({ 'X-Finnhub-Token': 'fk' });
  });

  it('caches per asset and direction', async () => {
    const shared = app();
    await why(`${sol}&change=6`, env, shared);
    await why(`${sol}&change=7`, env, shared);
    await why(`${sol}&change=-6`, env, shared);
    clock += WHY_TTL_MS;
    await why(`${sol}&change=6`, env, shared);
    expect(explainCalls).toHaveLength(3);
  });

  it('answers 503 when keys are missing', async () => {
    expect(
      (await why(`${sol}&change=6`, { APP_KEY: 'secret', ANTHROPIC_API_KEY: 'ak' })).status,
    ).toBe(503);
  });

  it('answers 502 when news fails', async () => {
    fetcher.mockResolvedValueOnce(new Response('down', { status: 500 }));
    expect((await why(`${sol}&change=6`)).status).toBe(502);
  });
});
