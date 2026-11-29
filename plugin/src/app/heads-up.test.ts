import { createMatcher, type LexiconAsset } from '@heads-up/detector';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderRequest, OrderResult, WhyResult } from '../api.ts';
import type { CardTimers } from '../cards/controller.ts';
import type { Holding, QuoteView } from '../cards/format.ts';
import type { Candle } from '../chart/candles.ts';
import type { MarketOdds } from '../odds/format.ts';
import type { SttHandlers } from '../stt/provider.ts';
import { screenText } from '../screen.ts';
import { createScriptedStt, type ScriptedStt } from '../stt/scripted.ts';
import {
  LISTEN_WINDOW_MS,
  ODDS_PENDING_MS,
  createHeadsUp,
  type HeadsUp,
  type HeadsUpDeps,
} from './heads-up.ts';

const assets: LexiconAsset[] = [
  {
    symbol: 'SOL',
    pair: 'SOLUSDT',
    name: 'Solana',
    kind: 'crypto',
    aliases: [{ text: 'solana', risk: 'safe' }],
  },
  {
    symbol: 'BTC',
    pair: 'BTCUSDT',
    name: 'Bitcoin',
    kind: 'crypto',
    aliases: [{ text: 'bitcoin', risk: 'safe' }],
  },
];

const noTimers: CardTimers = { setTimeout: () => 0, clearTimeout: () => {} };
const noOrders = {
  getWhy: (): Promise<WhyResult> => Promise.resolve({ reason: 'flat', kind: 'flat' }),
  placeOrder: (): Promise<OrderResult> => Promise.resolve({ status: 'pending' }),
  pollOrder: (): Promise<OrderResult> => Promise.resolve({ status: 'pending' }),
  getPosition: (): Promise<Holding | null> => Promise.resolve(null),
};

describe('createHeadsUp history', () => {
  it('reports the card history, newest first, when a card appears', async () => {
    const histories: string[][] = [];
    const stt = createScriptedStt();
    let n = 0;
    const app = createHeadsUp({
      display: { show: () => {} },
      stt,
      matcher: createMatcher(assets),
      api: { ...noOrders, getQuote: () => new Promise(() => {}) },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
      newId: () => `c${++n}`,
      onHistory: (cards) => histories.push(cards.map((c) => c.symbol)),
    });
    await app.start();
    stt.say('solana');
    await settle();
    app.cards.dismiss();
    stt.say('bitcoin');
    await settle();
    expect(histories.at(-1)).toEqual(['BTC', 'SOL']);
  });

  it('reports each quote with the id of its card', async () => {
    const quotes: string[] = [];
    const stt = createScriptedStt();
    const app = createHeadsUp({
      display: { show: () => {} },
      stt,
      matcher: createMatcher(assets),
      api: {
        ...noOrders,
        getQuote: (): Promise<QuoteView> => Promise.resolve({ price: 187.4, changePercent: 6.2 }),
      },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
      newId: () => 'c1',
      onQuote: (id, quote) => quotes.push(`${id}:${String(quote?.price)}`),
    });
    await app.start();
    stt.say('solana');
    await settle();
    expect(quotes).toEqual(['c1:187.4']);
  });

  const quoteHookApp = (
    getQuote: () => Promise<QuoteView>,
    onQuote: (id: string, quote: QuoteView | null) => void,
    screens: string[],
  ) => {
    const stt = createScriptedStt();
    const app = createHeadsUp({
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt,
      matcher: createMatcher(assets),
      api: { ...noOrders, getQuote },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
      newId: () => 'c1',
      onQuote,
      onWarning: () => {},
    });
    return { app, stt };
  };

  it('reports a failed quote as null', async () => {
    const quotes: (QuoteView | null)[] = [];
    const { app, stt } = quoteHookApp(
      () => Promise.reject(new Error('down')),
      (_id, quote) => quotes.push(quote),
      [],
    );
    await app.start();
    stt.say('solana');
    await settle();
    expect(quotes).toEqual([null]);
  });

  it('keeps the glasses card ready when the quote hook throws', async () => {
    const screens: string[] = [];
    const { app, stt } = quoteHookApp(
      () => Promise.resolve({ price: 187.4, changePercent: 6.2 }),
      () => {
        throw new Error('phone broke');
      },
      screens,
    );
    await app.start();
    stt.say('solana');
    await settle();
    expect(screens.at(-1)).toContain('187.40 USD');
  });
});
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('createHeadsUp Polymarket odds', () => {
  it('shows the odds of the asset on its card', async () => {
    const screens: string[] = [];
    const stt = createScriptedStt();
    const app = createHeadsUp({
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt,
      matcher: createMatcher(assets),
      api: {
        ...noOrders,
        getQuote: () => Promise.resolve({ price: 187.4, changePercent: 6.2 }),
        getOdds: (pair) =>
          Promise.resolve(pair === 'SOLUSDT' ? { question: 'Will SOL hit $300?', yes: 0.2 } : null),
      },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
    });
    await app.start();
    stt.say('solana');
    await settle();
    expect(screens.at(-1)).toContain('Polymarket 20%: Will SOL hit $300?');
  });
});

