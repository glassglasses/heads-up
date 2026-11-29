import type { Detection, Matcher } from '@heads-up/detector';
import { formatAlert } from '../alerts/format.ts';
import type { AlertHit } from '../alerts/watcher.ts';
import type { Api, OrderFill } from '../api.ts';
import {
  CARD_VISIBLE_MS,
  createCardController,
  type Card,
  type CardController,
  type CardTimers,
} from '../cards/controller.ts';
import {
  formatCard,
  formatIdle,
  formatListeningNotice,
  type Holding,
  type Odds,
  type QuoteState,
  type QuoteView,
} from '../cards/format.ts';
import { createHistoryCursor } from '../cards/history-cursor.ts';
import type { Candle } from '../chart/candles.ts';
import type { ChartSink } from '../chart/glasses-chart.ts';
import { DEFAULT_VENUE, ORDER_AMOUNTS, type Venue } from '../config.ts';
import type { Gesture } from '../input.ts';
import type { LatencyTracker } from '../latency.ts';
import { formatMarketOdds, formatOddsMiss, type MarketOdds } from '../odds/format.ts';
import { parseOddsAsk, subjectFrom } from '../odds/subject.ts';
import { createOrderFlow, type OrderView } from '../order/flow.ts';
import { formatOrder } from '../order/format.ts';
import type { Screen } from '../screen.ts';
import type { SttProvider, TranscriptSegment } from '../stt/provider.ts';

export type ListeningMode = 'continuous' | 'on-demand';
export const LISTEN_WINDOW_MS = 10_000;

export interface HeadsUpDeps {
  display: { show(screen: Screen): void };
  chart?: ChartSink<readonly Candle[]>;
  mode?: ListeningMode;
  stt: SttProvider;
  matcher: Matcher;
  api: Pick<Api, 'getQuote' | 'getWhy' | 'placeOrder' | 'pollOrder' | 'getPosition'> &
    Partial<Pick<Api, 'getOdds' | 'searchOdds'>>;
  orderUsd: number;
  venue?: Venue;
  setMic(on: boolean): Promise<boolean>;
  /** Resolves once the wearer accepts the listening notice; nothing is started before that. */
  confirmListening?(): Promise<void>;
  onListeningChange?(listening: boolean): void;
  onTranscript?(segment: TranscriptSegment): void;
  /** Called with the card history, newest first, whenever a new card appears. */
  onHistory?(cards: readonly Card[]): void;
  /** A card's quote for the phone, `null` when it failed; errors it throws never reach the glasses. */
  onQuote?(cardId: string, quote: QuoteView | null): void;
  /** Called once when a new order reaches a known fill, including after polling. */
  onOrderFilled?(fill: OrderFill, venue: Venue, symbol: string): void;
  onError?(error: Error): void;
  onWarning?(error: Error): void;
  latency?: LatencyTracker;
  now?: () => number;
  /** IANA zone for kick-off times; the device zone when omitted. */
  timeZone?: string;
  timers?: CardTimers;
  newId?: () => string;
}

export interface HeadsUp {
  start(): Promise<void>;
  stop(): void;
  sendPcm(chunk: Uint8Array): void;
  handleGesture(gesture: Gesture): void;
  isListening(): boolean;
  setMode(mode: ListeningMode): void;
  /** Amount for the next confirm screen; an open confirm keeps the amount it shows. */
  setOrderUsd(usd: number): void;
  /** Shows a price alert for a few seconds or until a gesture or a new card; orders win. */
  showAlert(hit: AlertHit): void;
  setVenue(venue: Venue): void;
  cards: CardController;
}

export const ALERT_SHOW_MS = 8_000;
export const ODDS_SHOW_MS = CARD_VISIBLE_MS;
export const ODDS_MISS_SHOW_MS = 4_000;
/** How long an "odds on" said without its subject waits for the next segment. */
export const ODDS_PENDING_MS = 5_000;

type Overlay =
  | { kind: 'alert'; hit: AlertHit }
  | { kind: 'odds'; odds: MarketOdds }
  | { kind: 'no-odds'; subject: string };

const asError = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));

