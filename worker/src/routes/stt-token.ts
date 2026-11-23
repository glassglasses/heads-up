import { Hono } from 'hono';
import type { AppEnv } from '../env';

export const DEEPGRAM_GRANT_URL = 'https://api.deepgram.com/v1/auth/grant';
export const STT_TOKEN_TTL_SECONDS = 30;

interface GrantResponse {
  access_token?: unknown;
  expires_in?: unknown;
}

export function sttTokenRoute(fetcher: typeof fetch) {
  const route = new Hono<AppEnv>();
  route.get('/stt-token', async (c) => {
    const apiKey = c.env.DEEPGRAM_API_KEY;
    if (!apiKey) return c.json({ error: 'stt_not_configured' }, 503);
    const res = await fetcher(DEEPGRAM_GRANT_URL, {
      method: 'POST',
      headers: { authorization: `Token ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ttl_seconds: STT_TOKEN_TTL_SECONDS }),
    });
    if (!res.ok) {
      console.error('deepgram grant failed', res.status);
      return c.json({ error: 'stt_upstream' }, 502);
    }
    const body = (await res.json()) as GrantResponse;
    if (typeof body.access_token !== 'string') return c.json({ error: 'stt_upstream' }, 502);
    c.header('cache-control', 'no-store');
    return c.json({
      token: body.access_token,
      expiresIn: typeof body.expires_in === 'number' ? body.expires_in : STT_TOKEN_TTL_SECONDS,
    });
  });
  return route;
}
