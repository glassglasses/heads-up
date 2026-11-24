import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { ODDS_TTL_MS, POLYMARKET_SEARCH_URL } from './odds';

const env: Env = { APP_KEY: 'secret' };
const headers = { 'x-app-key': 'secret' };
const NOW = Date.parse('2026-11-24T12:00:00Z');

const market = (overrides: Record<string, unknown>) => ({
  question: 'Will Bitcoin reach $100,000 in December?',
  outcomes: '["Yes", "No"]',
  outcomePrices: '["0.34", "0.66"]',
  volumeNum: 1000,
  closed: false,
  active: true,
  endDate: '2026-12-31T12:00:00Z',
  slug: 'btc-100k-dec',
  ...overrides,
});

const search = (markets: unknown[]) => ({ events: [{ title: 'Bitcoin', markets }] });

describe('GET /odds/:pair', () => {
  let clock: number;
  let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
  let app: ReturnType<typeof createApp>;

  const respond = (body: unknown) =>
    fetcher.mockImplementation(() => Promise.resolve(Response.json(body)));
  const get = async (pair = 'BTCUSDT') => {
    const res = await app.request(`/odds/${pair}`, { headers }, env);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };

  beforeEach(() => {
    clock = NOW;
    fetcher = vi.fn<typeof fetch>();
    app = createApp({ fetch: fetcher, now: () => clock });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('searches Polymarket by the asset name and returns the market', async () => {
    respond(search([market({})]));
    const { body } = await get();
    expect(body).toEqual({
      odds: {
        question: 'Will Bitcoin reach $100,000 in December?',
        yes: 0.34,
        endDate: '2026-12-31T12:00:00Z',
        url: 'https://polymarket.com/market/btc-100k-dec',
      },
    });
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(
      `${POLYMARKET_SEARCH_URL}?q=Bitcoin&limit_per_type=10&events_status=active`,
    );
  });

  it('picks the most traded market that is still undecided', async () => {
    respond(
      search([
        market({ slug: 'decided', outcomePrices: '["0.99", "0.01"]', volumeNum: 9e6 }),
        market({ slug: 'small', volumeNum: 10 }),
        market({ slug: 'big', volumeNum: 5000 }),
      ]),
    );
    expect(((await get()).body.odds as { url: string }).url).toContain('/big');
  });

  it('ignores closed, ended, non yes/no and unrelated markets', async () => {
    respond(
      search([
        market({ closed: true }),
        market({ endDate: '2026-11-01T00:00:00Z' }),
        market({ outcomes: '["Up", "Down"]' }),
        market({ question: 'Will the Fed cut rates in December?' }),
      ]),
    );
    expect((await get()).body).toEqual({ odds: null });
  });

  it('matches the ticker as a whole word', async () => {
    respond(search([market({ question: 'BTC above $90k on Dec 1?' })]));
    expect((await get()).body.odds).not.toBeNull();
  });

  it('ignores a name or ticker that only appears inside another word', async () => {
    respond(search([market({ question: 'Will Bitcoinz list on Coinbase?' })]));
    expect((await get()).body).toEqual({ odds: null });
  });

  it('gives no odds for an asset whose names are common words', async () => {
    respond(search([market({ question: 'Will one country leave NATO in 2026?' })]));
    expect((await get('ONEUSDT')).body).toEqual({ odds: null });
  });

  it('caches the answer per pair', async () => {
    respond(search([market({})]));
    await get();
    await get();
    clock += ODDS_TTL_MS + 1;
    await get();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('only accepts pairs from the lexicon', async () => {
    expect((await get('NOTAPAIRUSDT')).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('reports an upstream failure', async () => {
    fetcher.mockImplementation(() => Promise.resolve(new Response('', { status: 500 })));
    expect((await get()).status).toBe(502);
  });

  it('tolerates a malformed search body', async () => {
    respond({ events: [{ markets: [{ outcomes: 'not json' }] }] });
    expect((await get()).body).toEqual({ odds: null });
  });
});
