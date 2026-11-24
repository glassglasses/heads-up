export interface Env {
  /** Secret, set with `wrangler secret put APP_KEY`. */
  APP_KEY: string;
  RATE_LIMIT_PER_MINUTE?: string;
  DEEPGRAM_API_KEY?: string;
  BINANCE_TESTNET_API_KEY?: string;
  BINANCE_TESTNET_SECRET?: string;
  ANTHROPIC_API_KEY?: string;
  FINNHUB_API_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  /** Numeric id of the group the bot posts to, e.g. -1001234567890. */
  TELEGRAM_CHAT_ID?: string;
  /** Hyperliquid TESTNET agent (API wallet) private key, 0x + 64 hex. Never a mainnet key. */
  HL_AGENT_KEY?: string;
  /** Address of the Hyperliquid testnet account the agent trades for. */
  HL_ACCOUNT?: string;
}

export interface AppEnv {
  Bindings: Env;
}