describe('createHeadsUp spoken odds', () => {
  const psgMatch: MarketOdds = {
    kind: 'game',
    title: 'Paris Saint-Germain FC vs. FC Lorient',
    startsAt: '2026-11-28T19:45:00.000Z',
    outcomes: [
      { label: 'Paris Saint-Germain FC', p: 0.81 },
      { label: 'Draw', p: 0.13 },
      { label: 'FC Lorient', p: 0.06 },
    ],
  };
  const idle = expect.stringContaining('Say an asset name') as unknown;
  type Search = (subject: string) => Promise<MarketOdds | null>;

  const oddsApp = (searchOdds: Search, extra: Partial<HeadsUpDeps> = {}) => {
    const screens: string[] = [];
    const pending: (() => void)[] = [];
    const warnings: string[] = [];
    const stt = createScriptedStt();
    const app = createHeadsUp({
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt,
      matcher: createMatcher(assets),
      api: {
        ...noOrders,
        getQuote: () => Promise.resolve({ price: 187.4, changePercent: 6.2 }),
        searchOdds,
      },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: { setTimeout: (run) => pending.push(run), clearTimeout: () => {} },
      timeZone: 'UTC',
      onWarning: (err) => warnings.push(err.message),
      ...extra,
    });
    return { app, stt, screens, pending, warnings };
  };

  it('shows the next match of the club asked about', async () => {
    const searchOdds = vi.fn<Search>(() => Promise.resolve(psgMatch));
    const { app, stt, screens } = oddsApp(searchOdds);
    await app.start();
    stt.say('What are the odds on PSG?');
    await settle();
    expect([searchOdds.mock.calls, screens.at(-1)]).toEqual([
      [['psg']],
      [
        'Polymarket   mic on',
        'Paris Saint-Germain',
        'FC vs. FC Lorient',
        'Sat 28 Nov, 19:45',
        'Paris Saint-Germain FC  81%',
        'Draw  13%',
        'FC Lorient  6%',
        'tap: close',
      ].join('\n'),
    ]);
  });

  it('draws the chart of the side asked about, and clears it with the answer', async () => {
    const candles: Candle[] = [
      [0.8, 0.82, 0.79, 0.81],
      [0.81, 0.82, 0.8, 0.815],
    ];
    const charts: (readonly Candle[] | null)[] = [];
    const charted = {
      ...psgMatch,
      chart: { label: 'Paris Saint-Germain FC', candles, hours: 168 },
    };
    const { app, stt, screens } = oddsApp(() => Promise.resolve(charted), {
      chart: { show: (shown) => charts.push(shown) },
    });
    await app.start();
    stt.say('odds on PSG');
    await settle();
    const caption = screens.at(-1)?.split('\n').at(-2);
    app.handleGesture('tap');
    expect([caption, charts.at(-2), charts.at(-1)]).toEqual([
      '7d: Paris Saint-Germain FC +1.5 pts',
      candles,
      null,
    ]);
  });

  it('says so when nothing is open for the subject', async () => {
    const { app, stt, screens } = oddsApp(() => Promise.resolve(null));
    await app.start();
    stt.say('odds on zzzz');
    await settle();
    expect(screens.at(-1)).toBe('Polymarket   mic on\nNo open market for\n"zzzz"\ntap: close');
  });

  it('leaves an asset to its card, which already carries the odds', async () => {
    const searchOdds = vi.fn<Search>(() => Promise.resolve(psgMatch));
    const { app, stt, screens } = oddsApp(searchOdds);
    await app.start();
    stt.say('what are the odds on bitcoin');
    await settle();
    expect([searchOdds.mock.calls.length, screens.at(-1)]).toEqual([
      0,
      expect.stringContaining('BTC  Bitcoin'),
    ]);
  });

  it('takes the subject from the next segment when the speaker pauses after the trigger', async () => {
    const searchOdds = vi.fn<Search>(() => Promise.resolve(psgMatch));
    const { app, stt } = oddsApp(searchOdds);
    await app.start();
    stt.say('What are the odds on');
    stt.say('Paris Saint-Germain.');
    await settle();
    expect(searchOdds.mock.calls).toEqual([['paris saint germain']]);
  });

  it('forgets a trigger that got no subject in time', async () => {
    let clock = 0;
    const searchOdds = vi.fn<Search>(() => Promise.resolve(psgMatch));
    const { app, stt } = oddsApp(searchOdds, { now: () => clock });
    await app.start();
    stt.say('what are the odds on');
    clock += ODDS_PENDING_MS + 1;
    stt.say('lunch was great');
    stt.say('really great');
    await settle();
    expect(searchOdds).not.toHaveBeenCalled();
  });

  it('does not take another question for the subject of a pending one', async () => {
    const searchOdds = vi.fn<Search>(() => Promise.resolve(psgMatch));
    const { app, stt } = oddsApp(searchOdds);
    await app.start();
    stt.say('What are the odds on');
    stt.say('what are the odds on it');
    stt.say('really');
    await settle();
    expect(searchOdds).not.toHaveBeenCalled();
  });

  it('drops an answer that arrives after a newer card', async () => {
    let release: (odds: MarketOdds) => void = () => {};
    const slow = () => new Promise<MarketOdds | null>((resolve) => (release = resolve));
    const { app, stt, screens } = oddsApp(slow);
    await app.start();
    stt.say('odds on PSG');
    stt.say('solana');
    await settle();
    release(psgMatch);
    await settle();
    expect(screens.at(-1)).toContain('SOL  Solana');
  });

  it('drops an answer that arrives after a price alert', async () => {
    let release: (odds: MarketOdds) => void = () => {};
    const slow = () => new Promise<MarketOdds | null>((resolve) => (release = resolve));
    const { app, stt, screens } = oddsApp(slow);
    await app.start();
    stt.say('odds on PSG');
    app.showAlert({
      pair: 'SOLUSDT',
      symbol: 'SOL',
      name: 'Solana',
      base: 100,
      price: 103.5,
      movePercent: 3.5,
    });
    release(psgMatch);
    await settle();
    expect(screens.at(-1)).toContain('price alert');
  });

  it('closes on a gesture or by itself, and gives way to a new card', async () => {
    const { app, stt, screens, pending } = oddsApp(() => Promise.resolve(psgMatch));
    await app.start();
    stt.say('odds on PSG');
    await settle();
    app.handleGesture('tap');
    const afterTap = screens.at(-1);
    stt.say('odds on PSG');
    await settle();
    pending.at(-1)?.();
    const afterTimeout = screens.at(-1);
    stt.say('odds on PSG');
    await settle();
    stt.say('solana');
    await settle();
    expect([afterTap, afterTimeout, screens.at(-1)]).toEqual([
      idle,
      idle,
      expect.stringContaining('SOL  Solana'),
    ]);
  });

  it('ignores an answer that a newer question replaced', async () => {
    let releaseFirst: (odds: MarketOdds) => void = () => {};
    const searchOdds = vi
      .fn<Search>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(null);
    const { app, stt, screens } = oddsApp(searchOdds);
    await app.start();
    stt.say('odds on PSG');
    stt.say('odds on zzzz');
    await settle();
    releaseFirst(psgMatch);
    await settle();
    expect(screens.at(-1)).toContain('No open market for\n"zzzz"');
  });

  it('reports a failed search as a warning and shows nothing', async () => {
    const { app, stt, screens, warnings } = oddsApp(() => Promise.reject(new Error('down')));
    await app.start();
    stt.say('odds on PSG');
    await settle();
    expect([warnings, screens.at(-1)]).toEqual([['down'], idle]);
  });
});

