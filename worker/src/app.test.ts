import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import type { Env } from './env';
import { constantTimeEqual } from './middleware/app-key';
import { Hono } from 'hono';
import type { AppEnv } from './env';
import { MAX_TRACKED_IPS, rateLimit } from './middleware/rate-limit';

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

describe('rate limit isolation', () => {
  const headersFor = (ip: string) => ({ 'x-app-key': 'secret', 'cf-connecting-ip': ip });

  it('counts each IP separately', async () => {
    const app = probeApp(() => 0);
    const from = (ip: string) => app.request('/probe', { headers: headersFor(ip) }, env);
    await from('1.1.1.1');
    await from('1.1.1.1');
    expect((await from('1.1.1.1')).status).toBe(429);
    expect((await from('2.2.2.2')).status).toBe(200);
  });

  it.each([undefined, '0', '0.5', '-5', 'abc', '1e999'])(
    'uses the default of 120 per minute for the setting %s',
    async (setting) => {
      const app = probeApp(() => 0);
      const e: Env =
        setting === undefined
          ? { APP_KEY: 'secret' }
          : { APP_KEY: 'secret', RATE_LIMIT_PER_MINUTE: setting };
      const statuses: number[] = [];
      for (let i = 0; i < 121; i++) {
        statuses.push((await app.request('/probe', { headers: headersFor('3.3.3.3') }, e)).status);
      }
      expect([statuses.filter((s) => s === 200).length, statuses.at(-1)]).toEqual([120, 429]);
    },
  );
});

describe('rate limit memory', () => {
  function limiter(now: () => number) {
    let size = () => 0;
    const middleware = rateLimit(now, (state) => {
      size = state.size;
    });
    const app = new Hono<AppEnv>();
    app.use('*', middleware);
    app.get('/', (c) => c.text('ok'));
    const hit = (ip: string) =>
      app.request('/', { headers: { 'cf-connecting-ip': ip } }, { APP_KEY: 'k' });
    return { hit, size: () => size() };
  }

  it('never tracks more than the cap, even when every window is still active', async () => {
    const { hit, size } = limiter(() => 0);
    for (let i = 0; i < MAX_TRACKED_IPS + 50; i++)
      await hit(`10.0.${Math.floor(i / 250)}.${i % 250}`);
    expect(size()).toBe(MAX_TRACKED_IPS);
  });

  it('drops expired windows when the cap is reached', async () => {
    let t = 0;
    const { hit, size } = limiter(() => t);
    for (let i = 0; i < MAX_TRACKED_IPS; i++) await hit(`10.1.${Math.floor(i / 250)}.${i % 250}`);
    t = 60_000;
    await hit('192.168.0.1');
    expect(size()).toBe(1);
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
