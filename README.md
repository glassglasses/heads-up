# Heads Up

Hear it, see it, act on it. Heads Up is an [Even Realities G2](https://www.evenrealities.com/) plugin: when someone mentions a crypto asset or a stock in a conversation, your glasses show its price, its 24h change and one line on why it moved. One tap places an order on **Binance Spot Testnet**.

Built for the "Heads Up: Even Realities Hackathon" (track: Exchanges & Stocks).

> Testnet only. No real funds, no custody, not financial advice.

## Status

Work in progress during the hackathon week. Each section below says what runs today and what is still being built; the full design is in [`plan.md`](plan.md).

| Part                                                                   | State       |
| ---------------------------------------------------------------------- | ----------- |
| Plugin shell, display, gestures (simulator)                            | Done        |
| Asset lexicon (100 crypto, 27 tokenized stocks) and transcript matcher | Done        |
| Backend skeleton (auth, rate limit)                                    | Done        |
| Microphone, speech-to-text, listening modes                            | In progress |
| Price card, explanation line, testnet orders                           | Planned     |

## How it works (target design)

1. The glasses microphone streams audio to a speech-to-text service while the app is open.
2. A local detector finds assets in the transcript (100 crypto assets and 27 tokenized stocks listed on Binance, with spoken aliases and context checks for ambiguous words).
3. The card shows price and change from Binance market data, then a one-line explanation grounded in recent headlines.
4. Tap the card, tap again to confirm, and a testnet MARKET order is placed through the backend.

Design and research notes: [`plan.md`](plan.md).

## Privacy (target design, enforced as each part lands)

- Two listening modes: continuous, or on demand (long press opens a 10 s window).
- A marker shows on the glasses and the phone whenever audio is being sent.
- Audio is streamed to the speech-to-text provider with model-improvement opt-out and is never stored by Heads Up. Transcripts stay in memory on the phone; only detected asset symbols reach the backend.

## Setup

Requirements: Node 24, pnpm (version pinned in `package.json`).

```bash
pnpm install
pnpm test
```

Run the plugin in the Even Hub simulator:

```bash
pnpm --filter @heads-up/plugin dev        # Vite on :5173
pnpm --filter @heads-up/plugin simulate   # opens the simulator
```

Run the backend locally:

```bash
cp worker/.dev.vars.example worker/.dev.vars   # fill in the secrets
pnpm --filter @heads-up/worker dev
```

## Repository

| Path                 | What                                                                              |
| -------------------- | --------------------------------------------------------------------------------- |
| `plugin/`            | Even Hub plugin (Vite + TypeScript, `@evenrealities/even_hub_sdk`)                |
| `worker/`            | Cloudflare Worker backend (Hono): keys, market data, explanations, testnet orders |
| `packages/detector/` | Asset lexicon and transcript matcher (pure TypeScript)                            |

## Prior work

Built during the hackathon (from 2026-11-23). What existed before:

- The plugin started from the `asr` template of [even-realities/evenhub-templates](https://github.com/even-realities/evenhub-templates) (MIT, commit `8cb0135` of 2026-08-07), see `plugin/THIRD_PARTY_NOTICES.md`.
- Open-source libraries listed in the `package.json` files.
- Public APIs: Even Hub SDK, Binance market data and Spot Testnet, CoinGecko (lexicon generation only).

## License

MIT
