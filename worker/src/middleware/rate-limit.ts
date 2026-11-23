import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';

interface Window {
  count: number;
  resetAt: number;
}

export const DEFAULT_LIMIT_PER_MINUTE = 120;
export const PRUNE_THRESHOLD = 1_000;
const WINDOW_MS = 60_000;

function pruneExpired(windows: Map<string, Window>, now: number) {
  for (const [ip, w] of windows) if (now >= w.resetAt) windows.delete(ip);
}

/** Per-isolate fixed window: enough to stop a leaked URL draining quotas, not a global limit. */
export function rateLimit(now: () => number = Date.now): MiddlewareHandler<AppEnv> {
  const windows = new Map<string, Window>();
  return async (c, next) => {
    const configured = Number(c.env.RATE_LIMIT_PER_MINUTE);
    const limit = configured > 0 ? configured : DEFAULT_LIMIT_PER_MINUTE;
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
    const t = now();
    if (windows.size >= PRUNE_THRESHOLD) pruneExpired(windows, t);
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
