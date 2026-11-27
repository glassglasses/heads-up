import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AppEnv } from './env';
import { APP_KEY_HEADER, requireAppKey } from './middleware/app-key';
import { rateLimit } from './middleware/rate-limit';
import { hlOrderRoutes } from './routes/hl-order';
import { oddsRoute } from './routes/odds';
import { oddsSearchRoute } from './routes/odds-search';
import { orderRoutes } from './routes/order';
import { positionRoute } from './routes/position';
import { shareRoute } from './routes/share';
import { quoteRoute } from './routes/quote';
import { sttTokenRoute } from './routes/stt-token';
import { whyRoute } from './routes/why';
import type { Explain } from './lib/explainer';

export interface AppOptions {
  now?: () => number;
  fetch?: typeof fetch;
  explain?: Explain;
}

export function createApp(options: AppOptions = {}) {
  const app = new Hono<AppEnv>();

  // The plugin runs in a WebView whose origin is not documented, so CORS is
  // open and access control relies on the app key instead.
  app.use(
    '*',
    cors({
      origin: '*',
      allowHeaders: ['content-type', APP_KEY_HEADER],
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      maxAge: 600,
    }),
  );

  app.get('/health', (c) => c.json({ ok: true }));

  const api = new Hono<AppEnv>();
  api.use('*', rateLimit(options.now));
  api.use('*', requireAppKey());
  const upstream = options.fetch ?? ((input, init) => fetch(input, init));
  api.route('/', sttTokenRoute(upstream));
  api.route('/', quoteRoute(upstream, options.now ?? Date.now));
  api.route('/', orderRoutes({ fetch: upstream, now: options.now ?? Date.now }));
  api.route('/', hlOrderRoutes({ fetch: upstream, now: options.now ?? Date.now }));
  api.route('/', positionRoute({ fetch: upstream, now: options.now ?? Date.now }));
  api.route('/', shareRoute({ fetch: upstream, now: options.now ?? Date.now }));
  api.route('/', oddsRoute({ fetch: upstream, now: options.now ?? Date.now }));
  api.route('/', oddsSearchRoute({ fetch: upstream, now: options.now ?? Date.now }));
  api.route(
    '/',
    whyRoute({
      fetch: upstream,
      now: options.now ?? Date.now,
      ...(options.explain ? { explain: options.explain } : {}),
    }),
  );
  app.route('/', api);

  app.notFound((c) => c.json({ error: 'not_found' }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: 'internal' }, 500);
  });

  return app;
}
