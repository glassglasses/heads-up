import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KEEPALIVE_INTERVAL_MS,
  MAX_RECONNECTS,
  buildListenUrl,
  createDeepgramStt,
} from './deepgram.ts';
import { SOCKET_OPEN, type SocketLike, type TranscriptSegment } from './provider.ts';

class FakeSocket implements SocketLike {
  readyState = 0;
  binaryType = 'blob';
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  sent: unknown[] = [];
  closed = false;

  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {}

  send(data: unknown) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
    this.readyState = 3;
  }

  open() {
    this.readyState = SOCKET_OPEN;
    this.onopen?.(new Event('open'));
  }

  receive(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }

  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code, reason: 'test' } as CloseEvent);
  }
}

function results(transcript: string, isFinal: boolean) {
  return { type: 'Results', is_final: isFinal, channel: { alternatives: [{ transcript }] } };
}

describe('buildListenUrl', () => {
  const url = new URL(buildListenUrl(['Hyperliquid', 'Solana']));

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

  it('sends one keyterm parameter per term', () => {
    expect(url.searchParams.getAll('keyterm')).toEqual(['Hyperliquid', 'Solana']);
  });
});

describe('createDeepgramStt', () => {
  let sockets: FakeSocket[];
  let clock: number;
  let segments: TranscriptSegment[];
  let errors: Error[];

  const makeStt = () =>
    createDeepgramStt({
      getToken: () => Promise.resolve('jwt'),
      keyterms: ['Solana'],
      socketFactory: (url, protocols) => {
        const socket = new FakeSocket(url, protocols);
        sockets.push(socket);
        return socket;
      },
      now: () => clock,
    });

  const handlers = () => ({
    onSegment: (s: TranscriptSegment) => segments.push(s),
    onError: (e: Error) => errors.push(e),
  });

  const flush = async () => {
    for (let tick = 0; tick < 5; tick++) await Promise.resolve();
  };

  async function startOpen() {
    const stt = makeStt();
    const started = stt.start(handlers());
    await flush();
    sockets[0]?.open();
    await started;
    return stt;
  }

  beforeEach(() => {
    sockets = [];
    clock = 0;
    segments = [];
    errors = [];
  });

  afterEach(() => {
    vi.useRealTimers();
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

  it('ignores non-results messages', async () => {
    await startOpen();
    sockets[0]?.receive({ type: 'SpeechStarted' });
    expect(segments).toEqual([]);
  });

  it('forwards audio only while the socket is open', async () => {
    const stt = await startOpen();
    const chunk = new Uint8Array([1, 2]);
    stt.sendPcm(chunk);
    expect(sockets[0]?.sent).toEqual([new Uint8Array([1, 2])]);
  });

  it('sends a keep-alive when no audio was sent for the interval', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await startOpen();
    clock = KEEPALIVE_INTERVAL_MS;
    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS);
    expect(sockets[0]?.sent).toEqual([JSON.stringify({ type: 'KeepAlive' })]);
  });

  it('closes the stream gracefully on stop', async () => {
    const stt = await startOpen();
    stt.stop();
    expect(sockets[0]?.sent).toEqual([JSON.stringify({ type: 'CloseStream' })]);
    expect(sockets[0]?.closed).toBe(true);
  });

  it('reconnects after an unexpected close', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    await startOpen();
    sockets[0]?.drop(1011);
    await vi.runAllTimersAsync();
    expect(sockets).toHaveLength(2);
  });

  it('reports an error once reconnects are exhausted', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    await startOpen();
    for (let attempt = 0; attempt <= MAX_RECONNECTS; attempt++) {
      sockets.at(-1)?.drop(1011);
      await vi.runAllTimersAsync();
    }
    expect(errors).toHaveLength(1);
  });
});