describe('createHeadsUp price alert', () => {
  const hit = {
    pair: 'SOLUSDT',
    symbol: 'SOL',
    name: 'Solana',
    base: 100,
    price: 103.5,
    movePercent: 3.5,
  };

  it('shows a triggered alert until the next gesture, then the card again', async () => {
    const screens: string[] = [];
    const stt = createScriptedStt();
    const app = createHeadsUp({
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt,
      matcher: createMatcher(assets),
      api: { ...noOrders, getQuote: () => Promise.resolve({ price: 187.4, changePercent: 6.2 }) },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
    });
    await app.start();
    stt.say('solana');
    await settle();
    app.showAlert(hit);
    const shown = screens.at(-1);
    app.handleGesture('tap');
    expect([shown, screens.at(-1)]).toEqual([
      'price alert\nSOL  Solana\n+3.50% since the alert\n100.00 -> 103.50 USD\ntap: close',
      expect.stringContaining('SOL  Solana\n187.40 USD'),
    ]);
  });
  it('closes the alert by itself and when a new card arrives', async () => {
    const screens: string[] = [];
    const pending: (() => void)[] = [];
    const stt = createScriptedStt();
    const app = createHeadsUp({
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt,
      matcher: createMatcher(assets),
      api: { ...noOrders, getQuote: () => Promise.resolve({ price: 187.4, changePercent: 6.2 }) },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: {
        setTimeout: (run) => pending.push(run),
        clearTimeout: () => {},
      },
    });
    await app.start();
    app.showAlert(hit);
    pending.at(-1)?.();
    const afterTimeout = screens.at(-1);
    app.showAlert(hit);
    stt.say('bitcoin');
    await settle();
    expect([afterTimeout?.startsWith('price alert'), screens.at(-1)]).toEqual([
      false,
      expect.stringContaining('BTC  Bitcoin'),
    ]);
  });
});

