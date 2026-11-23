export interface Env {
  /** Secret, set with `wrangler secret put APP_KEY`. */
  APP_KEY: string;
  RATE_LIMIT_PER_MINUTE?: string;
  DEEPGRAM_API_KEY?: string;
  BINANCE_TESTNET_API_KEY?: string;
  BINANCE_TESTNET_SECRET?: string;
  ANTHROPIC_API_KEY?: string;
  FINNHUB_API_KEY?: string;
}

export interface AppEnv {
  Bindings: Env;
}