const browserTimers: CardTimers = {
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createHeadsUp(deps: HeadsUpDeps): HeadsUp {
  const quotes = new Map<string, QuoteState>();
  const whys = new Map<string, string>();
  const odds = new Map<string, Odds>();
  const holdings = new Map<string, Holding>();
  const positionRequests = new Map<string, number>();
  const cursor = createHistoryCursor();
  let previousInterim = new Set<string>();
  let listening = false;
  let toggling = false;
  let stopped = false;
  let mode: ListeningMode = deps.mode ?? 'continuous';
  let windowTimer: unknown = null;
  let wanted = false;
  let started = false;
  let awaitingNotice = false;
  let reported = false;
  // Set only while the current transcript segment is offering cards, so queued cards are not timed.
  let segmentAt: number | null = null;
  const timers = deps.timers ?? browserTimers;
  let orderView: OrderView | null = null;
  let overlay: Overlay | null = null;
  let overlayTimer: unknown = null;
  const clearOverlay = () => {
    if (overlayTimer !== null) timers.clearTimeout(overlayTimer);
    overlayTimer = null;
    overlay = null;
  };
  const overlayScreen = (shown: Overlay): Screen => {
    if (shown.kind === 'alert') return formatAlert(shown.hit);
    if (shown.kind === 'no-odds') return formatOddsMiss(shown.subject, listening);
    return formatMarketOdds(shown.odds, {
      listening,
      ...(deps.timeZone ? { timeZone: deps.timeZone } : {}),
    });
  };
  const showOverlay = (next: Overlay, ms: number) => {
    clearOverlay();
    overlay = next;
    overlayTimer = timers.setTimeout(() => {
      overlayTimer = null;
      overlay = null;
      render();
    }, ms);
    render();
  };
  const clock = deps.now ?? (() => Date.now());
  let oddsPendingAt: number | null = null;
  let oddsRequest = 0;
  // A card or an alert shown after the question must not be covered by a late answer.
  const dropOddsAnswers = () => {
    oddsRequest += 1;
  };
  let orderUsd = deps.orderUsd;
  let venue: Venue = deps.venue ?? DEFAULT_VENUE;

  const render = () => {
    if (stopped) return;
    if (awaitingNotice) {
      deps.display.show(formatListeningNotice());
      return;
    }
    if (orderView) {
      // An order screen replaces the overlay for good, so it cannot come back and eat a tap later.
      clearOverlay();
      deps.chart?.show(null);
      deps.display.show(formatOrder(orderView));
      return;
    }
    if (overlay) {
      deps.chart?.show(overlay.kind === 'odds' ? (overlay.odds.chart?.candles ?? null) : null);
      deps.display.show(overlayScreen(overlay));
      return;
    }
    const history = cards.history();
    const index = cursor.position(history.length);
    const card = index === null ? cards.current() : history[index];
    if (!card) {
      deps.chart?.show(null);
      deps.display.show(formatIdle(listening, mode));
      return;
    }
    const quote = quotes.get(card.id);
    deps.chart?.show(quote?.status === 'ready' ? (quote.quote.candles ?? null) : null);
    deps.display.show(
      formatCard({
        asset: card,
        quote: quotes.get(card.id) ?? { status: 'loading' },
        listening,
        ...whyOf(card.id),
        ...oddsOf(card.id),
        ...holdingOf(card.id),
        ...(index === null
          ? {
              hint:
                venue === 'hyperliquid'
                  ? 'tap: long $' + String(orderUsd) + ' perp (Hyperliquid testnet)'
                  : 'tap: buy $' + String(orderUsd) + ' (testnet)',
            }
          : { position: { index: index + 1, total: history.length } }),
      }),
    );
  };

  const whyOf = (id: string): { why?: string } => {
    const why = whys.get(id);
    return why === undefined ? {} : { why };
  };

  const oddsOf = (id: string): { odds?: Odds } => {
    const found = odds.get(id);
    return found === undefined ? {} : { odds: found };
  };

  const loadOdds = (card: Card) => {
    deps.api
      .getOdds?.(card.pair)
      .then((found) => {
        if (!found || !cards.history().some((c) => c.id === card.id)) return;
        odds.set(card.id, found);
        render();
      })
      .catch((err: unknown) => deps.onWarning?.(asError(err)));
  };

  const holdingOf = (id: string): { holding?: Holding } => {
    const holding = holdings.get(id);
    return holding === undefined ? {} : { holding };
  };

  const loadPosition = (card: Card) => {
    const request = (positionRequests.get(card.id) ?? 0) + 1;
    positionRequests.set(card.id, request);
    deps.api
      .getPosition(card.pair)
      .then((holding) => {
        const latest = positionRequests.get(card.id) === request;
        if (!latest || !cards.history().some((c) => c.id === card.id)) return;
        if (holding) holdings.set(card.id, holding);
        else holdings.delete(card.id);
        render();
      })
      .catch((err: unknown) => deps.onWarning?.(asError(err)));
  };

  const pruneQuotes = () => {
    const kept = new Set(cards.history().map((c) => c.id));
    for (const id of quotes.keys()) if (!kept.has(id)) quotes.delete(id);
    for (const id of whys.keys()) if (!kept.has(id)) whys.delete(id);
    for (const id of odds.keys()) if (!kept.has(id)) odds.delete(id);
    for (const id of holdings.keys()) if (!kept.has(id)) holdings.delete(id);
    for (const id of positionRequests.keys()) if (!kept.has(id)) positionRequests.delete(id);
  };

  const loadWhy = (card: Card, changePercent: number) => {
    deps.api
      .getWhy({ symbol: card.symbol, name: card.name, kind: card.kind, changePercent })
      .then((why) => {
        whys.set(card.id, why.kind === 'flat' ? 'flat over 24h' : why.reason);
        deps.latency?.reached('cardToWhy', card.id);
        render();
      })
      .catch((err: unknown) => {
        deps.latency?.abandon(card.id);
        deps.onWarning?.(asError(err));
      });
  };

  const notifyQuote = (cardId: string, quote: QuoteView | null) => {
    try {
      deps.onQuote?.(cardId, quote);
    } catch (err) {
      deps.onWarning?.(asError(err));
    }
  };

  const loadQuote = (card: Card) => {
    quotes.set(card.id, { status: 'loading' });
    pruneQuotes();
    deps.api
      .getQuote(card.pair)
      .then((quote) => {
        quotes.set(card.id, { status: 'ready', quote });
        notifyQuote(card.id, quote);
        deps.latency?.reached('cardToPrice', card.id);
        loadWhy(card, quote.changePercent);
        loadPosition(card);
      })
      .catch((err: unknown) => {
        quotes.set(card.id, { status: 'error' });
        notifyQuote(card.id, null);
        deps.latency?.abandon(card.id);
        deps.onWarning?.(asError(err));
      })
      .finally(render);
  };

  const cards = createCardController({
    onChange: (card) => {
      if (stopped) return;
      if (card) {
        clearOverlay();
        dropOddsAnswers();
        deps.latency?.shown(card.id, segmentAt);
        cursor.reset();
        loadQuote(card);
        loadOdds(card);
        deps.onHistory?.(cards.history());
      }
      render();
    },
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.timers ? { timers: deps.timers } : {}),
    ...(deps.newId ? { newId: deps.newId } : {}),
  });

  const orders = createOrderFlow({
    api: deps.api,
    quoteUsd: () => orderUsd,
    venue: () => venue,
    amounts: ORDER_AMOUNTS,
    timers,
    onView: (view) => {
      if (stopped) return;
      if (view === null) cards.release();
      orderView = view;
      render();
      if (view?.kind === 'filled' && !view.earlier) {
        loadPosition(view.card);
        try {
          deps.onOrderFilled?.(view.fill, view.venue, view.card.symbol);
        } catch (err) {
          deps.onWarning?.(asError(err));
        }
      }
    },
  });

  const onTap = () => {
    const current = cards.current();
    if (!current) return;
    if (orders.active()) {
      orders.tap(current);
      return;
    }
    if (cursor.position(cards.history().length) !== null) return;
    cards.hold();
    orders.tap(current);
  };

  const offer = (detections: Detection[]) => {
    for (const d of detections) {
      cards.offer({ symbol: d.symbol, pair: d.pair, name: d.name, kind: d.kind });
    }
  };

  const spokenSubject = (text: string): string | null => {
    const ask = parseOddsAsk(text);
    const waiting = oddsPendingAt !== null && clock() - oddsPendingAt <= ODDS_PENDING_MS;
    oddsPendingAt = ask?.kind === 'pending' ? clock() : null;
    if (ask?.kind === 'subject') return ask.subject;
    return ask === null && waiting ? subjectFrom(text) : null;
  };

  const askOdds = (text: string) => {
    if (!deps.api.searchOdds) return;
    const subject = spokenSubject(text);
    // An asset's card already carries its Polymarket line.
    if (subject === null || deps.matcher.match(subject).length > 0) return;
    const request = ++oddsRequest;
    deps.api
      .searchOdds(subject)
      .then((found) => {
        if (stopped || request !== oddsRequest) return;
        if (found) showOverlay({ kind: 'odds', odds: found }, ODDS_SHOW_MS);
        else showOverlay({ kind: 'no-odds', subject }, ODDS_MISS_SHOW_MS);
      })
      .catch((err: unknown) => deps.onWarning?.(asError(err)));
  };

  const onSegment = (segment: TranscriptSegment) => {
    if (stopped || !listening) return;
    deps.onTranscript?.(segment);
    segmentAt = deps.latency?.now() ?? null;
    if (segmentAt !== null && segment.audioEndAt !== undefined) {
      const stage = segment.isFinal ? 'audioToFinal' : 'audioToInterim';
      deps.latency?.measured(stage, segmentAt - segment.audioEndAt);
    }
    try {
      const detections = deps.matcher.match(segment.text);
      if (segment.isFinal) {
        previousInterim = new Set();
        offer(detections);
        askOdds(segment.text);
        return;
      }
      const current = new Set(detections.map((d) => d.symbol));
      offer(detections.filter((d) => previousInterim.has(d.symbol)));
      previousInterim = current;
    } finally {
      segmentAt = null;
    }
  };

  const setListening = async (on: boolean) => {
    if (toggling || stopped || on === listening) return;
    toggling = true;
    let changed = false;
    try {
      const ok = await deps.setMic(on);
      if (stopped) {
        if (ok && on) await deps.setMic(false);
        return;
      }
      if (!ok) throw new Error(`microphone refused to turn ${on ? 'on' : 'off'}`);
      listening = on;
      changed = true;
      reported = true;
      previousInterim = new Set();
      deps.onListeningChange?.(on);
      render();
    } catch (err) {
      deps.onError?.(asError(err));
    } finally {
      toggling = false;
    }
    if (changed) await reconcile();
  };

  // The mic follows `wanted`; a request that lands during a toggle is applied once it ends.
  const reconcile = async () => {
    if (!started || stopped || toggling || listening === wanted) return;
    await setListening(wanted);
  };

  const clearWindow = () => {
    if (windowTimer !== null) timers.clearTimeout(windowTimer);
    windowTimer = null;
  };

  const want = (next: boolean) => {
    wanted = next;
    void reconcile();
  };

  const onLongPress = () => {
    if (mode === 'continuous') {
      want(!wanted);
      return;
    }
    clearWindow();
    if (wanted) {
      want(false);
      return;
    }
    windowTimer = timers.setTimeout(() => {
      windowTimer = null;
      want(false);
    }, LISTEN_WINDOW_MS);
    want(true);
  };

  return {
    cards,
    isListening: () => listening,
    setMode(next) {
      if (stopped || next === mode) return;
      mode = next;
      clearWindow();
      render();
      want(next === 'continuous');
    },
    setVenue(next) {
      if (stopped || next === venue) return;
      venue = next;
      render();
    },
    setOrderUsd(usd) {
      if (stopped || usd === orderUsd) return;
      orderUsd = usd;
      render();
    },
    async start() {
      if (deps.confirmListening) {
        awaitingNotice = true;
        render();
        await deps.confirmListening();
        awaitingNotice = false;
        if (stopped) return;
      }
      render();
      await deps.stt.start({ onSegment, onError: (err) => deps.onError?.(err) });
      started = true;
      wanted = mode === 'continuous';
      await reconcile();
      if (!reported) deps.onListeningChange?.(false);
    },
    stop() {
      if (stopped) return;
      const wasListening = listening;
      deps.chart?.show(null);
      clearOverlay();
      clearWindow();
      stopped = true;
      listening = false;
      cards.dispose();
      orders.dispose();
      deps.stt.stop();
      if (wasListening)
        void deps.setMic(false).catch((err: unknown) => deps.onError?.(asError(err)));
    },
    sendPcm(chunk) {
      if (listening && !stopped) deps.stt.sendPcm(chunk);
    },
    showAlert(hit) {
      if (stopped) return;
      dropOddsAnswers();
      showOverlay({ kind: 'alert', hit }, ALERT_SHOW_MS);
    },
    handleGesture(gesture) {
      if (stopped || awaitingNotice) return;
      if (overlay && !orderView) {
        clearOverlay();
        render();
        return;
      }
      if (gesture === 'tap') {
        onTap();
        return;
      }
      if (orders.active()) {
        // The release that ends a long press is not a gesture of its own.
        if (gesture === 'long-press-release') return;
        const step = gesture === 'swipe-up' ? 1 : gesture === 'swipe-down' ? -1 : 0;
        if (step === 0 || !orders.stepAmount(step)) orders.cancel();
        return;
      }
      const total = cards.history().length;
      if (gesture === 'swipe-down') {
        cursor.older(total);
        render();
      } else if (gesture === 'swipe-up') {
        cursor.newer(total);
        render();
      } else if (gesture === 'long-press') {
        onLongPress();
      }
    },
  };
}