describe('createHeadsUp', () => {
  let screens: string[];
  let stt: ScriptedStt;
  let getQuote: ReturnType<typeof vi.fn<(pair: string) => Promise<QuoteView>>>;
  let mic: boolean[];
  let micResult: boolean;
  let app: HeadsUp;

  const last = () => screens.at(-1) ?? '';

  beforeEach(async () => {
    screens = [];
    mic = [];
    micResult = true;
    stt = createScriptedStt();
    getQuote = vi.fn((_pair: string) => Promise.resolve({ price: 187.4, changePercent: 6.2 }));
    let ids = 0;
    app = createHeadsUp({
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt,
      matcher: createMatcher(assets),
      api: { getQuote, ...noOrders },
      orderUsd: 50,
      setMic: (on) => {
        mic.push(on);
        return Promise.resolve(micResult);
      },
      timers: noTimers,
      newId: () => `c${++ids}`,
    });
    await app.start();
  });

  it('opens the mic and shows the idle screen on start', () => {
    expect(mic).toEqual([true]);
    expect(last()).toContain('Listening for assets');
  });

  it('shows a card with its price when an asset is said', async () => {
    stt.say('have you seen solana today');
    await settle();
    expect(last()).toContain('SOL  Solana');
    expect(last()).toContain('187.40 USD\n+6.20%  24h');
    expect(getQuote).toHaveBeenCalledWith('SOLUSDT');
  });

  it('shows the loading state before the price arrives', () => {
    stt.say('solana');
    expect(last()).toContain('loading price...');
  });

  it('shows an error line when the quote fails', async () => {
    getQuote.mockRejectedValueOnce(new Error('down'));
    stt.say('solana');
    await settle();
    expect(last()).toContain('price unavailable');
  });

  it('needs two agreeing interim results before showing a card', async () => {
    let handlers: SttHandlers | null = null;
    const interimApp = createHeadsUp({
      display: { show: () => {} },
      stt: {
        start: (h) => {
          handlers = h;
          return Promise.resolve();
        },
        sendPcm: () => {},
        stop: () => {},
      },
      matcher: createMatcher(assets),
      api: { getQuote, ...noOrders },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
    });
    await interimApp.start();
    const emit = (text: string) =>
      (handlers as SttHandlers | null)?.onSegment({ text, isFinal: false });
    emit('solana');
    const afterOne = interimApp.cards.current();
    emit('solana is');
    expect([afterOne, interimApp.cards.current()?.symbol]).toEqual([null, 'SOL']);
  });

  it('browses history with swipes and returns to live', async () => {
    stt.say('solana');
    await settle();
    app.cards.dismiss();
    stt.say('bitcoin');
    await settle();
    app.handleGesture('swipe-down');
    app.handleGesture('swipe-down');
    expect(last()).toContain('2/2');
    expect(last()).toContain('SOL  Solana');
    app.handleGesture('swipe-up');
    app.handleGesture('swipe-up');
    expect(last()).not.toContain('/2');
  });

  it('toggles listening with a long press', async () => {
    app.handleGesture('long-press');
    await settle();
    expect(mic).toEqual([true, false]);
    expect(last()).toContain('mic off');
  });
});

describe('createHeadsUp lifecycle', () => {
  function rawApp(
    options: {
      micResults?: boolean[];
      quote?: () => Promise<QuoteView>;
      placeOrder?: (request: OrderRequest) => Promise<OrderResult>;
      getWhy?: () => Promise<WhyResult>;
    } = {},
  ) {
    let handlers: SttHandlers | null = null;
    const screens: string[] = [];
    const errors: string[] = [];
    const pcm: Uint8Array[] = [];
    const micResults = [...(options.micResults ?? [])];
    const pending: { run: () => void; ms: number }[] = [];
    const timers: CardTimers = {
      setTimeout: (run, ms) => pending.push({ run, ms }),
      clearTimeout: () => {},
    };
    const app = createHeadsUp({
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt: {
        start: (h) => {
          handlers = h;
          return Promise.resolve();
        },
        sendPcm: (chunk) => pcm.push(chunk),
        stop: () => {},
      },
      matcher: createMatcher(assets),
      api: {
        getQuote: options.quote ?? (() => Promise.resolve({ price: 1, changePercent: 1 })),
        getWhy: options.getWhy ?? noOrders.getWhy,
        placeOrder: options.placeOrder ?? noOrders.placeOrder,
        pollOrder: noOrders.pollOrder,
        getPosition: noOrders.getPosition,
      },
      orderUsd: 50,
      setMic: () => Promise.resolve(micResults.shift() ?? true),
      onError: (err) => errors.push(err.message),
      timers,
    });
    const emit = (text: string, isFinal = false) =>
      (handlers as SttHandlers | null)?.onSegment({ text, isFinal });
    return { app, emit, screens, errors, pcm };
  }

  it('does not confirm an asset when the interim results in between disagree', async () => {
    const { app, emit } = rawApp();
    await app.start();
    emit('solana');
    emit('so a lot');
    emit('solana');
    expect(app.cards.current()).toBeNull();
  });

  it('forgets interim results when listening is toggled', async () => {
    const { app, emit } = rawApp();
    await app.start();
    emit('solana');
    app.handleGesture('long-press');
    await settle();
    app.handleGesture('long-press');
    await settle();
    emit('solana');
    expect(app.cards.current()).toBeNull();
  });

  it('ignores audio and transcripts while paused', async () => {
    const { app, emit, pcm } = rawApp();
    await app.start();
    app.handleGesture('long-press');
    await settle();
    app.sendPcm(new Uint8Array([1]));
    emit('solana', true);
    expect([pcm.length, app.cards.current()]).toEqual([0, null]);
  });

  it('keeps listening and reports an error when the mic refuses to turn off', async () => {
    const { app, errors, screens } = rawApp({ micResults: [true, false] });
    await app.start();
    app.handleGesture('long-press');
    await settle();
    expect(app.isListening()).toBe(true);
    expect(errors).toEqual(['microphone refused to turn off']);
    expect(screens.at(-1)).toContain('mic on');
  });

  it('does not start listening when the mic refuses to turn on', async () => {
    const { app } = rawApp({ micResults: [false] });
    await app.start();
    expect(app.isListening()).toBe(false);
  });

  it('turns the mic back off when stop lands while it was turning on', async () => {
    let resolveMic: (ok: boolean) => void = () => {};
    const calls: boolean[] = [];
    const app = createHeadsUp({
      display: { show: () => {} },
      stt: { start: () => Promise.resolve(), sendPcm: () => {}, stop: () => {} },
      matcher: createMatcher(assets),
      api: { getQuote: () => Promise.resolve({ price: 1, changePercent: 1 }), ...noOrders },
      orderUsd: 50,
      setMic: (on) => {
        calls.push(on);
        return on ? new Promise((resolve) => (resolveMic = resolve)) : Promise.resolve(true);
      },
      timers: noTimers,
    });
    const started = app.start();
    await settle();
    app.stop();
    resolveMic(true);
    await started;
    expect([calls, app.isListening()]).toEqual([[true, false], false]);
  });

  it('renders nothing and ignores input after stop', async () => {
    let resolveQuote: (q: QuoteView) => void = () => {};
    const { app, emit, screens, pcm } = rawApp({
      quote: () => new Promise((resolve) => (resolveQuote = resolve)),
    });
    await app.start();
    emit('solana', true);
    const before = screens.length;
    app.stop();
    resolveQuote({ price: 1, changePercent: 1 });
    await settle();
    emit('bitcoin', true);
    app.sendPcm(new Uint8Array([1]));
    app.handleGesture('swipe-down');
    expect([screens.length, pcm.length]).toEqual([before, 0]);
  });

  it('shows a late quote only for the card it belongs to', async () => {
    const resolvers: ((q: QuoteView) => void)[] = [];
    const { app, emit, screens } = rawApp({
      quote: () => new Promise((resolve) => resolvers.push(resolve)),
    });
    await app.start();
    emit('solana', true);
    app.cards.dismiss();
    emit('bitcoin', true);
    resolvers[0]?.({ price: 74.12, changePercent: 1 });
    await settle();
    expect(screens.at(-1)).toContain('BTC');
    expect(screens.at(-1)).toContain('loading price...');
  });
});

