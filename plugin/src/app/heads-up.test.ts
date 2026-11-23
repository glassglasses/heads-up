import { createMatcher, type LexiconAsset } from '@heads-up/detector';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardTimers } from '../cards/controller.ts';
import type { QuoteView } from '../cards/format.ts';
import type { SttHandlers } from '../stt/provider.ts';
import { createScriptedStt, type ScriptedStt } from '../stt/scripted.ts';
import { createHeadsUp, type HeadsUp } from './heads-up.ts';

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
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('createHeadsUp', () => {
  let screens: string[];
  let stt: ScriptedStt;
  let getQuote: ReturnType<typeof vi.fn<(pair: string) => Promise<QuoteView>>>;
  let mic: boolean[];
  let app: HeadsUp;

  const last = () => screens.at(-1) ?? '';

  beforeEach(async () => {
    screens = [];
    mic = [];
    stt = createScriptedStt();
    getQuote = vi.fn((_pair: string) => Promise.resolve({ price: 187.4, changePercent: 6.2 }));
    let ids = 0;
    app = createHeadsUp({
      display: { show: (text) => screens.push(text) },
      stt,
      matcher: createMatcher(assets),
      api: { getQuote },
      setMic: (on) => {
        mic.push(on);
        return Promise.resolve();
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
    expect(last()).toContain('SOL   Solana');
    expect(last()).toContain('187.40 USD   +6.20%');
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
      api: { getQuote },
      setMic: () => Promise.resolve(),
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
    expect(last()).toContain('SOL   Solana');
    app.handleGesture('swipe-up');
    app.handleGesture('swipe-up');
    expect(last()).not.toContain('/2');
  });

  it('toggles listening with a long press', async () => {
    app.handleGesture('long-press');
    await settle();
    expect(mic).toEqual([true, false]);
    expect(last()).toContain('[mic off]');
  });
});
