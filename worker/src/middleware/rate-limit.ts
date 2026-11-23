import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';

interface Window {
  count: number;
  resetAt: number;
}

const DEFAULT_LIMIT = 120;
const WINDOW_MS = 60_000;

/** Per-isolate fixed window: enough to stop a leaked URL draining quotas, not a global limit. */
export function rateLimit(now: () => number = Date.now): MiddlewareHandler<AppEnv> {
  const windows = new Map<string, Window>();
  return async (c, next) => {
    const limit = Number(c.env.RATE_LIMIT_PER_MINUTE) || DEFAULT_LIMIT;
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
    const t = now();
    let w = windows.get(ip);
    if (!w || t >= w.resetAt) {
      w = { count: 0, resetAt: t + WINDOW_MS };
      windows.set(ip, w);
    }
    w.count++;
    if (w.count > limit) {
      c.header('retry-after', String(Math.ceil((w.resetAt - t) / 1000)));
      return c.json({ error: 'rate_limited' }, 429);
    }
    await next();
  };
}
