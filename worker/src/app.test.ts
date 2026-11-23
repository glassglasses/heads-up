import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import type { Env } from './env';
import { constantTimeEqual } from './middleware/app-key';

const env: Env = { APP_KEY: 'secret', RATE_LIMIT_PER_MINUTE: '2' };

function probeApp(now?: () => number) {
  const app = createApp(now ? { now } : {});
  app.get('/probe', (c) => c.json({ ok: true }));
  return app;
}

describe('health', () => {
  it('is public', async () => {
    const res = await createApp().request('/health', {}, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe('app key', () => {
  it('rejects missing key', async () => {
    const res = await probeApp().request('/probe', {}, env);
    expect(res.status).toBe(401);
  });

  it('rejects wrong key', async () => {
    const res = await probeApp().request('/probe', { headers: { 'x-app-key': 'nope' } }, env);
    expect(res.status).toBe(401);
  });

  it('fails closed when APP_KEY is unset', async () => {
    const res = await probeApp().request('/probe', { headers: { 'x-app-key': '' } }, {
      APP_KEY: '',
    } satisfies Env);
    expect(res.status).toBe(401);
  });

  it('accepts the right key', async () => {
    const res = await probeApp().request('/probe', { headers: { 'x-app-key': 'secret' } }, env);
    expect(res.status).toBe(200);
  });
});

describe('rate limit', () => {
  it('returns 429 past the limit and resets after the window', async () => {
    let t = 0;
    const app = probeApp(() => t);
    const req = () =>
      app.request(
        '/probe',
        { headers: { 'x-app-key': 'secret', 'cf-connecting-ip': '1.2.3.4' } },
        env,
      );
    expect((await req()).status).toBe(200);
    expect((await req()).status).toBe(200);
    const limited = await req();
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');
    t = 60_000;
    expect((await req()).status).toBe(200);
  });
});

describe('cors', () => {
  it('answers preflight with the app key header allowed', async () => {
    const res = await createApp().request(
      '/probe',
      {
        method: 'OPTIONS',
        headers: {
          origin: 'https://example.com',
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'x-app-key',
        },
      },
      env,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-headers')).toContain('x-app-key');
  });
});

describe('constantTimeEqual', () => {
  it('compares strings', () => {
    expect(constantTimeEqual('abc', 'abc')).toBe(true);
    expect(constantTimeEqual('abc', 'abd')).toBe(false);
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
  });
});
