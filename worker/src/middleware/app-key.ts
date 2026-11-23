import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';

export const APP_KEY_HEADER = 'x-app-key';

export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

export function requireAppKey(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const expected = c.env.APP_KEY;
    const given = c.req.header(APP_KEY_HEADER) ?? '';
    if (!expected || !constantTimeEqual(given, expected)) {
      return c.json({ error: 'unauthorized' }, 401);
    }
    await next();
  };
}
