import { beforeEach, describe, expect, it } from 'vitest';
import {
  KEEPALIVE_IDLE_MS,
  KEEPALIVE_TICK_MS,
  MAX_BUFFERED_BYTES,
  MAX_KEYTERMS,
  MAX_RECONNECTS,
  RECONNECT_BASE_DELAY_MS,
  buildListenUrl,
  createDeepgramStt,
  limitKeyterms,
  type StreamTimers,
} from './deepgram.ts';
import { SOCKET_OPEN, type SocketLike, type TranscriptSegment } from './provider.ts';

const CLOSED = 3;
const KEEPALIVE = JSON.stringify({ type: 'KeepAlive' });
const CLOSE_STREAM = JSON.stringify({ type: 'CloseStream' });

class FakeSocket implements SocketLike {
  readyState = 0;
  bufferedAmount = 0;
  binaryType = 'blob';
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  sent: unknown[] = [];
  closedByClient = false;

  constructor(readonly protocols: string[]) {}

  send(data: unknown) {
    this.sent.push(data);
  }

  close() {
    this.closedByClient = true;
    this.readyState = CLOSED;
  }

  open() {
    this.readyState = SOCKET_OPEN;
    this.onopen?.(new Event('open'));
  }

  receive(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }

  serverClose(code: number) {
    this.readyState = CLOSED;
    this.onclose?.({ code, reason: 'server' } as CloseEvent);
  }
}

class ManualTimers implements StreamTimers {
  private timers = new Map<number, { at: number; every?: number; run: () => void }>();
  private next = 1;
  clock = 0;

  setInterval(run: () => void, ms: number) {
    this.timers.set(this.next, { at: this.clock + ms, every: ms, run });
    return this.next++;
  }

  setTimeout(run: () => void, ms: number) {
    this.timers.set(this.next, { at: this.clock + ms, run });
    return this.next++;
  }

  clearInterval(handle: unknown) {
    this.timers.delete(handle as number);
  }

  clearTimeout(handle: unknown) {
    this.timers.delete(handle as number);
  }

  pending() {
    return this.timers.size;
  }

  advance(ms: number) {
    const end = this.clock + ms;
    for (;;) {
      const due = [...this.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at);
      const first = due[0];
      if (!first) break;
      const [handle, timer] = first;
      this.clock = timer.at;
      if (timer.every) timer.at += timer.every;
      else this.timers.delete(handle);
      timer.run();
    }
    this.clock = end;
  }
}

const tick = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function results(transcript: string, isFinal: boolean) {
  return { type: 'Results', is_final: isFinal, channel: { alternatives: [{ transcript }] } };
}

describe('keyterms', () => {
  it('drops empty terms and stops at the term limit', () => {
    const terms = ['', ' ', ...Array.from({ length: MAX_KEYTERMS + 5 }, (_, i) => `t${i}`)];
    expect(limitKeyterms(terms)).toHaveLength(MAX_KEYTERMS);
  });

  it('sends one keyterm parameter per term', () => {
    const url = new URL(buildListenUrl(['Hyperliquid', 'Solana']));
    expect(url.searchParams.getAll('keyterm')).toEqual(['Hyperliquid', 'Solana']);
  });
});

describe('buildListenUrl', () => {
  const url = new URL(buildListenUrl([]));

  it('requests nova-3 linear16 mono at 16 kHz with interim results', () => {
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      model: 'nova-3',
      encoding: 'linear16',
      sample_rate: '16000',
      channels: '1',
      interim_results: 'true',
    });
  });

  it('opts out of model improvement', () => {
    expect(url.searchParams.get('mip_opt_out')).toBe('true');
  });
});

