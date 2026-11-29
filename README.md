# Heads Up

Hear it, see it, act on it. Heads Up is an [Even Realities G2](https://www.evenrealities.com/) plugin: when someone mentions a crypto asset or a stock in a conversation, your glasses show its price, its 24h change and one line on why it moved. Tap, then confirm, to place an order on **Binance Spot Testnet**.

Built for the "Heads Up: Even Realities Hackathon" (track: Exchanges & Stocks). Submission text: [`docs/submission.md`](docs/submission.md). Demo script: [`docs/demo-script.md`](docs/demo-script.md).

> Testnet only. No real funds, no custody, not financial advice.

## Why glasses

Assets come up in conversation. On a call, in a Space or at a meetup, someone says "Solana is ripping" or "did you see Hyperliquid?". Checking means taking out a phone, opening an exchange app and searching: slow, and rude in the moment. Acting takes longer still.

Glasses fit that moment better than a phone:

- **Nothing to do to read.** The card arrives because the asset was said. Eyes stay up, hands stay free.
- **A glance is enough.** One card at a time on the 576x288 single-colour display: price, 24h change, a 24 h chart and one line on why it moved. It leaves by itself after 10 s.
- **Two taps to act.** A tap opens a confirm screen, a second tap places the testnet order, a swipe changes the amount.

## Judging criteria and where to check each one

| Criterion (weight)                  | What Heads Up does                                                                                                                                                                                                                                                                          | Where to check                                                                                                                                                                                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Usefulness on G2 (30%)              | An asset heard in a conversation becomes a card with no gesture: 100 crypto assets and 27 tokenized US stocks, by their spoken names. Ordinary words such as "link" or "apple" need a finance word nearby.                                                                                  | [`docs/evidence/2026-11-27-e2e-glasses.txt`](docs/evidence/2026-11-27-e2e-glasses.txt): the screens of a full run. `packages/detector/test/precision.test.ts` pins 97.0% precision and 91.4% recall on 60 sentences; `packages/detector/test/traps.test.ts` covers the ambiguous words. |
| Read and write (25%)                | Read: Binance price, 24h change and candles, the testnet position with its PnL, Polymarket odds on the card or by voice. Write: a MARKET order on Binance Spot Testnet after tap and confirm, a long on Hyperliquid testnet as a second venue, a share or a price alert posted to Telegram. | `worker/src/routes/order.ts` and `plugin/src/order/flow.ts` with their tests. [`docs/evidence/`](docs/evidence/README.md): the confirm screen, the position read from the testnet account, live quotes and odds. Fills on the testnets: Status table below.                             |
| Technical execution (20%)           | 697 tests; CI on every PR, with the package built on Linux, macOS and Windows. A lost order response is polled, never resent. The package build refuses to bundle a secret. Provider keys exist only in the backend.                                                                        | [`docs/evidence/2026-11-27-clean-clone.md`](docs/evidence/2026-11-27-clean-clone.md): every check on fresh clones under Node 24, 22 and 20. `.github/workflows/ci.yml`. The guarantees table in [`AGENTS.md`](AGENTS.md) maps each guarantee to its code and tests.                     |
| UX for display and voice (15%)      | Three zones on the display: a dim status bar with the microphone state, a framed card, a hint bar that names the gesture available. Rising candles are filled and falling ones hollow, since the display has one colour. Assets need no wake word, and "odds on PSG" asks Polymarket.       | Captures below and in [`docs/evidence/`](docs/evidence/README.md). Frame limits are tested in `plugin/src/cards/format.test.ts` and `plugin/src/odds/format.test.ts`. Gestures table below.                                                                                             |
| Business potential and safety (10%) | Audience and what a product still needs: section before Setup. Testnet only, a confirm step before any order, an exposure cap on Hyperliquid, a notice before the first listening, an on-demand mode, no audio stored.                                                                      | Privacy section below. `worker/src/routes/hl-order.test.ts` (cap), `plugin/src/app/heads-up.test.ts` (nothing is sent before the notice is accepted), `plugin/scripts/package-checks.test.ts` (no secret in the package).                                                               |

## Status

| Part                                                                     | State                                                                                                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Glasses display, gestures, card history                                  | Built, verified in the simulator                                                                                         |
| Asset detection: 100 crypto assets and 27 tokenized US stocks on Binance | Built, measured (below)                                                                                                  |
| Price card from Binance market data                                      | Built, verified in the simulator with live prices, and live through the deployed Worker                                  |
| 24 h chart on the card (image container)                                 | Built, verified in the simulator with live data; image format to confirm on the glasses                                  |
| Testnet order: tap, confirm, place, poll, result                         | Built; real MARKET orders filled on the Spot Testnet through the local and the deployed Worker (2026-11-24)              |
| "Why it moved" line from news (Finnhub + Claude Haiku 5.5)               | Built; checked live through the deployed Worker: cites a real headline, flat and no-catalyst paths included (2026-11-24) |
| Microphone streaming to Deepgram, listening modes                        | Built; a 30 s token minted by the deployed Worker opened a real nova-3 session (silence only); real speech still to run  |
| Testnet position and PnL on the card                                     | Built; checked live after a real fill: quantity and average cost read back from the testnet account (2026-11-24)         |
| Telegram share from the phone                                            | Built; a share and a price alert posted to the team group by the deployed Worker (2026-11-24)                            |
| Polymarket odds by voice: "odds on PSG"                                  | Built; verified in the simulator with scripted input, and live through the deployed Worker (2026-11-27)                  |
| Hyperliquid testnet order (second venue, perps)                          | Built; checked live with an approved API wallet: a real IOC long filled through the deployed Worker (2026-11-25)         |
| Packaging as `.ehpk`                                                     | Built: packaged against the deployed backend, no bundled secrets (2026-11-24, rebuilt 2026-11-27 with the spoken odds)   |

Still not verified live: speech from a real microphone, and everything on real G2 glasses. The Worker runs on Cloudflare; market data must come from `api-gcp.binance.com` there (#88).

## How it works

1. **Listen**: the glasses microphone streams 16 kHz audio to Deepgram (Nova-3) with a 30 s token minted by the backend, so the plugin never holds a provider key. Up to 100 asset names (Deepgram's limit) are sent as key terms to help recognition.
2. **Recognize**: a local detector matches the transcript against a lexicon generated from Binance pairs, with spoken aliases ("bitcoin", "b t c", "nvidia"). Ambiguous words (link, one, apple, near...) only count with a finance word nearby. A card appears on a final result or on two agreeing interim results.
3. **Show**: one card at a time on the 576x288 display, split into a dim status bar (microphone, history position), a framed card and a dim hint bar with the available gesture. The frame holds symbol, name, price and 24h change on the left, 24 hourly candles on the right (rising candles filled, falling ones hollow, since the display has a single colour) with a dashed line at the price 24 h ago, then the explanation line. If the testnet account holds the asset, the card also shows the quantity and the PnL at the current price, computed from the account's own trades at average cost. Swipe to browse earlier cards.
4. **Explain**: the backend fetches recent headlines and asks Claude Haiku 5.5 for a one-line reason that must point to one of them and may only use numbers from it; otherwise the card shows "no clear catalyst". Moves under 1.5% show "flat over 24h" without asking the model. If news or the model is unavailable, the card simply has no explanation line. The price never comes from the model.
5. **Act**: tap shows "Buy $50 SOL on Binance testnet?", tap again places a MARKET order. The amount ($25, $50 or $100) and the venue (Binance spot testnet or Hyperliquid perps testnet) are settings on the phone screen, and a swipe up or down on the confirm screen moves the amount between $25, $50 and $100 (long press cancels); an open confirm screen keeps the amount and venue it shows. On Hyperliquid the order is an immediate-or-cancel long at most 5% above the mid, so it fills like a market order with bounded slippage; the backend refuses it if the account's open positions plus the order would exceed $500 of notional. If the response is lost, the plugin polls the order instead of sending it again. An execution opens a receipt on the phone with the exchange order ID when available, Binance trade IDs, or links to the matching Hyperliquid Testnet transactions. The latest receipt can be reopened while the app is running.
6. **Odds**: the card also shows the live Polymarket market about the asset, read-only, e.g. "Polymarket 11%: Will Solana dip to $40 by December 31, 2026?". The backend searches Polymarket's public API by the asset name and keeps the most traded open yes/no market that mentions the asset and is still undecided (yes between 5% and 95%). There is no betting: Polymarket's testnet, the NEX Sandbox on Polygon Amoy, only opens after an approved access request (allowlisted IP or AWS PrivateLink), and its exchange contracts only let a designated operator match orders.
7. **Ask for odds**: say "odds on" and a subject, for example "what are the odds on PSG" or "odds on the Lakers game tonight". The glasses answer from Polymarket, read-only. If the subject is a team with an open match, they show the next match, its kick-off in the phone's time zone and the probability of each outcome; otherwise the most traded open yes/no market that mentions the subject, or a short "no open market" message. An abbreviation such as "PSG" is resolved through Polymarket's team list, because matches are titled with full club names. A candle chart follows the side you asked about (the first one listed when the subject names neither) over the last week of its Polymarket price, with its move in points. The screen closes after 10 s (4 s for "no open market"), on any gesture, or when a card arrives; an answer that comes back after a newer card or alert is dropped. Limits: the phrase must be in English; a nickname Polymarket does not list ("Man City") falls back to a market that mentions it; and when several matches carry the name, one that trades less than a quarter of the busiest is passed over, which favours the well-known club.
8. **Share**: the phone screen (dark companion page) lists the last five cards as tiles with price, colored 24h change and the same 24 h chart; "Share to Telegram" posts the asset with its Binance price and 24h change to a group through a bot. The backend accepts only a pair from the lexicon and writes the message itself, so the bundled app key cannot be used to post free text.
9. **Alert**: "Alert +/-3%" on a phone tile watches the asset from its current price. Every 30 s the plugin checks the Binance quote; on a 3% move either way the glasses show the alert (it closes after 8 s, on any gesture or when a new card arrives; an order screen takes priority) and the backend posts it to the Telegram group. The start price comes from the plugin, so the backend recomputes the move from Binance and refuses to post unless it is between 2.5% and 15%. Alerts live while the app runs, up to five at a time.

![SOL card with candles and Polymarket odds, in the Even Hub simulator](docs/screenshots/m6-sim-sol.png)
![NVDA tokenized stock card, in the Even Hub simulator](docs/screenshots/m6-sim-nvda.png)
![Order confirm screen with the gesture hint bar](docs/screenshots/m6-framed-confirm.png)
![The 288x80 candle image sent to the glasses, live SOL data](docs/screenshots/m6-candles.png)
![Answer to "what are the odds on PSG": next match, outcomes and a one-week chart, live Polymarket data in the simulator](docs/screenshots/m6-odds-match.png)
![Answer to "odds on the Fed": the most traded open market and its chart, live Polymarket data in the simulator](docs/screenshots/m6-odds-market.png)

<img src="docs/screenshots/m6-phone.png" alt="Phone companion page with transcript, recent cards and settings" width="300">

Design, research and every deviation from the design: [`plan.md`](plan.md) (section 12 summarizes what is built).

## Gestures

|                               | Tap                      | Swipe up / down | Long press                                                                     | Double tap                 |
| ----------------------------- | ------------------------ | --------------- | ------------------------------------------------------------------------------ | -------------------------- |
| Live card                     | open the testnet confirm | card history    | continuous mode: listen on or off; on-demand mode: open or close a 10 s window | exit (system confirmation) |
| Card from history             | -                        | card history    | same as above                                                                  | exit (system confirmation) |
| Confirm screen                | place the order          | change amount   | cancel                                                                         | exit (system confirmation) |
| Order being placed or checked | -                        | -               | -                                                                              | exit (system confirmation) |
| Result screen                 | close                    | close           | close                                                                          | exit (system confirmation) |

## Privacy

- Two listening modes, chosen on the phone: continuous, or on demand (long press opens a 10 s window).
- `mic on` / `mic off` on the glasses and a status on the phone show whether audio is being sent; the marker changes only once the microphone has actually switched.
- The microphone also hears the people you are talking with. The first launch with the microphone shows a notice on the phone that says so and asks you to tell them. Until you accept it, Heads Up requests no speech-to-text token, opens no connection to Deepgram and leaves the microphone off, and the glasses only point to the phone.
- Audio goes straight from the phone to Deepgram with model-improvement opt-out and is never stored by Heads Up. Deepgram's documentation says data from opted-out requests is retained only for the time needed to process the request ([Model Improvement Partnership Program](https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program)); it gives no period in days. Transcripts stay in memory on the phone. The backend receives the detected asset (symbol, name, trading pair) and its 24h change, order details when you confirm, and the subject of an "odds on" question: at most four words that follow the phrase, whoever says it near the glasses. If the speaker stops right after "odds on", the subject is taken from the next sentence, only within 5 s and only when that sentence is six words or shorter. The backend passes that subject to Polymarket's search and does not log it. It never receives audio or the rest of the transcript.

<img src="docs/screenshots/m6-listening-notice-phone.png" alt="First-launch listening notice on the phone" width="300">

![The glasses while the listening notice waits on the phone](docs/screenshots/m6-listening-notice.png)

## Measured

| What                                                                                                | Result                                                        |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Detector on 60 annotated sentences (30 with assets, 30 everyday sentences built on ambiguous words) | 97.0% precision, 91.4% recall                                 |
| Detector speed                                                                                      | well under 5 ms per transcript fragment                       |
| End-to-end simulator run (`pnpm --filter @heads-up/plugin e2e`)                                     | 14/14 steps pass with live Binance prices and Polymarket data |
| Tests                                                                                               | 697 (detector 64, worker 251, plugin 382), CI on every PR     |

Dated outputs behind these figures and behind a live run are in [`docs/evidence/`](docs/evidence/README.md).

The sentences were written by us, not transcribed from real speech, so precision on live transcripts will be lower. With `?debug=1`, the plugin logs p50 and p90 every 30 s for five stages: audio sent to interim transcript, audio sent to final transcript, transcript to card, card to price, card to explanation. Audio-to-transcript times are matched from Deepgram's `start` and `duration` against the audio actually sent. One simulator run of `pnpm --filter @heads-up/plugin e2e` (scripted input, local Worker, 3 cards) logged card to price p50 1,118 ms and p90 1,119 ms: too few samples to be more than an order of magnitude. The speech-to-text stages need the Deepgram key.

## Who it is for, and what a product still needs

Heads Up is for active crypto and stock traders who spend their day in calls, Spaces and meetups, and want to check, and sometimes act, without leaving the conversation.

This build proves the loop on testnet. What separates it from a product is known:

- **One shared account.** Every wearer of this build trades on one Binance Spot Testnet account, the team's, whose keys stay in the backend. The position and the PnL on a card are that account's. Per-user exchange keys through a pairing code are the next step; the hackathon rules point to that flow because Google sign-in does not work in the WebView.
- **No real money.** Orders only go to testnets. Real-money orders, custody and wallets are out of scope.
- **Foreground only.** The plugin listens and alerts while the app is open; the platform gives it no background execution.
- **English only**, for asset names and for "odds on".
- **Running costs** come from speech-to-text per minute of listening, one small model call per explained card and the news API. Quotes, odds and testnet orders use public or testnet APIs.

## Setup

Requirements: Node 24, pnpm (version pinned in `package.json`).

```bash
pnpm install
pnpm test
```

Copy `worker/.dev.vars.example` to `worker/.dev.vars` and set `APP_KEY` plus any provider keys you have. For Telegram, create a bot with @BotFather, add it to the group, and set `TELEGRAM_BOT_TOKEN` and the numeric `TELEGRAM_CHAT_ID` (e.g. `-1001234567890`, not `@name`). For Hyperliquid testnet, create an API wallet at `app.hyperliquid-testnet.xyz`, set `HL_AGENT_KEY` to its private key and `HL_ACCOUNT` to the account address, and set 1x isolated leverage for the assets you trade there. Testnet only.

Start the local Cloudflare Worker at `http://localhost:8787`.

```sh
pnpm --filter @heads-up/worker dev
```

To run the plugin in the Even Hub simulator without provider keys, create `plugin/.env.local` with the same `APP_KEY` as the Worker.

```dotenv
VITE_API_BASE_URL=http://localhost:8787
VITE_APP_KEY=<same as APP_KEY>
VITE_STT_MODE=scripted
```

Start the dev server and run the simulator in another terminal.

```sh
pnpm --filter @heads-up/plugin dev
pnpm --filter @heads-up/plugin exec evenhub-simulator 'http://localhost:5173/?demo=1&debug=1' --automation-port 9898
```

Tap once on the idle screen to start the scripted conversation, which ends on "what are the odds on PSG"; type sentences on the phone panel to try your own. With a Deepgram key, set `VITE_STT_MODE=deepgram` to use the microphone.

End-to-end check (simulator running as above): `pnpm --filter @heads-up/plugin e2e`. Keep the simulator window visible: with the window hidden, the scripted conversation stopped after its first line and resumed as soon as the window was brought to the front, which we attribute to macOS suspending the WebView's timers (observed, not confirmed by a timer probe).

### Package for Even Hub

Add the deployed Worker origin to the `network` whitelist in `plugin/app.json`. The packaging script validates the HTTPS URL, whitelist, app key and Deepgram mode, then scans the bundle for secrets before writing `plugin/heads-up.ehpk`. Replace the example URL and `change-me` with the deployed Worker URL and its app key.

#### macOS and Linux (zsh or Bash)

```sh
VITE_API_BASE_URL='https://your-worker.example.com' \
VITE_APP_KEY='change-me' \
VITE_STT_MODE=deepgram \
pnpm --filter @heads-up/plugin run pack
```

#### Windows (PowerShell)

```powershell
$env:VITE_API_BASE_URL = 'https://your-worker.example.com'
$env:VITE_APP_KEY = 'change-me'
$env:VITE_STT_MODE = 'deepgram'
pnpm --filter @heads-up/plugin run pack
```

## Repository

| Path                 | What                                                                         |
| -------------------- | ---------------------------------------------------------------------------- |
| `plugin/`            | Even Hub plugin: display, gestures, speech-to-text client, cards, order flow |
| `worker/`            | Cloudflare Worker (Hono): STT tokens, quotes, explanations, testnet orders   |
| `packages/detector/` | Asset lexicon generator and transcript matcher (pure TypeScript)             |
| `docs/`              | Screenshots, demo script, submission text                                    |

## Prior work

Built during the hackathon (from 2026-11-23). What existed before:

- The plugin started from the `asr` template of [even-realities/evenhub-templates](https://github.com/even-realities/evenhub-templates) (MIT, commit `8cb0135` of 2026-08-07), see `plugin/THIRD_PARTY_NOTICES.md`.
- Open-source libraries listed in the `package.json` files.
- Public APIs: Even Hub SDK, Binance market data and Spot Testnet, Deepgram, Finnhub, Anthropic, Polymarket (public read endpoints), CoinGecko (lexicon generation only).

## License

MIT
