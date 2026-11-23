import type { Detection, Matcher } from '@heads-up/detector';
import type { Api } from '../api.ts';
import {
  createCardController,
  type Card,
  type CardController,
  type CardTimers,
} from '../cards/controller.ts';
import { formatCard, formatIdle, type QuoteState } from '../cards/format.ts';
import { createHistoryCursor } from '../cards/history-cursor.ts';
import type { Gesture } from '../input.ts';
import type { SttProvider, TranscriptSegment } from '../stt/provider.ts';

export const INTERIM_CONFIRMATIONS = 2;

export interface HeadsUpDeps {
  display: { show(text: string): void };
  stt: SttProvider;
  matcher: Matcher;
  api: Pick<Api, 'getQuote'>;
  setMic(on: boolean): Promise<void>;
  onTranscript?(segment: TranscriptSegment): void;
  onError?(error: Error): void;
  now?: () => number;
  timers?: CardTimers;
  newId?: () => string;
}

export interface HeadsUp {
  start(): Promise<void>;
  stop(): void;
  handleGesture(gesture: Gesture): void;
  cards: CardController;
}

export function createHeadsUp(deps: HeadsUpDeps): HeadsUp {
  const quotes = new Map<string, QuoteState>();
  const cursor = createHistoryCursor();
  const interimCounts = new Map<string, number>();
  let listening = false;

  const render = () => {
    const history = cards.history();
    const index = cursor.position(history.length);
    const card = index === null ? cards.current() : history[index];
    if (!card) {
      deps.display.show(formatIdle(listening));
      return;
    }
    deps.display.show(
      formatCard({
        asset: card,
        quote: quotes.get(card.id) ?? { status: 'loading' },
        listening,
        ...(index === null ? {} : { position: { index: index + 1, total: history.length } }),
      }),
    );
  };

  const loadQuote = (card: Card) => {
    quotes.set(card.id, { status: 'loading' });
    deps.api
      .getQuote(card.pair)
      .then((quote) => quotes.set(card.id, { status: 'ready', quote }))
      .catch(() => quotes.set(card.id, { status: 'error' }))
      .finally(render);
  };

  const cards = createCardController({
    onChange: (card) => {
      if (card) {
        cursor.reset();
        loadQuote(card);
      }
      render();
    },
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.timers ? { timers: deps.timers } : {}),
    ...(deps.newId ? { newId: deps.newId } : {}),
  });

  const offer = (detections: Detection[]) => {
    for (const d of detections) {
      cards.offer({ symbol: d.symbol, pair: d.pair, name: d.name, kind: d.kind });
    }
  };

  const onSegment = (segment: TranscriptSegment) => {
    deps.onTranscript?.(segment);
    const detections = deps.matcher.match(segment.text);
    if (segment.isFinal) {
      interimCounts.clear();
      offer(detections);
      return;
    }
    const confirmed = detections.filter((d) => {
      const count = (interimCounts.get(d.symbol) ?? 0) + 1;
      interimCounts.set(d.symbol, count);
      return count >= INTERIM_CONFIRMATIONS;
    });
    offer(confirmed);
  };

  const setListening = async (on: boolean) => {
    listening = on;
    render();
    try {
      await deps.setMic(on);
    } catch (err) {
      deps.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  };

  return {
    cards,
    async start() {
      await deps.stt.start({
        onSegment,
        onError: (err) => deps.onError?.(err),
      });
      await setListening(true);
    },
    stop() {
      void setListening(false);
      deps.stt.stop();
    },
    handleGesture(gesture) {
      const total = cards.history().length;
      if (gesture === 'swipe-down') {
        cursor.older(total);
        render();
      } else if (gesture === 'swipe-up') {
        cursor.newer(total);
        render();
      } else if (gesture === 'long-press') {
        void setListening(!listening);
      }
    },
  };
}
