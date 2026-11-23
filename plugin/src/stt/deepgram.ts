import {
  SOCKET_OPEN,
  type SocketFactory,
  type SocketLike,
  type SttHandlers,
  type SttProvider,
} from './provider.ts';

export const DEEPGRAM_LISTEN_URL = 'wss://api.deepgram.com/v1/listen';
export const KEEPALIVE_INTERVAL_MS = 4_000;
export const MAX_RECONNECTS = 3;
const RECONNECT_BASE_DELAY_MS = 500;
const NORMAL_CLOSURE = 1000;

export type AuthScheme = 'bearer' | 'token';

export interface DeepgramOptions {
  getToken(): Promise<string>;
  keyterms: readonly string[];
  authScheme?: AuthScheme;
  socketFactory?: SocketFactory;
  timers?: Pick<typeof globalThis, 'setInterval' | 'clearInterval' | 'setTimeout'>;
  now?: () => number;
}

interface DeepgramResults {
  type: 'Results';
  is_final?: boolean;
  channel?: { alternatives?: { transcript?: string }[] };
}

export function buildListenUrl(keyterms: readonly string[]): string {
  const params = new URLSearchParams({
    model: 'nova-3',
    language: 'en',
    encoding: 'linear16',
    sample_rate: '16000',
    channels: '1',
    interim_results: 'true',
    smart_format: 'true',
    utterance_end_ms: '1000',
    vad_events: 'true',
    mip_opt_out: 'true',
  });
  for (const term of keyterms) params.append('keyterm', term);
  return `${DEEPGRAM_LISTEN_URL}?${params.toString()}`;
}

function isResults(message: unknown): message is DeepgramResults {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as { type?: unknown }).type === 'Results'
  );
}

const defaultSocketFactory: SocketFactory = (url, protocols) => new WebSocket(url, protocols);

export function createDeepgramStt(options: DeepgramOptions): SttProvider {
  const socketFactory = options.socketFactory ?? defaultSocketFactory;
  const timers = options.timers ?? globalThis;
  const now = options.now ?? Date.now;
  const authScheme = options.authScheme ?? 'bearer';
  const url = buildListenUrl(options.keyterms);

  let socket: SocketLike | null = null;
  let handlers: SttHandlers | null = null;
  let keepAlive: ReturnType<typeof setInterval> | null = null;
  let lastAudioAt = 0;
  let reconnects = 0;
  let stopped = true;

  const handleMessage = (data: unknown) => {
    if (typeof data !== 'string') return;
    let message: unknown;
    try {
      message = JSON.parse(data);
    } catch {
      handlers?.onError(new Error('Deepgram sent invalid JSON'));
      return;
    }
    if (!isResults(message)) return;
    const text = message.channel?.alternatives?.[0]?.transcript?.trim() ?? '';
    if (text) handlers?.onSegment({ text, isFinal: message.is_final === true });
  };

  const sendKeepAliveIfIdle = () => {
    if (socket?.readyState !== SOCKET_OPEN) return;
    if (now() - lastAudioAt >= KEEPALIVE_INTERVAL_MS) {
      socket.send(JSON.stringify({ type: 'KeepAlive' }));
    }
  };

  const connect = async (): Promise<void> => {
    const token = await options.getToken();
    if (stopped) return;
    const ws = socketFactory(url, [authScheme, token]);
    ws.binaryType = 'arraybuffer';
    socket = ws;
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => {
        reconnects = 0;
        lastAudioAt = now();
        resolve();
      };
      ws.onerror = () => reject(new Error('Deepgram socket error'));
      ws.onmessage = (event) => handleMessage(event.data);
      ws.onclose = (event) => {
        socket = null;
        if (stopped || event.code === NORMAL_CLOSURE) return;
        scheduleReconnect(event);
      };
    });
  };

  const scheduleReconnect = (event: { code: number; reason: string }) => {
    if (reconnects >= MAX_RECONNECTS) {
      handlers?.onError(new Error(`Deepgram closed (${event.code} ${event.reason})`));
      return;
    }
    const delay = RECONNECT_BASE_DELAY_MS * 2 ** reconnects;
    reconnects++;
    timers.setTimeout(() => {
      connect().catch((err: unknown) =>
        handlers?.onError(err instanceof Error ? err : new Error(String(err))),
      );
    }, delay);
  };

  return {
    async start(h) {
      handlers = h;
      stopped = false;
      reconnects = 0;
      await connect();
      keepAlive = timers.setInterval(sendKeepAliveIfIdle, KEEPALIVE_INTERVAL_MS);
    },
    sendPcm(chunk) {
      if (socket?.readyState !== SOCKET_OPEN) return;
      socket.send(new Uint8Array(chunk));
      lastAudioAt = now();
    },
    stop() {
      stopped = true;
      if (keepAlive !== null) timers.clearInterval(keepAlive);
      keepAlive = null;
      if (socket?.readyState === SOCKET_OPEN) {
        socket.send(JSON.stringify({ type: 'CloseStream' }));
        socket.close(NORMAL_CLOSURE, 'client stop');
      }
      socket = null;
    },
  };
}
