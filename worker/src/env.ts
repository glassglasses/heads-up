export interface Env {
  /** Secret, set with `wrangler secret put APP_KEY`. */
  APP_KEY: string;
  RATE_LIMIT_PER_MINUTE?: string;
}

export interface AppEnv {
  Bindings: Env;
}
