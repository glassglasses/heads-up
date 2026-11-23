import { Hono } from 'hono';
import type { AppEnv } from '../env';

export const DEEPGRAM_GRANT_URL = 'https://api.deepgram.com/v1/auth/grant';
export const STT_TOKEN_TTL_SECONDS = 30;
const UPSTREAM_TIMEOUT_MS = 5_000;

interface GrantResponse {
  access_token?: unknown;
  expires_in?: unknown;
}

async function requestGrant(fetcher: typeof fetch, apiKey: string): Promise<GrantResponse | null> {
  try {
    const res = await fetcher(DEEPGRAM_GRANT_URL, {
      method: 'POST',
      headers: { authorization: `Token ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ttl_seconds: STT_TOKEN_TTL_SECONDS }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error('deepgram grant failed', res.status);
      return null;
    }
    return (await res.json()) as GrantResponse;
  } catch (err) {
    console.error('deepgram grant error', err instanceof Error ? err.name : 'unknown');
    return null;
  }
}

export function sttTokenRoute(fetcher: typeof fetch) {
  const route = new Hono<AppEnv>();
  route.get('/stt-token', async (c) => {
    c.header('cache-control', 'no-store');
    const apiKey = c.env.DEEPGRAM_API_KEY;
    if (!apiKey) return c.json({ error: 'stt_not_configured' }, 503);
    const grant = await requestGrant(fetcher, apiKey);
    if (typeof grant?.access_token !== 'string') return c.json({ error: 'stt_upstream' }, 502);
    return c.json({
      token: grant.access_token,
      expiresIn: typeof grant.expires_in === 'number' ? grant.expires_in : STT_TOKEN_TTL_SECONDS,
    });
  });
  return route;
}
