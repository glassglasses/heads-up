import { createMatcher, lexicon } from '@heads-up/detector';
import { AudioInputSource, waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import { createApi } from './api.ts';
import { createHeadsUp } from './app/heads-up.ts';
import { formatIdle } from './cards/format.ts';
import { readConfig } from './config.ts';
import { demoRequested, playDemo } from './demo.ts';
import { createDisplay } from './display.ts';
import { gestureOf } from './input.ts';
import { mountPhoneScreen } from './phone.ts';
import { createDeepgramStt } from './stt/deepgram.ts';
import type { SttProvider } from './stt/provider.ts';
import { createScriptedStt } from './stt/scripted.ts';

const EXIT_WITH_CONFIRMATION = 1;
const TRANSCRIPT_KEEP_CHARS = 2_000;

const config = readConfig(import.meta.env);
const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('#app not found');
const phone = mountPhoneScreen(root, { scripted: config.sttMode === 'scripted' });

async function main() {
  const bridge = await waitForEvenAppBridge();
  const display = await createDisplay(bridge, formatIdle(false));
  const api = createApi({ baseUrl: config.apiBaseUrl, appKey: config.appKey });
  const keyterms = lexicon.map((asset) => asset.name);

  let stt: SttProvider;
  if (config.sttMode === 'deepgram') {
    stt = createDeepgramStt({ getToken: () => api.getSttToken(), keyterms });
  } else {
    const scripted = createScriptedStt();
    phone.onSay((text) => scripted.say(text));
    if (demoRequested(window.location.search)) playDemo((text) => scripted.say(text));
    stt = scripted;
  }

  let finalText = '';
  const app = createHeadsUp({
    display,
    stt,
    matcher: createMatcher([...lexicon]),
    api,
    setMic: async (on) => {
      if (config.sttMode === 'deepgram') await bridge.audioControl(on, AudioInputSource.Glasses);
      phone.setStatus(on ? 'listening' : 'paused', on ? 'Listening' : 'Paused');
    },
    onTranscript: (segment) => {
      if (segment.isFinal) {
        finalText = `${finalText} ${segment.text}`.slice(-TRANSCRIPT_KEEP_CHARS);
        phone.setTranscript(finalText, '');
      } else {
        phone.setTranscript(finalText, segment.text);
      }
    },
    onError: (err) => phone.setStatus('error', err.message),
  });

  const unsubscribe = bridge.onEvenHubEvent((event) => {
    const pcm = event.audioEvent?.audioPcm;
    if (pcm) stt.sendPcm(pcm);
    const gesture = gestureOf(event);
    if (!gesture) return;
    if (gesture === 'double-tap') {
      void bridge.shutDownPageContainer(EXIT_WITH_CONFIRMATION);
      return;
    }
    if (gesture === 'exit') {
      app.stop();
      unsubscribe();
      return;
    }
    app.handleGesture(gesture);
  });

  await app.start();
}

main().catch((err: unknown) => {
  phone.setStatus('error', err instanceof Error ? err.message : String(err));
  console.error(err);
});
