import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';

interface Window {
  count: number;
  resetAt: number;
}

export interface RateLimiterState {
  size(): number;
}

const DEFAULT_LIMIT_PER_MINUTE = 120;
export const MAX_TRACKED_IPS = 1_000;
const WINDOW_MS = 60_000;

function limitFrom(raw: string | undefined): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_LIMIT_PER_MINUTE;
}

/** Per-isolate fixed window: enough to stop a leaked URL draining quotas, not a global limit. */
export function rateLimit(
  now: () => number = Date.now,
  expose?: (state: RateLimiterState) => void,
): MiddlewareHandler<AppEnv> {
  const windows = new Map<string, Window>();
  let lastSweep = 0;
  expose?.({ size: () => windows.size });

  const makeRoom = (t: number) => {
    if (windows.size < MAX_TRACKED_IPS) return;
    if (t - lastSweep >= WINDOW_MS) {
      lastSweep = t;
      for (const [ip, w] of windows) if (t >= w.resetAt) windows.delete(ip);
    }
    // Map keeps insertion order, so the first key is the oldest window.
    while (windows.size >= MAX_TRACKED_IPS) {
      const oldest = windows.keys().next().value;
      if (oldest === undefined) break;
      windows.delete(oldest);
    }
  };

  return async (c, next) => {
    const limit = limitFrom(c.env.RATE_LIMIT_PER_MINUTE);
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
    const t = now();
    let w = windows.get(ip);
    if (!w || t >= w.resetAt) {
      windows.delete(ip);
      makeRoom(t);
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