describe('createDeepgramStt', () => {
  let sockets: FakeSocket[];
  let timers: ManualTimers;
  let segments: TranscriptSegment[];
  let errors: string[];
  let tokenRequests: number;
  let releaseToken: (() => void) | null;
  let holdToken: boolean;

  const make = () =>
    createDeepgramStt({
      getToken: () => {
        tokenRequests++;
        if (!holdToken) return Promise.resolve('jwt');
        return new Promise((resolve) => {
          releaseToken = () => resolve('jwt');
        });
      },
      keyterms: ['Solana'],
      socketFactory: (_url, protocols) => {
        const socket = new FakeSocket(protocols);
        sockets.push(socket);
        return socket;
      },
      timers,
      now: () => timers.clock,
    });

  const handlers = {
    onSegment: (s: TranscriptSegment) => segments.push(s),
    onError: (e: Error) => errors.push(e.message),
  };

  async function startOpen() {
    const stt = make();
    const started = stt.start(handlers);
    await tick();
    sockets[0]?.open();
    await started;
    return stt;
  }

  async function reconnectAndOpen(index: number) {
    timers.advance(RECONNECT_BASE_DELAY_MS * 2 ** (MAX_RECONNECTS + 1));
    await tick();
    sockets[index]?.open();
    await tick();
  }

  beforeEach(() => {
    sockets = [];
    timers = new ManualTimers();
    segments = [];
    errors = [];
    tokenRequests = 0;
    releaseToken = null;
    holdToken = false;
  });

  it('authenticates through the websocket subprotocol', async () => {
    await startOpen();
    expect(sockets[0]?.protocols).toEqual(['bearer', 'jwt']);
  });

  it('emits interim and final segments and skips empty ones', async () => {
    await startOpen();
    sockets[0]?.receive(results('solana is', false));
    sockets[0]?.receive(results('', false));
    sockets[0]?.receive(results('solana is up', true));
    expect(segments).toEqual([
      { text: 'solana is', isFinal: false },
      { text: 'solana is up', isFinal: true },
    ]);
  });

  it('dates a segment by when its last audio was sent', async () => {
    const stt = await startOpen();
    const tenthOfSecond = new Uint8Array(3_200);
    for (let i = 0; i < 5; i++) {
      timers.clock = 1_000 + i * 100;
      stt.sendPcm(tenthOfSecond);
    }
    sockets[0]?.receive({ ...results('solana', true), start: 0.1, duration: 0.2 });
    expect(segments[0]?.audioEndAt).toBe(1_200);
  });

  it('restarts the audio clock on a new stream', async () => {
    const stt = await startOpen();
    timers.clock = 1_000;
    stt.sendPcm(new Uint8Array(32_000));
    sockets[0]?.serverClose(1011);
    await reconnectAndOpen(1);
    timers.clock = 20_000;
    stt.sendPcm(new Uint8Array(3_200));
    sockets[1]?.receive({ ...results('solana', true), start: 0, duration: 0.1 });
    expect(segments[0]?.audioEndAt).toBe(20_000);
  });

  it('does not count audio dropped by backpressure', async () => {
    const stt = await startOpen();
    const socket = sockets[0];
    if (!socket) throw new Error('no socket');
    timers.clock = 1_000;
    stt.sendPcm(new Uint8Array(3_200));
    socket.bufferedAmount = MAX_BUFFERED_BYTES + 1;
    stt.sendPcm(new Uint8Array(3_200));
    socket.bufferedAmount = 0;
    timers.clock = 1_300;
    stt.sendPcm(new Uint8Array(3_200));
    socket.receive({ ...results('solana', true), start: 0.1, duration: 0.1 });
    expect(segments[0]?.audioEndAt).toBe(1_300);
  });

  it('leaves a segment undated once its chunk has left the log', async () => {
    const stt = await startOpen();
    for (let i = 0; i < 1_100; i++) {
      timers.clock = i;
      stt.sendPcm(new Uint8Array(320));
    }
    sockets[0]?.receive({ ...results('solana', true), start: 0, duration: 0.5 });
    expect(segments[0]?.audioEndAt).toBeUndefined();
  });

  it('matches an end rounded up into the newest chunk', async () => {
    const stt = await startOpen();
    timers.clock = 1_000;
    stt.sendPcm(new Uint8Array(3_200));
    sockets[0]?.receive({ ...results('solana', false), start: 0, duration: 0.11 });
    expect(segments[0]?.audioEndAt).toBe(1_000);
  });

  it('leaves a segment undated without numeric timings', async () => {
    const stt = await startOpen();
    stt.sendPcm(new Uint8Array(3_200));
    sockets[0]?.receive({ ...results('solana', true), start: '0', duration: 0.1 });
    expect(segments[0]?.audioEndAt).toBeUndefined();
  });

  it('leaves a segment undated when its audio is unknown', async () => {
    await startOpen();
    sockets[0]?.receive({ ...results('solana', true), start: 4, duration: 1 });
    expect(segments[0]).toEqual({ text: 'solana', isFinal: true });
  });

  it('ignores invalid JSON and non-results messages', async () => {
    await startOpen();
    sockets[0]?.onmessage?.({ data: '{not json' } as MessageEvent);
    sockets[0]?.receive({ type: 'SpeechStarted' });
    expect([segments, errors]).toEqual([[], []]);
  });

  it('surfaces Deepgram error frames', async () => {
    await startOpen();
    sockets[0]?.receive({ type: 'Error', description: 'bad audio' });
    expect(errors).toEqual(['Deepgram error: bad audio']);
  });

  it('forwards audio while open and drops it under backpressure', async () => {
    const stt = await startOpen();
    stt.sendPcm(new Uint8Array([1]));
    if (sockets[0]) sockets[0].bufferedAmount = MAX_BUFFERED_BYTES + 1;
    stt.sendPcm(new Uint8Array([2]));
    expect(sockets[0]?.sent).toEqual([new Uint8Array([1])]);
  });

  it('sends a keep-alive once audio has been idle long enough', async () => {
    await startOpen();
    timers.advance(KEEPALIVE_IDLE_MS + KEEPALIVE_TICK_MS);
    expect(sockets[0]?.sent).toContain(KEEPALIVE);
  });

  it('does not send a keep-alive while audio flows', async () => {
    const stt = await startOpen();
    for (let t = 0; t < 5; t++) {
      timers.advance(KEEPALIVE_TICK_MS);
      stt.sendPcm(new Uint8Array([t]));
    }
    expect(sockets[0]?.sent).not.toContain(KEEPALIVE);
  });

  it('closes the stream gracefully on stop and clears every timer', async () => {
    const stt = await startOpen();
    stt.stop();
    expect(sockets[0]?.sent).toEqual([CLOSE_STREAM]);
    expect(sockets[0]?.closedByClient).toBe(true);
    expect(timers.pending()).toBe(0);
  });

  it('refuses a second start while running', async () => {
    const stt = await startOpen();
    await expect(stt.start(handlers)).rejects.toThrow('already started');
  });

  it('can start again after stop', async () => {
    const stt = await startOpen();
    stt.stop();
    const restarted = stt.start(handlers);
    await tick();
    sockets[1]?.open();
    await expect(restarted).resolves.toBeUndefined();
  });

  it('opens nothing when stopped while waiting for the token', async () => {
    holdToken = true;
    const stt = make();
    const started = stt.start(handlers);
    stt.stop();
    releaseToken?.();
    await expect(started).rejects.toThrow('stopped');
    expect([sockets.length, timers.pending()]).toEqual([0, 0]);
  });

  it('closes a socket that is still connecting when stopped', async () => {
    const stt = make();
    void stt.start(handlers).catch(() => {});
    await tick();
    stt.stop();
    expect(sockets[0]?.closedByClient).toBe(true);
  });

  it('rejects start without reconnecting when the first connection fails', async () => {
    const stt = make();
    const started = stt.start(handlers);
    await tick();
    sockets[0]?.serverClose(1006);
    await expect(started).rejects.toThrow('closed before opening');
    timers.advance(RECONNECT_BASE_DELAY_MS * 10);
    await tick();
    expect([sockets.length, timers.pending()]).toEqual([1, 0]);
  });

  it('reconnects with exponential backoff after an unexpected close', async () => {
    await startOpen();
    sockets[0]?.serverClose(1011);
    timers.advance(RECONNECT_BASE_DELAY_MS - 1);
    await tick();
    expect(sockets).toHaveLength(1);
    timers.advance(1);
    await tick();
    expect(sockets).toHaveLength(2);
  });

  it('keeps streaming with keep-alive after a reconnect', async () => {
    await startOpen();
    sockets[0]?.serverClose(1011);
    await reconnectAndOpen(1);
    timers.advance(KEEPALIVE_IDLE_MS + KEEPALIVE_TICK_MS);
    expect(sockets[1]?.sent).toContain(KEEPALIVE);
  });

  it('gives up after repeated failures and reports once', async () => {
    await startOpen();
    sockets[0]?.serverClose(1011);
    for (let i = 1; i <= MAX_RECONNECTS; i++) {
      timers.advance(RECONNECT_BASE_DELAY_MS * 2 ** i);
      await tick();
      sockets[i]?.serverClose(1006);
      await tick();
    }
    expect(errors).toHaveLength(1);
    expect(timers.pending()).toBe(0);
  });

  it('can be started again after giving up', async () => {
    const stt = await startOpen();
    sockets[0]?.serverClose(1011);
    for (let i = 1; i <= MAX_RECONNECTS; i++) {
      timers.advance(RECONNECT_BASE_DELAY_MS * 2 ** i);
      await tick();
      sockets[i]?.serverClose(1006);
      await tick();
    }
    const restarted = stt.start(handlers);
    await tick();
    sockets.at(-1)?.open();
    await expect(restarted).resolves.toBeUndefined();
  });

  it('does not reset the retry budget for a server that drops before any result', async () => {
    await startOpen();
    for (let i = 0; i <= MAX_RECONNECTS; i++) {
      sockets[i]?.serverClose(1011);
      if (i < MAX_RECONNECTS) await reconnectAndOpen(i + 1);
    }
    expect(errors).toHaveLength(1);
  });

  it('ignores events from a replaced socket', async () => {
    await startOpen();
    const old = sockets[0];
    old?.serverClose(1011);
    await reconnectAndOpen(1);
    old?.receive(results('stale', true));
    old?.serverClose(1011);
    expect([segments, sockets.length]).toEqual([[], 2]);
  });

  it('never reconnects after stop', async () => {
    const stt = await startOpen();
    sockets[0]?.serverClose(1011);
    stt.stop();
    timers.advance(RECONNECT_BASE_DELAY_MS * 10);
    await tick();
    expect([sockets.length, tokenRequests]).toEqual([1, 1]);
  });
});
