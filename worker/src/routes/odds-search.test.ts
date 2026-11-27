import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { ODDS_TTL_MS, POLYMARKET_SEARCH_URL } from './odds';
import {
  CHART_CANDLES,
  IN_PLAY_MS,
  POLYMARKET_HISTORY_URL,
  POLYMARKET_TEAMS_URL,
  candlesOf,
} from './odds-search';

const env: Env = { APP_KEY: 'secret' };
const post = (body: unknown) => ({
  method: 'POST',
  headers: { 'x-app-key': 'secret', 'content-type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const NOW = Date.parse('2026-11-27T12:00:00Z');
const HOUR_MS = 3_600_000;

const moneyline = (overrides: Record<string, unknown>) => ({
  question: 'Will Paris Saint-Germain FC win on 2026-11-28?',
  groupItemTitle: 'Paris Saint-Germain FC',
  outcomes: '["Yes", "No"]',
  outcomePrices: '["0.815", "0.185"]',
  sportsMarketType: 'moneyline',
  gameStartTime: '2026-11-28 19:45:00+00',
  endDate: '2026-11-28T19:45:00Z',
  closed: false,
  active: true,
  slug: 'fl1-psg-lor-2026-11-28-psg',
  ...overrides,
});

const football = (overrides: Record<string, unknown> = {}) => ({
  title: 'Paris Saint-Germain FC vs. FC Lorient',
  slug: 'fl1-psg-lor-2026-11-28',
  volume: 5644,
  markets: [
    moneyline({}),
    moneyline({
      question: 'Will Paris Saint-Germain FC vs. FC Lorient end in a draw?',
      groupItemTitle: 'Draw (Paris Saint-Germain FC vs. FC Lorient)',
      outcomePrices: '["0.125", "0.875"]',
    }),
    moneyline({
      question: 'Will FC Lorient win on 2026-11-28?',
      groupItemTitle: 'FC Lorient',
      outcomePrices: '["0.065", "0.935"]',
    }),
  ],
  ...overrides,
});

const game = (title: string, kickoff: string, volume: number, slug = 'game') => ({
  title,
  slug,
  volume,
  markets: [
    moneyline({
      question: title,
      groupItemTitle: undefined,
      outcomes: JSON.stringify(title.split(' vs. ')),
      outcomePrices: '["0.345", "0.655"]',
      gameStartTime: kickoff,
      endDate: kickoff,
    }),
  ],
});

const yesNo = (overrides: Record<string, unknown>) => ({
  question: 'Will there be no change in Fed interest rates after the January 2027 meeting?',
  outcomes: '["Yes", "No"]',
  outcomePrices: '["0.425", "0.575"]',
  volumeNum: 1000,
  closed: false,
  active: true,
  endDate: '2027-01-28T04:59:00Z',
  slug: 'fed-no-change-january',
  ...overrides,
});

describe('POST /odds', () => {
  let clock: number;
  let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
  let app: ReturnType<typeof createApp>;

  const respond = (search: unknown, teams: unknown = [], history: unknown = { history: [] }) =>
    fetcher.mockImplementation((input) => {
      const url = String(input);
      if (url.startsWith(POLYMARKET_HISTORY_URL)) return Promise.resolve(Response.json(history));
      return Promise.resolve(Response.json(url.startsWith(POLYMARKET_TEAMS_URL) ? teams : search));
    });
  const chartOf = async (q: string) =>
    ((await get(q)).body.odds as { chart?: { label: string; hours: number; candles: number[][] } })
      .chart;
  const get = async (q = 'Paris Saint-Germain') => {
    const res = await app.request('/odds', post({ q }), env);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const calls = () => fetcher.mock.calls.map(([input]) => String(input));
  const titleOf = async (q?: string) => ((await get(q)).body.odds as { title?: string }).title;

  beforeEach(() => {
    clock = NOW;
    fetcher = vi.fn<typeof fetch>();
    app = createApp({ fetch: fetcher, now: () => clock });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('returns the next match of a club with its three outcomes', async () => {
    respond({ events: [football()] });
    expect((await get()).body).toEqual({
      odds: {
        kind: 'game',
        title: 'Paris Saint-Germain FC vs. FC Lorient',
        startsAt: '2026-11-28T19:45:00.000Z',
        outcomes: [
          { label: 'Paris Saint-Germain FC', p: 0.815 },
          { label: 'Draw', p: 0.125 },
          { label: 'FC Lorient', p: 0.065 },
        ],
        url: 'https://polymarket.com/event/fl1-psg-lor-2026-11-28',
      },
    });
    expect(calls()).toEqual([
      `${POLYMARKET_SEARCH_URL}?q=paris+saint+germain&limit_per_type=10&events_status=active`,
    ]);
  });

  it('reads a two-way game from its named outcomes and ignores side markets', async () => {
    const lakers = game('Lakers vs. Spurs', '2026-11-28 02:30:00+00', 114_515, 'nba-lal-sas');
    lakers.markets.push(
      moneyline({
        question: 'Spread: Spurs (-6.5)',
        sportsMarketType: 'spreads',
        outcomes: '["Spurs", "Lakers"]',
        outcomePrices: '["0.485", "0.515"]',
      }),
    );
    respond({ events: [lakers] });
    expect((await get('lakers')).body.odds).toMatchObject({
      kind: 'game',
      startsAt: '2026-11-28T02:30:00.000Z',
      outcomes: [
        { label: 'Lakers', p: 0.345 },
        { label: 'Spurs', p: 0.655 },
      ],
    });
  });

  it('prefers the traded club over a homonym that plays sooner', async () => {
    respond({
      events: [
        game('FC Vitebsk vs. FK Arsenal Dzerzhinsk', '2026-11-28 10:00:00+00', 306),
        game('Arsenal FC vs. Manchester City FC', '2026-11-29 16:30:00+00', 12_853),
      ],
    });
    expect(await titleOf('arsenal')).toBe('Arsenal FC vs. Manchester City FC');
  });

  it('takes the soonest of the matches that trade comparably', async () => {
    respond({
      events: [
        game('Toulouse FC vs. Paris Saint-Germain FC', '2026-12-04 19:45:00+00', 5000),
        game('Paris Saint-Germain FC vs. FC Lorient', '2026-11-28 19:45:00+00', 4000),
      ],
    });
    expect(await titleOf()).toBe('Paris Saint-Germain FC vs. FC Lorient');
  });

  it('skips a match that is closed, over, or about another club', async () => {
    const closed = football({ title: 'Paris Saint-Germain FC vs. AS Monaco FC' });
    closed.markets = closed.markets.map((m) => ({ ...m, closed: true }));
    respond({
      events: [
        closed,
        game('Paris Saint-Germain FC vs. Nice', '2026-11-27 06:00:00+00', 9000),
        game('Paris FC vs. Lens', '2026-11-28 15:00:00+00', 9000),
        game('Toulouse FC vs. Paris Saint-Germain FC', '2026-12-04 19:45:00+00', 6),
      ],
    });
    expect(await titleOf()).toBe('Toulouse FC vs. Paris Saint-Germain FC');
  });

  it('keeps a match that is being played', async () => {
    const kickoff = new Date(NOW - IN_PLAY_MS + HOUR_MS).toISOString();
    respond({ events: [game('Paris Saint-Germain FC vs. Nice', kickoff, 9000)] });
    expect(await titleOf()).toBe('Paris Saint-Germain FC vs. Nice');
  });

  it('resolves an abbreviation through the team list', async () => {
    respond({ events: [football()] }, [
      { name: 'PSG Talon', abbreviation: 'psg' },
      { name: 'Paris Saint-Germain FC', abbreviation: 'psg' },
      { name: 'Paris Saint-Germain FC', abbreviation: 'psg' },
      { name: 'Paris Saint-Germain', abbreviation: 'psg' },
      { name: 'Paris Saint-Germain', abbreviation: 'psg' },
    ]);
    expect(await titleOf('PSG')).toBe('Paris Saint-Germain FC vs. FC Lorient');
    expect(calls()).toEqual([
      `${POLYMARKET_TEAMS_URL}?abbreviation=psg`,
      `${POLYMARKET_SEARCH_URL}?q=paris+saint+germain&limit_per_type=10&events_status=active`,
    ]);
  });

  it('searches the subject itself when the abbreviation leads to no match', async () => {
    respond({ events: [{ title: 'Fed Decision in January?', markets: [yesNo({})] }] }, [
      { name: 'Fedor Emelianenko', abbreviation: 'fed' },
    ]);
    expect((await get('fed')).body.odds).toMatchObject({ kind: 'market' });
    expect(calls().map((url) => new URL(url).searchParams.get('q'))).toEqual([
      null,
      'fedor emelianenko',
      'fed',
    ]);
  });

  it('falls back to the most traded open market that mentions the subject', async () => {
    respond({
      events: [
        {
          title: 'Fed Decision in January?',
          markets: [
            yesNo({ slug: 'decided', outcomePrices: '["0.01", "0.99"]', volumeNum: 9e6 }),
            yesNo({ slug: 'small', volumeNum: 10 }),
            yesNo({ slug: 'big', volumeNum: 5000 }),
            yesNo({ slug: 'other', question: 'Will the ECB cut rates?', volumeNum: 9e6 }),
          ],
        },
      ],
    });
    expect((await get('Fed')).body).toEqual({
      odds: {
        kind: 'market',
        question: 'Will there be no change in Fed interest rates after the January 2027 meeting?',
        yes: 0.425,
        endDate: '2027-01-28T04:59:00Z',
        url: 'https://polymarket.com/market/big',
      },
    });
  });

  describe('chart', () => {
    const withTokens = () => {
      const event = football();
      event.markets = event.markets.map((m, i) => ({
        ...m,
        clobTokenIds: JSON.stringify([`yes-${String(i)}`, `no-${String(i)}`]),
      }));
      return event;
    };
    const week = {
      history: [
        { t: 1000, p: 0.06 },
        { t: 2000, p: 0.08 },
        { t: 3000, p: 0.05 },
        { t: 4000, p: 0.065 },
      ],
    };

    it('adds a week of candles for the side that was asked about', async () => {
      respond({ events: [withTokens()] }, [], week);
      const chart = await chartOf('FC Lorient');
      expect([
        chart?.label,
        chart?.candles.length,
        chart?.candles[0],
        chart?.candles.at(-1),
      ]).toEqual([
        'FC Lorient',
        CHART_CANDLES,
        [0.06, 0.06, 0.06, 0.06],
        [0.065, 0.065, 0.065, 0.065],
      ]);
      expect(calls().at(-1)).toBe(`${POLYMARKET_HISTORY_URL}?market=yes-2&interval=1w&fidelity=60`);
    });

    it('follows the first side when the subject names none in particular', async () => {
      respond({ events: [withTokens()] }, [], week);
      expect((await chartOf('Germain FC vs. FC'))?.label).toBe('Paris Saint-Germain FC');
    });

    it('follows the share of yes for a market', async () => {
      const market = yesNo({ clobTokenIds: '["fed-yes", "fed-no"]' });
      respond({ events: [{ title: 'Fed', markets: [market] }] }, [], week);
      expect([(await chartOf('Fed'))?.label, calls().at(-1)]).toEqual([
        'Yes',
        `${POLYMARKET_HISTORY_URL}?market=fed-yes&interval=1w&fidelity=60`,
      ]);
    });

    it.each([
      ['an error', new Response('', { status: 500 })],
      ['a single price', Response.json({ history: [{ t: 1000, p: 0.5 }] })],
      ['no history', Response.json({})],
    ])('keeps the odds without a chart on %s', async (_case, history) => {
      fetcher.mockImplementation((input) =>
        Promise.resolve(
          String(input).startsWith(POLYMARKET_HISTORY_URL)
            ? history
            : Response.json({ events: [withTokens()] }),
        ),
      );
      const odds = (await get()).body.odds as Record<string, unknown>;
      expect([odds.kind, 'chart' in odds]).toEqual(['game', false]);
    });
  });

  it('answers null when nothing open mentions the subject', async () => {
    respond({ events: [{ title: 'Other', markets: [yesNo({ question: 'Will it rain?' })] }] });
    expect((await get('zzzz')).body).toEqual({ odds: null });
  });

  it.each(['', ' ', 'a', 'x'.repeat(49), 'one two three four five six', '!!!'])(
    'rejects the subject %j without calling Polymarket',
    async (q) => {
      expect((await get(q)).status).toBe(400);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it.each(['not json', '{"q": 42}', '{}', 'null'])(
    'rejects the body %j without calling Polymarket',
    async (body) => {
      const res = await app.request('/odds', post(body), env);
      expect([res.status, fetcher.mock.calls.length]).toEqual([400, 0]);
    },
  );

  it('keeps the subject out of the request URL, which the platform logs', async () => {
    respond({ events: [football()] });
    const res = await app.request('/odds?q=psg', { headers: post({}).headers }, env);
    expect([res.status, fetcher.mock.calls.length]).toEqual([404, 0]);
  });

  it('caches the answer per subject, whatever its case or punctuation', async () => {
    respond({ events: [football()] });
    await get('Paris Saint-Germain');
    await get('paris saint germain');
    clock += ODDS_TTL_MS + 1;
    await get('Paris Saint-Germain');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('reports an upstream failure', async () => {
    fetcher.mockImplementation(() => Promise.resolve(new Response('', { status: 500 })));
    expect((await get()).status).toBe(502);
  });

  it('still searches when the team list is unavailable', async () => {
    fetcher.mockImplementation((input) =>
      Promise.resolve(
        String(input).startsWith(POLYMARKET_TEAMS_URL)
          ? new Response('', { status: 500 })
          : Response.json({ events: [game('PSG vs. Nice', '2026-11-28 19:45:00+00', 10)] }),
      ),
    );
    expect(await titleOf('psg')).toBe('PSG vs. Nice');
  });

  it('tolerates a malformed search body', async () => {
    respond({ events: [{ title: 'Paris Saint-Germain FC vs. X', markets: [{ outcomes: 'x' }] }] });
    expect((await get()).body).toEqual({ odds: null });
  });
});

describe('candlesOf', () => {
  const history = [
    { t: 40, p: 0.65 },
    { t: 0, p: 0.5 },
    { t: 10, p: 0.6 },
    { t: 20, p: 0.4 },
    { t: 30, p: 0.7 },
  ];

  it('splits the history into equal spans of open, high, low and close', () => {
    expect(candlesOf(history, 2)?.candles).toEqual([
      [0.5, 0.6, 0.5, 0.6],
      [0.4, 0.7, 0.4, 0.65],
    ]);
  });

  it('keeps a span without a trade flat at the last price', () => {
    const gap = [
      { t: 0, p: 0.5 },
      { t: 1, p: 0.55 },
      { t: 90, p: 0.7 },
    ];
    expect(candlesOf(gap, 3)?.candles).toEqual([
      [0.5, 0.55, 0.5, 0.55],
      [0.55, 0.55, 0.55, 0.55],
      [0.7, 0.7, 0.7, 0.7],
    ]);
  });

  it('says how many hours the candles cover', () => {
    const twoDays = [
      { t: 1_000, p: 0.5 },
      { t: 1_000 + 48 * 3_600, p: 0.6 },
    ];
    expect(candlesOf(twoDays)?.hours).toBe(48);
  });

  it.each([
    ['nothing', undefined],
    ['one point', [{ t: 0, p: 0.5 }]],
    [
      'prices outside 0..1',
      [
        { t: 0, p: 0 },
        { t: 10, p: 1.2 },
        { t: 20, p: 0.5 },
      ],
    ],
    [
      'points at one instant',
      [
        { t: 5, p: 0.5 },
        { t: 5, p: 0.6 },
      ],
    ],
  ])('gives no candles for %s', (_case, points) => {
    expect(candlesOf(points)).toBeNull();
  });
});