describe('createHeadsUp orders', () => {
  const fill = { pair: 'SOLUSDT', qty: 0.25, avgPrice: 200, quoteSpent: 50, partial: false };

  async function appWithCard(
    placeOrder: (r: OrderRequest) => Promise<OrderResult>,
    getPosition: (pair: string) => Promise<Holding | null> = noOrders.getPosition,
    onOrderFilled?: NonNullable<Parameters<typeof createHeadsUp>[0]['onOrderFilled']>,
  ) {
    const screens: string[] = [];
    const requests: OrderRequest[] = [];
    const stt = createScriptedStt();
    const app = createHeadsUp({
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt,
      matcher: createMatcher(assets),
      api: {
        getQuote: () => Promise.resolve({ price: 187.4, changePercent: 6.2 }),
        placeOrder: (request) => {
          requests.push(request);
          return placeOrder(request);
        },
        pollOrder: noOrders.pollOrder,
        getWhy: noOrders.getWhy,
        getPosition,
      },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
      newId: () => 'card1',
      ...(onOrderFilled ? { onOrderFilled } : {}),
    });
    await app.start();
    stt.say('solana');
    await settle();
    return { app, screens, requests };
  }

  it('shows the testnet position and PnL at the current price', async () => {
    const { screens } = await appWithCard(noOrders.placeOrder, () =>
      Promise.resolve({ qty: 0.25, avgPrice: 180 }),
    );
    expect(screens.at(-1)).toContain('PnL +1.85 USD   held 0.25 SOL');
  });

  it('keeps the newest position when an older answer arrives late', async () => {
    let answerFirst: (holding: Holding | null) => void = () => {};
    let calls = 0;
    const { app, screens } = await appWithCard(
      () => Promise.resolve({ status: 'filled', fill }),
      () => {
        calls++;
        if (calls === 1) return new Promise((resolve) => (answerFirst = resolve));
        return Promise.resolve({ qty: 0.25, avgPrice: 180 });
      },
    );
    app.handleGesture('tap');
    app.handleGesture('tap');
    await settle();
    app.handleGesture('tap');
    answerFirst(null);
    await settle();
    expect(screens.at(-1)).toContain('PnL +1.85 USD   held 0.25 SOL');
  });

  it('refreshes the position after a fill', async () => {
    const positions: string[] = [];
    const { app } = await appWithCard(
      () => Promise.resolve({ status: 'filled', fill }),
      (pair) => {
        positions.push(pair);
        return Promise.resolve(null);
      },
    );
    app.handleGesture('tap');
    app.handleGesture('tap');
    await settle();
    expect(positions).toEqual(['SOLUSDT', 'SOLUSDT']);
  });

  it('shows the buy hint on a live card', async () => {
    const { screens } = await appWithCard(noOrders.placeOrder);
    expect(screens.at(-1)).toContain('tap: buy $50 (testnet)');
  });

  it('names the Hyperliquid perp on the hint once that venue is chosen', async () => {
    const { app, screens } = await appWithCard(noOrders.placeOrder);
    app.setVenue('hyperliquid');
    expect(screens.at(-1)).toContain('tap: long $50 perp (Hyperliquid testnet)');
  });

  it('uses a changed amount on the hint and the next order', async () => {
    const { app, screens, requests } = await appWithCard(() =>
      Promise.resolve({ status: 'filled', fill }),
    );
    app.setOrderUsd(100);
    expect(screens.at(-1)).toContain('tap: buy $100 (testnet)');
    app.handleGesture('tap');
    app.handleGesture('tap');
    await settle();
    expect(requests[0]?.quoteUsd).toBe(100);
  });

  it('keeps the amount of an open confirm screen when the setting changes', async () => {
    const { app, screens } = await appWithCard(noOrders.placeOrder);
    app.handleGesture('tap');
    app.setOrderUsd(100);
    expect(screens.at(-1)).toContain('Buy $50 SOL\non Binance testnet?');
  });

  it('confirms, then places one testnet order for the shown card', async () => {
    const { app, screens, requests } = await appWithCard(() =>
      Promise.resolve({ status: 'filled', fill }),
    );
    app.handleGesture('tap');
    expect(screens.at(-1)).toContain('Buy $50 SOL\non Binance testnet?');
    app.handleGesture('tap');
    await settle();
    expect(requests).toEqual([
      { cardId: 'card1', attempt: 1, pair: 'SOLUSDT', quoteUsd: 50, venue: 'binance' },
    ]);
    expect(screens.at(-1)).toContain('Filled 0.25 SOL');
  });

  it('announces a new confirmed fill once to the phone', async () => {
    const onOrderFilled = vi.fn();
    const { app } = await appWithCard(
      () => Promise.resolve({ status: 'filled', fill }),
      noOrders.getPosition,
      onOrderFilled,
    );
    app.setVenue('hyperliquid');
    app.handleGesture('tap');
    expect(onOrderFilled).not.toHaveBeenCalled();
    app.handleGesture('tap');
    await settle();
    app.handleGesture('tap');
    app.handleGesture('tap');
    expect(onOrderFilled.mock.calls).toEqual([[fill, 'hyperliquid', 'SOL']]);
  });

  it('cancels the confirm screen with a long press and keeps the card', async () => {
    const { app, screens, requests } = await appWithCard(noOrders.placeOrder);
    app.handleGesture('tap');
    app.handleGesture('long-press');
    expect(requests).toEqual([]);
    expect(screens.at(-1)).toContain('SOL  Solana');
  });

  it('keeps the confirm screen open when the long press release arrives', async () => {
    const { app, screens } = await appWithCard(noOrders.placeOrder);
    app.handleGesture('tap');
    app.handleGesture('long-press-release');
    expect(screens.at(-1)).toContain('on Binance testnet?');
  });

  it('lowers the amount with a swipe down', async () => {
    const { app, screens } = await appWithCard(noOrders.placeOrder);
    app.handleGesture('tap');
    app.handleGesture('swipe-down');
    expect(screens.at(-1)).toContain('Buy $25 SOL');
  });

  it('changes the amount with a swipe on the confirm screen', async () => {
    const { app, screens } = await appWithCard(noOrders.placeOrder);
    app.handleGesture('tap');
    app.handleGesture('swipe-up');
    expect(screens.at(-1)).toContain('Buy $100 SOL');
  });

  it('does not order from a history card', async () => {
    const { app, requests } = await appWithCard(noOrders.placeOrder);
    app.handleGesture('swipe-down');
    app.handleGesture('tap');
    app.handleGesture('tap');
    expect(requests).toEqual([]);
  });
});

