import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { DEEPGRAM_GRANT_URL, STT_TOKEN_TTL_SECONDS } from './stt-token';

const env: Env = { APP_KEY: 'secret', DEEPGRAM_API_KEY: 'dg-key' };
const headers = { 'x-app-key': 'secret' };

function appWith(upstream: Response) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(upstream);
  return { app: createApp({ fetch: fetcher }), fetcher };
}

describe('GET /stt-token', () => {
  it('requires the app key', async () => {
    const { app, fetcher } = appWith(Response.json({ access_token: 'jwt' }));
    const res = await app.request('/stt-token', {}, env);
    expect(res.status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('mints a short-lived token with the master key kept server-side', async () => {
    const { app, fetcher } = appWith(Response.json({ access_token: 'jwt', expires_in: 30 }));
    const res = await app.request('/stt-token', { headers }, env);
    expect(await res.json()).toEqual({ token: 'jwt', expiresIn: 30 });
    expect(fetcher).toHaveBeenCalledWith(DEEPGRAM_GRANT_URL, {
      method: 'POST',
      headers: { authorization: 'Token dg-key', 'content-type': 'application/json' },
      body: JSON.stringify({ ttl_seconds: STT_TOKEN_TTL_SECONDS }),
    });
  });

  it('is never cached', async () => {
    const { app } = appWith(Response.json({ access_token: 'jwt' }));
    const res = await app.request('/stt-token', { headers }, env);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('answers 503 when the Deepgram key is not configured', async () => {
    const { app } = appWith(Response.json({}));
    const res = await app.request('/stt-token', { headers }, { APP_KEY: 'secret' });
    expect(res.status).toBe(503);
  });

  it('answers 502 when Deepgram refuses', async () => {
    const { app } = appWith(new Response('nope', { status: 403 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await app.request('/stt-token', { headers }, env);
    expect(res.status).toBe(502);
  });

  it('answers 502 when the grant has no token', async () => {
    const { app } = appWith(Response.json({ expires_in: 30 }));
    const res = await app.request('/stt-token', { headers }, env);
    expect(res.status).toBe(502);
  });
});
