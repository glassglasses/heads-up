import { createMatcher, lexicon } from '@heads-up/detector';
import { AudioInputSource, waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import { createApi } from './api.ts';
import { createHeadsUp } from './app/heads-up.ts';
import { ALERT_CHECK_MS, createAlertWatcher } from './alerts/watcher.ts';
import { createGlassesChart } from './chart/glasses-chart.ts';
import { CHART_HEIGHT, CHART_WIDTH, renderCandles } from './chart/render.ts';
import { formatIdle } from './cards/format.ts';
import {
  LISTENING_NOTICE_ACCEPTED,
  ORDER_AMOUNTS,
  needsListeningNotice,
  readConfig,
  storedOrderUsd,
  storedVenue,
} from './config.ts';
import { DEMO_MARKER_PREFIX, demoRequested, playDemo } from './demo.ts';
import { createDisplay } from './display.ts';
import { screenText, type Screen } from './screen.ts';
import { gestureOf } from './input.ts';
import { createLatencyTracker } from './latency.ts';
import { mountPhoneScreen, type ListeningMode } from './phone.ts';
import { createDeepgramStt } from './stt/deepgram.ts';
import type { SttProvider } from './stt/provider.ts';
import { createScriptedStt } from './stt/scripted.ts';

const EXIT_WITH_CONFIRMATION = 1;
const TRANSCRIPT_KEEP_CHARS = 2_000;
const ERROR_CHARS = 120;
const MODE_KEY = 'listeningMode';
const AMOUNT_KEY = 'orderUsd';
const VENUE_KEY = 'venue';
const NOTICE_KEY = 'listeningNotice';
const DISPLAY_LOG_PREFIX = '[heads-up display] ';
const LATENCY_LOG_PREFIX = '[heads-up latency] ';
const LATENCY_LOG_MS = 30_000;
const STORAGE_TIMEOUT_MS = 1_000;

const config = readConfig(import.meta.env);
const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('#app not found');
const phone = mountPhoneScreen(root, {
  scripted: config.sttMode === 'scripted',
  orderAmounts: ORDER_AMOUNTS,
});

async function main() {
  if (!config.apiBaseUrl || !config.appKey) {
    throw new Error('VITE_API_BASE_URL and VITE_APP_KEY must be set at build time');
  }
  const bridge = await waitForEvenAppBridge();
  const glasses = await createDisplay(bridge, formatIdle(false), {
    width: CHART_WIDTH,
    height: CHART_HEIGHT,
  });
  const debug = new URLSearchParams(window.location.search).get('debug') === '1';
  let demoPending = false;
  const display = debug
    ? {
        show(screen: Screen) {
          console.info(`${DISPLAY_LOG_PREFIX}${JSON.stringify(screenText(screen))}`);
          glasses.show(screen);
        },
        sendChart: (image: Uint8Array) => glasses.sendChart(image),
      }
    : glasses;
  const api = createApi({ baseUrl: config.apiBaseUrl, appKey: config.appKey });
  const keyterms = lexicon.map((asset) => asset.name);

  const scripted = config.sttMode === 'scripted' ? createScriptedStt() : null;
  const latency = debug ? createLatencyTracker() : undefined;
  const stt: SttProvider =
    scripted ??
    createDeepgramStt({
      getToken: () => api.getSttToken(),
      keyterms,
      ...(latency ? { now: () => latency.now() } : {}),
    });
  if (scripted) phone.onSay((text) => scripted.say(text));

  let finalText = '';
  const readStored = (key: string) =>
    Promise.race([
      bridge.getLocalStorage(key).catch(() => ''),
      new Promise<string>((resolve) => setTimeout(() => resolve(''), STORAGE_TIMEOUT_MS)),
    ]);
  const [storedMode, storedAmount, storedVenueName, storedNotice] = await Promise.all([
    readStored(MODE_KEY),
    readStored(AMOUNT_KEY),
    readStored(VENUE_KEY),
    readStored(NOTICE_KEY),
  ]);
  const confirmListening = needsListeningNotice(config.sttMode, storedNotice)
    ? async () => {
        phone.setStatus('paused', 'Not listening yet');
        await phone.confirmListening();
        void bridge.setLocalStorage(NOTICE_KEY, LISTENING_NOTICE_ACCEPTED).catch(() => {});
      }
    : null;
  const venue = storedVenue(storedVenueName);
  phone.setVenue(venue);
  const orderUsd = storedOrderUsd(storedAmount, config.orderUsd);
  phone.setOrderUsd(orderUsd);
  const mode: ListeningMode = storedMode === 'on-demand' ? 'on-demand' : 'continuous';
  phone.setMode(mode);

  const latencyLog = latency
    ? setInterval(
        () => console.info(`${LATENCY_LOG_PREFIX}${JSON.stringify(latency.summary())}`),
        LATENCY_LOG_MS,
      )
    : null;
  const stopLatencyLog = () => {
    if (latencyLog !== null) clearInterval(latencyLog);
  };

  const chart = createGlassesChart({
    render: renderCandles,
    send: (image) => display.sendChart(image),
    onError: (err) => console.warn(err.message),
  });

  const app = createHeadsUp({
    mode,
    chart,
    ...(latency ? { latency } : {}),
    ...(confirmListening ? { confirmListening } : {}),
    display,
    stt,
    matcher: createMatcher([...lexicon]),
    api,
    orderUsd,
    venue,
    setMic: (on) =>
      config.sttMode === 'deepgram'
        ? bridge.audioControl(on, AudioInputSource.Glasses)
        : Promise.resolve(true),
    onListeningChange: (on) =>
      phone.setStatus(on ? 'listening' : 'paused', on ? 'Listening' : 'Paused'),
    onTranscript: (segment) => {
      if (segment.isFinal) {
        finalText = `${finalText} ${segment.text}`.slice(-TRANSCRIPT_KEEP_CHARS);
        phone.setTranscript(finalText, '');
      } else {
        phone.setTranscript(finalText, segment.text);
      }
    },
    onHistory: (cards) => phone.setHistory(cards),
    onQuote: (cardId, quote) => phone.setQuote(cardId, quote),
    onOrderFilled: phone.showOrderReceipt,
    onError: (err) => phone.setStatus('error', err.message),
    onWarning: (err) => console.warn(err.message),
  });

  phone.onShare((card) => api.share(card.pair));

  const alerts = createAlertWatcher({
    getQuote: (pair) => api.getQuote(pair),
    onChange: (pairs) => phone.setAlerts(pairs),
    onError: (err) => console.warn(err.message),
    onTrigger: (hit) => {
      app.showAlert(hit);
      api.shareAlert(hit.pair, hit.base).catch((err: unknown) => {
        console.warn(err instanceof Error ? err.message : String(err));
      });
    },
  });
  const alertTimer = setInterval(() => void alerts.check(), ALERT_CHECK_MS);
  phone.onAlert((card, arm) => {
    if (!arm) {
      alerts.disarm(card.pair);
      return Promise.resolve();
    }
    return alerts.arm(card);
  });

  phone.onOrderUsdChange((usd) => {
    app.setOrderUsd(usd);
    void bridge.setLocalStorage(AMOUNT_KEY, String(usd)).catch(() => {});
  });

  phone.onVenueChange((next) => {
    app.setVenue(next);
    void bridge.setLocalStorage(VENUE_KEY, next).catch(() => {});
  });

  phone.onModeChange((next) => {
    app.setMode(next);
    void bridge.setLocalStorage(MODE_KEY, next).catch(() => {});
  });

  const unsubscribe = bridge.onEvenHubEvent((event) => {
    const pcm = event.audioEvent?.audioPcm;
    if (pcm) app.sendPcm(pcm);
    const gesture = gestureOf(event);
    if (!gesture) return;
    if (demoPending && scripted && gesture === 'tap' && !app.cards.current()) {
      demoPending = false;
      playDemo((text) => scripted.say(text), {
        onLine: (index) => {
          if (debug) console.info(`${DEMO_MARKER_PREFIX}${index}`);
        },
      });
      return;
    }
    if (gesture === 'double-tap') {
      void bridge.shutDownPageContainer(EXIT_WITH_CONFIRMATION);
      return;
    }
    if (gesture === 'exit') {
      stopLatencyLog();
      clearInterval(alertTimer);
      app.stop();
      unsubscribe();
      return;
    }
    app.handleGesture(gesture);
  });

  try {
    await app.start();
    if (scripted && demoRequested(window.location.search)) demoPending = true;
  } catch (err) {
    stopLatencyLog();
    clearInterval(alertTimer);
    unsubscribe();
    app.stop();
    const message = err instanceof Error ? err.message : String(err);
    display.show({
      status: '',
      body: `Heads Up\n\nCould not start:\n${message.slice(0, ERROR_CHARS)}`,
      hint: '',
    });
    throw err;
  }
}

main().catch((err: unknown) => {
  phone.setStatus('error', err instanceof Error ? err.message : String(err));
  console.error(err);
});