describe('createHeadsUp why line', () => {
  it('shows the explanation once the quote is known', async () => {
    const screens: string[] = [];
    const calls: unknown[] = [];
    const stt = createScriptedStt();
    const app = createHeadsUp({
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt,
      matcher: createMatcher(assets),
      api: {
        ...noOrders,
        getQuote: () => Promise.resolve({ price: 187.4, changePercent: 6.2 }),
        getWhy: (request) => {
          calls.push(request);
          return Promise.resolve({ reason: 'Record ETF inflows', kind: 'news' });
        },
      },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
    });
    await app.start();
    stt.say('solana');
    await settle();
    expect(calls).toEqual([{ symbol: 'SOL', name: 'Solana', kind: 'crypto', changePercent: 6.2 }]);
    expect(screens.at(-1)).toContain('Record ETF inflows');
  });

  it('labels a flat move', async () => {
    const { app, emit, screens } = (() => {
      const shown: string[] = [];
      const scripted = createScriptedStt();
      const instance = createHeadsUp({
        display: { show: (screen) => shown.push(screenText(screen)) },
        stt: scripted,
        matcher: createMatcher(assets),
        api: { ...noOrders, getQuote: () => Promise.resolve({ price: 1, changePercent: 0.2 }) },
        orderUsd: 50,
        setMic: () => Promise.resolve(true),
        timers: noTimers,
      });
      return { app: instance, emit: (t: string) => scripted.say(t), screens: shown };
    })();
    await app.start();
    emit('bitcoin');
    await settle();
    expect(screens.at(-1)).toContain('flat over 24h');
  });
});

