import {
  SOCKET_CONNECTING,
  SOCKET_OPEN,
  type SocketFactory,
  type SocketLike,
  type SttHandlers,
  type SttProvider,
} from './provider.ts';

export const DEEPGRAM_LISTEN_URL = 'wss://api.deepgram.com/v1/listen';
export const KEEPALIVE_TICK_MS = 2_000;
export const KEEPALIVE_IDLE_MS = 3_000;
export const MAX_RECONNECTS = 3;
export const RECONNECT_BASE_DELAY_MS = 500;
export const MAX_BUFFERED_BYTES = 64 * 1024;
export const MAX_KEYTERMS = 100;
export const MAX_KEYTERM_WORDS = 500;
const NORMAL_CLOSURE = 1000;
const BYTES_PER_SECOND = 16_000 * 2;
const MAX_SENT_LOG = 1_000;
// Deepgram rounds start and duration to 2 decimals; this keeps a segment end from missing its own chunk.
const AUDIO_END_TOLERANCE_S = 0.01;

export type AuthScheme = 'bearer' | 'token';

export interface StreamTimers {
  setInterval(handler: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface DeepgramOptions {
  getToken(): Promise<string>;
  keyterms: readonly string[];
  authScheme?: AuthScheme;
  socketFactory?: SocketFactory;
  timers?: StreamTimers;
  now?: () => number;
}

interface ResolvedOptions {
  getToken(): Promise<string>;
  authScheme: AuthScheme;
  socketFactory: SocketFactory;
  timers: StreamTimers;
  now: () => number;
  url: string;
}

interface DeepgramMessage {
  type?: unknown;
  is_final?: unknown;
  start?: unknown;
  duration?: unknown;
  description?: unknown;
  channel?: { alternatives?: { transcript?: unknown }[] };
}

export function limitKeyterms(terms: readonly string[]): string[] {
  const kept: string[] = [];
  let words = 0;
  for (const term of terms.map((t) => t.trim()).filter(Boolean)) {
    const termWords = term.split(/\s+/).length;
    if (kept.length >= MAX_KEYTERMS || words + termWords > MAX_KEYTERM_WORDS) break;
    kept.push(term);
    words += termWords;
  }
  return kept;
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
  for (const term of limitKeyterms(keyterms)) params.append('keyterm', term);
  return `${DEEPGRAM_LISTEN_URL}?${params.toString()}`;
}

function parse(data: unknown): DeepgramMessage | null {
  if (typeof data !== 'string') return null;
  try {
    const value: unknown = JSON.parse(data);
    return typeof value === 'object' && value !== null ? (value as DeepgramMessage) : null;
  } catch {
    return null;
  }
}

const browserTimers: StreamTimers = {
  setInterval: (handler, ms) => globalThis.setInterval(handler, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
  setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const browserSocketFactory: SocketFactory = (url, protocols) => new WebSocket(url, protocols);

class Session {
  private ended = false;
  private socket: SocketLike | null = null;
  private reconnects = 0;
  private lastAudioAt: number;
  private readonly keepAlive: unknown;
  private reconnectTimer: unknown = null;
  // Deepgram times results from the start of each stream, counting only the audio it received.
  private audioSeconds = 0;
  private sentLog: { audioEnd: number; at: number }[] = [];
  private evictedAudioEnd = 0;

  constructor(
    private readonly options: ResolvedOptions,
    private readonly handlers: SttHandlers,
    private readonly onEnded: () => void,
  ) {
    this.lastAudioAt = options.now();
    this.keepAlive = options.timers.setInterval(() => this.keepAliveTick(), KEEPALIVE_TICK_MS);
  }

  async connect(): Promise<void> {
    const token = await this.options.getToken();
    if (this.ended) throw new Error('stopped');
    const ws = this.options.socketFactory(this.options.url, [this.options.authScheme, token]);
    ws.binaryType = 'arraybuffer';
    this.socket = ws;
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => {
        this.lastAudioAt = this.options.now();
        this.audioSeconds = 0;
        this.sentLog = [];
        this.evictedAudioEnd = 0;
        resolve();
      };
      ws.onclose = (event) => {
        if (this.socket === ws) this.socket = null;
        reject(new Error(`Deepgram closed before opening (${event.code})`));
      };
    });
    ws.onmessage = (event) => {
      if (this.socket === ws && !this.ended) this.handleMessage(event.data);
    };
    ws.onclose = (event) => {
      if (this.socket !== ws || this.ended) return;
      this.socket = null;
      this.scheduleReconnect(`Deepgram closed (${event.code})`);
    };
  }

  sendPcm(chunk: Uint8Array) {
    const ws = this.socket;
    if (ws?.readyState !== SOCKET_OPEN || ws.bufferedAmount > MAX_BUFFERED_BYTES) return;
    ws.send(new Uint8Array(chunk));
    this.lastAudioAt = this.options.now();
    this.audioSeconds += chunk.byteLength / BYTES_PER_SECOND;
    this.sentLog.push({ audioEnd: this.audioSeconds, at: this.lastAudioAt });
    if (this.sentLog.length > MAX_SENT_LOG) {
      this.evictedAudioEnd = this.sentLog.shift()?.audioEnd ?? this.evictedAudioEnd;
    }
  }

  private audioEndAt(message: DeepgramMessage): number | undefined {
    const { start, duration } = message;
    if (typeof start !== 'number' || typeof duration !== 'number') return undefined;
    const end = start + duration - AUDIO_END_TOLERANCE_S;
    // Its chunk was evicted: the oldest kept entry would date it too late.
    if (end <= this.evictedAudioEnd) return undefined;
    return this.sentLog.find((entry) => entry.audioEnd >= end)?.at;
  }

  end() {
    if (this.ended) return;
    this.ended = true;
    this.onEnded();
    this.options.timers.clearInterval(this.keepAlive);
    if (this.reconnectTimer !== null) this.options.timers.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const ws = this.socket;
    this.socket = null;
    if (ws?.readyState === SOCKET_OPEN) {
      ws.send(JSON.stringify({ type: 'CloseStream' }));
      ws.close(NORMAL_CLOSURE, 'client stop');
    } else if (ws?.readyState === SOCKET_CONNECTING) {
      ws.close(NORMAL_CLOSURE, 'client stop');
    }
  }

  private handleMessage(data: unknown) {
    const message = parse(data);
    if (message?.type === 'Error') {
      this.handlers.onError(new Error(`Deepgram error: ${String(message.description)}`));
      return;
    }
    if (message?.type !== 'Results') return;
    this.reconnects = 0;
    const transcript = message.channel?.alternatives?.[0]?.transcript;
    const text = typeof transcript === 'string' ? transcript.trim() : '';
    if (!text) return;
    const audioEndAt = this.audioEndAt(message);
    this.handlers.onSegment({
      text,
      isFinal: message.is_final === true,
      ...(audioEndAt === undefined ? {} : { audioEndAt }),
    });
  }

  private keepAliveTick() {
    const ws = this.socket;
    if (ws?.readyState !== SOCKET_OPEN) return;
    if (this.options.now() - this.lastAudioAt >= KEEPALIVE_IDLE_MS) {
      ws.send(JSON.stringify({ type: 'KeepAlive' }));
    }
  }

  private scheduleReconnect(reason: string) {
    if (this.reconnects >= MAX_RECONNECTS) {
      this.handlers.onError(new Error(`${reason}, giving up after ${MAX_RECONNECTS} retries`));
      this.end();
      return;
    }
    const delay = RECONNECT_BASE_DELAY_MS * 2 ** this.reconnects;
    this.reconnects++;
    this.reconnectTimer = this.options.timers.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.ended) return;
      this.connect().catch((err: unknown) => {
        if (!this.ended) this.scheduleReconnect(err instanceof Error ? err.message : String(err));
      });
    }, delay);
  }
}

export function createDeepgramStt(options: DeepgramOptions): SttProvider {
  const resolved: ResolvedOptions = {
    getToken: options.getToken,
    authScheme: options.authScheme ?? 'bearer',
    socketFactory: options.socketFactory ?? browserSocketFactory,
    timers: options.timers ?? browserTimers,
    now: options.now ?? (() => performance.now()),
    url: buildListenUrl(options.keyterms),
  };
  let session: Session | null = null;

  return {
    async start(handlers) {
      if (session) throw new Error('speech-to-text already started');
      const current = new Session(resolved, handlers, () => {
        if (session === current) session = null;
      });
      session = current;
      try {
        await current.connect();
      } catch (err) {
        current.end();
        throw err;
      }
    },
    sendPcm(chunk) {
      session?.sendPcm(chunk);
    },
    stop() {
      session?.end();
      session = null;
    },
  };
}
