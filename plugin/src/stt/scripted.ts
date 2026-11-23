import type { SttHandlers, SttProvider } from './provider.ts';

export interface ScriptedStt extends SttProvider {
  say(text: string): void;
}

export function createScriptedStt(): ScriptedStt {
  let handlers: SttHandlers | null = null;
  return {
    start(h) {
      handlers = h;
      return Promise.resolve();
    },
    sendPcm() {},
    stop() {
      handlers = null;
    },
    say(text) {
      const trimmed = text.trim();
      if (!trimmed) return;
      handlers?.onSegment({ text: trimmed, isFinal: false });
      handlers?.onSegment({ text: trimmed, isFinal: true });
    },
  };
}