describe('createHeadsUp listening modes', () => {
  function modeApp(mode: 'continuous' | 'on-demand') {
    const pending = new Map<number, { at: number; run: () => void }>();
    let next = 1;
    let clock = 0;
    const timers: CardTimers = {
      setTimeout: (run, ms) => {
        pending.set(next, { at: clock + ms, run });
        return next++;
      },
      clearTimeout: (handle) => pending.delete(handle as number),
    };
    const advance = (ms: number) => {
      clock += ms;
      for (const [handle, t] of [...pending]) {
        if (t.at <= clock) {
          pending.delete(handle);
          t.run();
        }
      }
    };
    const mic: boolean[] = [];
    const screens: string[] = [];
    const app = createHeadsUp({
      mode,
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt: { start: () => Promise.resolve(), sendPcm: () => {}, stop: () => {} },
      matcher: createMatcher(assets),
      api: { ...noOrders, getQuote: () => Promise.resolve({ price: 1, changePercent: 1 }) },
      orderUsd: 50,
      setMic: (on) => {
        mic.push(on);
        return Promise.resolve(true);
      },
      timers,
    });
    return { app, mic, screens, advance };
  }

  it('starts with the mic closed in on-demand mode', async () => {
    const { app, mic, screens } = modeApp('on-demand');
    await app.start();
    expect([mic, app.isListening()]).toEqual([[], false]);
    expect(screens.at(-1)).toContain('Long press to listen for 10 s');
  });

  it('opens a 10 s listening window on long press', async () => {
    const { app, mic, advance } = modeApp('on-demand');
    await app.start();
    app.handleGesture('long-press');
    await settle();
    expect(app.isListening()).toBe(true);
    advance(LISTEN_WINDOW_MS);
    await settle();
    expect([mic, app.isListening()]).toEqual([[true, false], false]);
  });

  it('closes the window early on a second long press', async () => {
    const { app, mic, advance } = modeApp('on-demand');
    await app.start();
    app.handleGesture('long-press');
    await settle();
    app.handleGesture('long-press');
    await settle();
    advance(LISTEN_WINDOW_MS);
    await settle();
    expect(mic).toEqual([true, false]);
  });

  it('switches modes at runtime', async () => {
    const { app, mic } = modeApp('continuous');
    await app.start();
    app.setMode('on-demand');
    await settle();
    app.setMode('continuous');
    await settle();
    expect([mic, app.isListening()]).toEqual([[true, false, true], true]);
  });
});

describe('createHeadsUp mode races', () => {
  it('applies a mode change made while the mic was still opening', async () => {
    const resolvers: ((ok: boolean) => void)[] = [];
    const calls: boolean[] = [];
    const changes: boolean[] = [];
    const app = createHeadsUp({
      display: { show: () => {} },
      stt: { start: () => Promise.resolve(), sendPcm: () => {}, stop: () => {} },
      matcher: createMatcher(assets),
      api: { ...noOrders, getQuote: () => Promise.resolve({ price: 1, changePercent: 1 }) },
      orderUsd: 50,
      setMic: (on) => {
        calls.push(on);
        return new Promise((resolve) => resolvers.push(resolve));
      },
      onListeningChange: (on) => changes.push(on),
      timers: noTimers,
    });
    const started = app.start();
    await settle();
    app.setMode('on-demand');
    resolvers.shift()?.(true);
    await settle();
    resolvers.shift()?.(true);
    await started;
    await settle();
    expect([calls, app.isListening(), changes]).toEqual([[true, false], false, [true, false]]);
  });

  it('reports the paused state at start in on-demand mode', async () => {
    const changes: boolean[] = [];
    const app = createHeadsUp({
      mode: 'on-demand',
      display: { show: () => {} },
      stt: { start: () => Promise.resolve(), sendPcm: () => {}, stop: () => {} },
      matcher: createMatcher(assets),
      api: { ...noOrders, getQuote: () => Promise.resolve({ price: 1, changePercent: 1 }) },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      onListeningChange: (on) => changes.push(on),
      timers: noTimers,
    });
    await app.start();
    expect(changes).toEqual([false]);
  });
});

describe('createHeadsUp latency wiring', () => {
  function trackedApp(quote: () => Promise<QuoteView>) {
    const calls: string[] = [];
    let clock = 100;
    const stt = createScriptedStt();
    const app = createHeadsUp({
      display: { show: () => {} },
      stt,
      matcher: createMatcher(assets),
      api: { ...noOrders, getQuote: quote },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
      newId: (() => {
        let n = 0;
        return () => `c${++n}`;
      })(),
      latency: {
        now: () => clock++,
        shown: (id, segmentAt) =>
          calls.push(`shown ${id} ${segmentAt === null ? 'queued' : 'live'}`),
        reached: (stage, id) => calls.push(`${stage} ${id}`),
        measured: (stage, ms) => calls.push(`${stage} ${ms}`),
        abandon: (id) => calls.push(`abandon ${id}`),
        summary: () => ({
          audioToInterim: null,
          audioToFinal: null,
          segmentToCard: null,
          cardToPrice: null,
          cardToWhy: null,
        }),
      },
    });
    return { app, stt, calls };
  }

  it('times a card shown by the current segment and its later stages', async () => {
    const { app, stt, calls } = trackedApp(() => Promise.resolve({ price: 1, changePercent: 3 }));
    await app.start();
    stt.say('solana');
    await settle();
    expect(calls).toEqual(['shown c1 live', 'cardToPrice c1', 'cardToWhy c1']);
  });

  it('does not time a card that waited in the queue', async () => {
    const { app, stt, calls } = trackedApp(() => Promise.resolve({ price: 1, changePercent: 3 }));
    await app.start();
    stt.say('solana and bitcoin');
    await settle();
    app.cards.dismiss();
    await settle();
    expect(calls.filter((c) => c.startsWith('shown'))).toEqual([
      'shown c1 live',
      'shown c2 queued',
    ]);
  });

  it('measures speech-to-text delay from the audio end of each segment', async () => {
    let handlers: SttHandlers | null = null;
    const calls: string[] = [];
    const app = createHeadsUp({
      display: { show: () => {} },
      stt: {
        start: (h) => {
          handlers = h;
          return Promise.resolve();
        },
        sendPcm: () => {},
        stop: () => {},
      },
      matcher: createMatcher(assets),
      api: { ...noOrders, getQuote: () => new Promise(() => {}) },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
      latency: {
        now: () => 1_000,
        shown: () => {},
        reached: () => {},
        measured: (stage, ms) => calls.push(`${stage} ${ms}`),
        abandon: () => {},
        summary: () => ({
          audioToInterim: null,
          audioToFinal: null,
          segmentToCard: null,
          cardToPrice: null,
          cardToWhy: null,
        }),
      },
    });
    await app.start();
    const h = handlers as SttHandlers | null;
    h?.onSegment({ text: 'so', isFinal: false, audioEndAt: 700 });
    h?.onSegment({ text: 'so what', isFinal: true, audioEndAt: 400 });
    h?.onSegment({ text: 'typed', isFinal: true });
    expect(calls).toEqual(['audioToInterim 300', 'audioToFinal 600']);
  });

  it('releases a card whose price failed', async () => {
    const { app, stt, calls } = trackedApp(() => Promise.reject(new Error('down')));
    await app.start();
    stt.say('solana');
    await settle();
    expect(calls).toContain('abandon c1');
  });
});

describe('createHeadsUp chart', () => {
  async function chartedApp(spark?: number[], pending = false) {
    const charts: (string | null)[] = [];
    const stt = createScriptedStt();
    const app = createHeadsUp({
      display: { show: () => {} },
      chart: {
        show: (candles) => charts.push(candles ? candles.map((c) => c[3]).join(',') : null),
      },
      stt,
      matcher: createMatcher(assets),
      api: {
        ...noOrders,
        getQuote: () =>
          pending
            ? new Promise(() => {})
            : Promise.resolve({
                price: 2,
                changePercent: 1,
                ...(spark ? { candles: spark.map((v): Candle => [v, v, v, v]) } : {}),
              }),
      },
      orderUsd: 50,
      setMic: () => Promise.resolve(true),
      timers: noTimers,
      newId: () => 'card1',
    });
    await app.start();
    stt.say('solana');
    await settle();
    return { app, charts };
  }

  it('draws the 24 h candles of the shown card', async () => {
    const { charts } = await chartedApp([1, 2]);
    expect(charts.at(-1)).toBe('1,2');
  });

  it('keeps the chart area blank while the price loads', async () => {
    const { app, charts } = await chartedApp([1, 2], true);
    expect([
      app.cards.current()?.symbol,
      charts.length > 1,
      charts.every((c) => c === null),
    ]).toEqual(['SOL', true, true]);
  });

  it('clears the chart when the app stops', async () => {
    const { app, charts } = await chartedApp([1, 2]);
    app.stop();
    expect(charts.at(-1)).toBeNull();
  });

  it('clears the chart for the order confirm screen', async () => {
    const { app, charts } = await chartedApp([1, 2]);
    app.handleGesture('tap');
    expect(charts.at(-1)).toBeNull();
  });

  it('shows no chart without closes', async () => {
    const { charts } = await chartedApp();
    expect(charts.every((c) => c === null)).toBe(true);
  });
});

describe('createHeadsUp listening notice', () => {
  function noticeApp() {
    const screens: string[] = [];
    const mic: boolean[] = [];
    let sttStarts = 0;
    let accept: () => void = () => {};
    const app = createHeadsUp({
      display: { show: (screen) => screens.push(screenText(screen)) },
      stt: {
        start: () => {
          sttStarts++;
          return Promise.resolve();
        },
        sendPcm: () => {},
        stop: () => {},
      },
      matcher: createMatcher(assets),
      api: { getQuote: () => Promise.resolve({ price: 1, changePercent: 1 }), ...noOrders },
      orderUsd: 50,
      setMic: (on) => {
        mic.push(on);
        return Promise.resolve(true);
      },
      confirmListening: () => new Promise<void>((resolve) => (accept = resolve)),
      timers: noTimers,
    });
    return { app, screens, mic, sttStarts: () => sttStarts, accept: () => accept() };
  }

  it('starts neither speech-to-text nor the microphone before the notice is accepted', async () => {
    const { app, mic, sttStarts } = noticeApp();
    void app.start();
    await settle();
    expect([sttStarts(), mic]).toEqual([0, []]);
  });

  it('points to the phone on the glasses and ignores gestures while it waits', async () => {
    const { app, screens, mic } = noticeApp();
    void app.start();
    await settle();
    app.handleGesture('long-press');
    await settle();
    expect([screens.at(-1), mic]).toEqual([expect.stringContaining('on your phone'), []]);
  });

  it('starts listening once the notice is accepted', async () => {
    const { app, screens, mic, sttStarts, accept } = noticeApp();
    const started = app.start();
    await settle();
    accept();
    await started;
    expect([sttStarts(), mic, screens.at(-1)]).toEqual([
      1,
      [true],
      expect.stringContaining('Listening for assets'),
    ]);
  });

  it('starts nothing when the app is closed before the notice is accepted', async () => {
    const { app, mic, sttStarts, accept } = noticeApp();
    const started = app.start();
    await settle();
    app.stop();
    accept();
    await started;
    expect([sttStarts(), mic]).toEqual([0, []]);
  });
});
