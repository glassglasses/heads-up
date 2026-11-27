# Heads Up - Spec

Even G2 plugin: when a crypto asset or a tokenized US stock is mentioned in a conversation, a card appears on the glasses with its price, its change, one line explaining why it moved, and a one-tap testnet order on Binance.

Implementation status and measured numbers: see section 12 (Implementation notes) at the end of this document.

- Repo: https://github.com/glassglasses/heads-up (private for now, **must be public at submission** [H1])
- Hackathon: "Heads Up: Even Realities Hackathon" (Even Realities, TVM Ventures, Daos Hub), online, 10,000 USD pool plus up to 10 pairs of G2 [H1]
- Deadline: 2026-11-29 23:59 Dubai time (20:59 UTC+1). Judging Nov 30 - Dec 1. Demo Day Dec 3 at Daos Hub, Dubai, remote possible [H1]
- Main track: **03 · Exchanges & Stocks**, core integration on **Binance** [H1]
- Team constraints: solo, simulator only (no physical G2)

Citation keys: [P*] papers, [G*] GitHub projects, [D*] platform and vendor docs, [H*] hackathon. Full list in section 11. Claims marked "abstract-level" were checked against the paper's abstract or project page only, not the full text.

---

## 1. Problem and value proposition

On a call, in a Twitter Space, at a meetup or a dinner, someone says "Solana is ripping" or "did you see Hyperliquid?". Checking means pulling out a phone, opening an exchange app, searching the asset: rude in the moment and slow. Acting on it takes even longer. No existing G2 app reacts to what is **said** (section 2.1).

Heads Up listens, recognizes the asset, and shows a card with zero interaction. One tap turns it into a testnet order:

```
SOL  Solana                 187.40 USD   +6.2%
ETF inflow report lifts large caps
tap: buy $50 (testnet)   swipe: history
```

```
Buy $50 SOL on Binance testnet?
tap: confirm   swipe: cancel     (8 s)
```

Who it is for: active crypto traders who spend their day in calls, Spaces and group chats, and want to check and act without breaking the conversation.

What it is not: a real-money trading tool. Testnet only, no user funds held, no financial advice [H1].

## 2. Hackathon fit

### 2.1 Rules that shape the design [H1]

| Rule | Consequence |
|---|---|
| Core integration on the track's apps (Binance, OKX, Bybit, Coinbase, Interactive Brokers) | Binance is the core: market data and testnet orders. Other tools allowed on top (STT, LLM, news). |
| Testnet, paper trading or read-only only. No user funds. No financial advice | Orders go to Binance Spot Testnet only. Disclaimer on the phone screen and in the README. |
| Respect the privacy of people whose messages you show | Privacy design in section 6.10 (two listening modes, nothing stored). |
| Never ship API keys in the app. Calls whitelisted and CORS | All keys in the backend Worker (section 6.9). |
| Google sign-in does not work in the WebView. Use a login page or pairing code | Demo uses a server-side testnet key. Per-user keys through a pairing code are future work. |
| Build during the hackathon, say what existed before Nov 23 | README "Prior work" section: official template [G1], libraries. |
| Public repo with setup README, demo video up to 3 min, short description, optional feature requests and `.ehpk` | Deliverables in milestone M6. |
| One cash prize per project. A second track only if the flow genuinely connects apps from two tracks | Second track (Messaging, via Telegram share) only if the Telegram flow is real. "Best Telegram integration" special prize is open to all tracks. |

### 2.2 Judging criteria and how we score [H1]

| Criterion | Weight | Our answer |
|---|---|---|
| Usefulness on G2 | 30% | A real moment (an asset comes up in conversation) where glasses beat the phone. Zero taps to read. |
| Read and write | 25% | Read: the card arrives by itself. Write: one tap places a testnet order with a smart default amount, ring or temple tap to confirm. |
| Technical execution | 20% | End-to-end pipeline, tested detector, CI, measured latency. |
| UX for display and voice | 15% | 3-line card, centered, short, voice-triggered. |
| Business potential and safety | 10% | Trader audience. Testnet only, confirm step, idempotent orders, no audio or transcript stored. |

### 2.3 Competition (26 builds as of 2026-11-23) [H1]

- **Messaging & News (~14)**: almost all do Telegram triage with AI-drafted replies.
- **Crypto & DeFi (~8)**: tickers, Polymarket odds, paper trading, Hyperliquid liquidation risk.
- **Exchanges & Stocks (2)**: two Binance tickers, read-only.

Differentiation: the only build that **listens** (speech-triggered), and the only Exchanges build that both **explains** a move and lets you **act** on it in one tap.

## 3. State of the art

### 3.1 Open source (GitHub)

| Project | License | Takeaway |
|---|---|---|
| even-realities/evenhub-templates, `asr/` template [G1] | MIT | Official mic-to-STT scaffold. Starting point for the plugin. Documented pitfall: `CLICK_EVENT` is 0 and protobuf omits zero-value fields. |
| even-realities/everything-evenhub [G2] | MIT | Official skills (`/sdk-reference`, `/build-and-deploy`). API reference. |
| FJiangArthur/Even-G2-Intelligence ("Helix G2") [G3] | MIT | Closest concept: listens to conversation, shows ephemeral cards (concept, fact check). Multi-provider STT (OpenAI, Deepgram nova-3, Soniox). Reference for card UX and display handling. No finance. |
| nickustinov/stt-even-g2 [G4] | none | Smallest true streaming example: `audioPcm` to a Soniox WebSocket. Read only, no license, do not copy. |
| XXXStars0/STT_G2_Demo [G5] | none | Deepgram streaming plus keyword detection on G2. Prior art for detection. |
| tntpsu/even-voice-shim [G6] | MIT | Measured 1.0 to 1.4 s end-to-end for non-streaming push-to-talk (PCM, VAD, Worker, Deepgram). Upper bound to beat. |
| fabioglimb/even-market [G7], gracereel/market-intel-g2 [G8], ARNLTony/even-g2-crypto-ticker [G9] | various | G2 finance apps: watchlists, Cloudflare Worker proxy, Binance WebSocket, Finnhub. None listens to speech, none places orders. |
| fabioglimb/even-toolkit [G10] | MIT | Utilities including pixel-accurate text layout. Useful for the card. |
| nickustinov/even-g2-notes [G11], pangoleen/awesome-even-realities-g2 [G12] | - | Community documentation and app index. |
| StephanAkkerman/stock-recognizer [G13] | MIT | Regex plus GLiNER for tickers in text (Python). Inspiration only, not usable in the WebView. |
| koa-fin/sep [G14], AI4Finance-Foundation/FinGPT [G15] | none / MIT | Research-grade LLM explanations of stock moves. No ready-made "why is it moving" tool was found. |

Findings:
- No existing project combines asset detection in speech with a price card and an order. The niche is open.
- Soniox is the most common STT choice in the G2 community, Deepgram the second [G12].
- The official template advises keeping display writes to about one every 120 ms because of the BLE queue [G1].

### 3.2 Research

| Reference | Design consequence |
|---|---|
| Liu et al., *Visual Captions*, CHI 2023 [P1] | Visuals suggested on the fly during speech: 83% of 89 participants preferred having them. Preferred proactivity depended on the social scenario, hence two listening modes. |
| Fujimoto, *ChatAR*, arXiv 2025 [P2] | Keywords extracted from conversation, LLM-generated info on an HMD. Closest analogue. Abstract-level. |
| Chen et al., *LlamaPIE*, ACL Findings 2025 [P3] | A small model decides whether to respond, a larger one generates. We reuse the split: a local detector gates, the LLM runs only afterwards. Abstract-level. |
| Pu et al., *ProMemAssist*, UIST 2025 [P4] | Interrupt when the cost is lowest. Short cards, one at a time. Abstract-level. |
| Ofek et al., CHI 2013 [P5] | Visual delivery was the least disruptive to a conversation. Participants preferred one piece of information at a time. Abstract-level. |
| Rhodes, *Remembrance Agent*, 1997 [P6] | One-line suggestions the user can ignore, never taking over the display. |
| Rzayev et al., CHI 2018 [P7] | Top-right text raised workload and lowered comprehension (N=24). Card centered or low, static text. Abstract-level. |
| Jain et al., ASSETS 2018 [P8] | Captions on a HoloLens distracted 4 of 10 participants while walking. Keep the card short and transient. |
| Plabst et al., VRST 2025 [P9] | Five-day field study of notifications on smart glasses: glanceability valued, privacy, distraction and social acceptability were the main barriers. Supports the on-demand mode and visible listening state. |
| Szymanski et al., ACL 2023 [P10] | ASR mangles entity names in spontaneous speech. Requires fuzzy matching and vocabulary biasing on the STT side. |
| Ding et al., *JEL*, IAAI 2021 [P11] | Financial entity linking needs character-level matching plus context, not a plain dictionary. Abstract-level. |
| Kang and Liu, arXiv 2023 [P12] | LLMs hallucinate on finance and historical prices. Price always comes from an API, never the LLM. Abstract-level. |
| Ploutos, arXiv 2024 [P13] | Protocol for checking faithfulness of an explanation to its sources. The LLM cites the headline it used, otherwise "no clear catalyst". Abstract-level. |

Gap: no study found gives a verified acceptable latency for a glasses card during conversation. We set an internal target (section 7.8), which is a choice, not an evidence-based threshold.

## 4. Scope

### 4.1 MVP (must be in the video)

1. Two listening modes (section 6.10): continuous, and on demand (long press, 10 s window).
2. Streaming transcription (glasses mic in the plugin, Mac mic in the simulator).
3. Detection of 100 crypto assets and 27 tokenized US stocks listed on Binance (`<TICKER>BUSDT` pairs), names and spoken aliases.
4. Card: symbol, name, price and 24h change from Binance.
5. "Why" line generated from recent headlines, with a "no clear catalyst" fallback.
6. **Write**: one tap opens a confirm screen "Buy $50 X on Binance testnet?", tap confirms, swipe or 8 s timeout cancels. Result shown on the glasses (filled, price, testnet balance).
7. Session history: swipe through cards seen.
8. Phone screen: listening state, live transcript, mode, default order amount, testnet balance, disclaimer.

### 4.2 If time allows

- Card shows the testnet position and PnL on the heard asset.
- Amount choice ($25 / $50 / $100) as a phone setting, shown on the confirm screen.
- Sell side ("Sell all SOL on testnet?").
- Telegram share (a button in the phone's card history posts the card to a group via a bot). Would justify a second track and the Telegram prize only if the flow is genuinely useful.
- End-of-session summary: assets mentioned and orders placed.

### 4.3 Out of scope

Real-money orders, holding user funds, wallets, background alerts (impossible: foreground-only [D1][H1]), non-English detection, speaker identification (naming who spoke), per-user exchange login.

## 5. Platform constraints (Even Hub SDK) [D1][D2][D3][H1]

- The plugin is a web app in a WebView inside the Even Realities App. The glasses only display. One app on screen at a time. When the user switches away, the app cannot show anything; the WebView is suspended and WebSockets drop.
- Display 576x288 per eye, green, 16 levels. Text, list and image containers (8 + 4 max per page). No fonts, alignment or background. About 400 to 500 characters full screen.
- `textContainerUpgrade` updates without flicker (2,000 characters max). Lists require `rebuildPageContainer`.
- Mic: `bridge.audioControl(true, AudioInputSource.Glasses)`, then `event.audioEvent.audioPcm`, PCM s16le 16 kHz mono. Requires `createStartUpPageContainer` first and the `g2-microphone` permission.
- No native STT. Network restricted to a whitelist in `app.json`, CORS required server-side, WebSocket allowed.
- No API keys in the `.ehpk` package. Google sign-in does not work in the WebView.
- The simulator emulates neither BLE, lifecycle nor permissions. It accepts an audio input device (`--aid`) and exposes an automation API (`--automation-port`) for screenshots and input [D3].

## 6. Product design

### 6.1 Card

- 3 lines, vertically centered, never in a corner [P7]. Hidden after 10 s. One card at a time [P5]. 60 s cooldown per asset. Later cards wait in a queue of 3 max.
- Line 1: symbol, name, price, 24h change. Line 2: "why" (60 characters max). Line 3: action hint.

### 6.2 Order flow (write)

1. Tap on a card opens the confirm screen with the default amount (setting, default $50).
2. Tap confirms. Swipe up or down, or a long press, cancels. No input for 8 s cancels. The plugin sends at most one order request per confirm screen.
3. The Worker places a MARKET order on Binance Spot Testnet with `quoteOrderQty`. Binance only enforces `newClientOrderId` uniqueness among open orders, and a filled MARKET order frees the id [D7], so idempotency is enforced in the Worker, keyed by card id. The plugin generates the card id once when the card is created (random, stable for that card). The client order id sent to Binance is `<card id>-<attempt>`; we keep it within 36 characters of `[A-Za-z0-9_-]` as a conservative assumption (the REST docs state no limit).
   - State per card in KV: `pending` (written before the call), then `filled` or `failed`.
   - A confirm for a card already `filled` returns the stored result. A confirm for a card in `pending` does not resend: the Worker queries `GET /api/v3/order?origClientOrderId=<card id>-<attempt>` and settles the state from Binance's answer. That also covers a Worker that died between the KV write and the order call.
   - If Binance does not know the order, the Worker waits until Binance's server time (`GET /api/v3/time`) is past the request timestamp plus `recvWindow` (5 s) plus a 2 s margin. Binance rejects a request whose timestamp is older than `recvWindow` against its own clock [D7], so the order can no longer execute. Only then is the card marked `failed`.
   - A `failed` card can be confirmed again by the user; the next attempt uses `<card id>-<attempt + 1>`.
   - Workers KV is eventually consistent [D17], so two confirms arriving within the same instant could both pass. The plugin-side guard (one request per confirm screen) is the primary protection; a Durable Object lock is the upgrade if time allows.
4. The glasses show "Filled 0.267 SOL at 187.31 (testnet)" or the error in plain words.
- The confirm screen always says "testnet". No order is ever placed without an explicit confirm tap.

### 6.3 Gestures

Double tap is reserved for exiting the app: the official template routes it to `shutDownPageContainer(1)`, which shows a system exit confirmation, so the user can always leave (`asr/src/main.ts` in [G1]). It is never used for app actions. The app declares no contextual menu: its trigger is a system gesture we have not verified, and any gesture that starts with a tap would collide with confirming an order.

| Context | Tap | Swipe up / down | Long press | Double tap |
|---|---|---|---|---|
| Idle | - | history | listen 10 s (on-demand mode) | exit |
| Card | open order confirm | history | listen 10 s | exit |
| Confirm | confirm | amount $25 / $50 / $100 (cancel on a retry that reuses an order id) | cancel | exit |

Secondary actions from section 4.2 live on the phone screen: the order amount is a setting, and Telegram share (stretch) is a button on the phone's card history.

## 7. Architecture and technical choices

### 7.1 Overview

```
 G2 glasses (simulator)           Phone: plugin WebView                     Backend (Cloudflare Worker)
 ----------------------           ------------------------------            ---------------------------
 mic 16 kHz  ---- PCM ---->       AudioPipe -----> STT client (WS) -------> Deepgram (direct, short-lived token)
                                       |                 |                       ^
                                       |           interim/final transcript      | /stt-token
                                       |                 v                       |
                                       |           Detector (local) ------------+
                                       |                 | asset + confidence
                                       |                 v
                                       |           CardController ----------> /quote/:sym  -> Binance market data
                                       |                 |                    /why/:sym    -> news + Claude Haiku
                                       |                 |                    /order       -> Binance Spot Testnet
 display  <--- textContainerUpgrade (120 ms debounce) ---+                    /account     -> Binance Spot Testnet
 gestures ---- events ----------> InputRouter                                 KV cache (price 15 s, why 10 min)
```

### 7.2 Plugin

- **Base**: official `evenhub-templates/asr` template (MIT) [G1], Vite + TypeScript, no UI framework. The phone screen is minimal, a framework adds nothing.
- **SDK**: `@evenrealities/even_hub_sdk` pinned to 0.0.16, the latest on npm on 2026-11-23, with `min_sdk_version` 0.0.16. Long press events (`LONG_PRESS_EVENT`) are in its type declarations [D13].
- **Modules**: `audio` (capture and send), `stt` (interface plus Deepgram implementation), `detector` (pure, tested), `cards` (state, queue, cooldown), `order` (confirm state machine), `render` (576x288 layout, debounce), `input` (gestures), `api` (backend client).

### 7.3 Speech-to-text

**Choice: Deepgram Nova-3 streaming over WebSocket, behind an `SttProvider` interface that allows switching to Soniox.**

- **Keyterm prompting** (Nova-3 only): up to 100 terms and 500 tokens per request [D4]. We send the names of the highest-volume assets in the lexicon, stopping at whichever limit is reached first. We inject hard asset names ("Hyperliquid", "Solana", "Chainlink"). This directly addresses ASR mangling entity names [P10].
- **Latency**: lowest median of the three (247 ms vs 260 ms for Soniox and 282 ms for AssemblyAI) in the Pipecat benchmark [D5]. Differences are small and Soniox had the lower error rate in the same benchmark, hence the interface to compare on our own audio.
- **Key**: the plugin never holds the key. The Worker mints a temporary token with `POST /v1/auth/grant` (default TTL 30 s, only needs to be valid at connect time) and returns it from `/stt-token`; the plugin opens the WebSocket directly to Deepgram, with no audio relay through the backend [D8]. Browsers cannot set headers on a WebSocket, so auth goes through the `Sec-WebSocket-Protocol` subprotocol [D9]. The documented form is `['token', <api key>]`; passing the temporary JWT as `['bearer', <jwt>]` is **not confirmed** and is tested first in M1. Fallback: WebSocket relay through the Worker.
- **Stream parameters**: `model=nova-3`, `encoding=linear16`, `sample_rate=16000`, `channels=1`, `interim_results=true`, `smart_format=true`, `utterance_end_ms=1000`, `vad_events=true` [D16], one `keyterm` per asset name [D4], and `mip_opt_out=true` so audio is not kept for model improvement [D10].
- **Keep-alive**: a `{"type":"KeepAlive"}` text frame every 3 to 5 s while the mic is paused, since Deepgram closes a socket idle for 10 s [D11].
- The SDK's PCM is already in the expected format (linear16, 16 kHz, mono), no conversion.

### 7.4 Asset detection

The core of the project. Runs locally in the plugin, no network, under 5 ms per fragment.

1. **Lexicon**: bundled JSON, generated by script from Binance `exchangeInfo` (USDT spot pairs, top by volume) joined with the CoinGecko coin list for full names, then hand-enriched with spoken aliases ("bitcoin", "BTC", "bee tee see", "eth", "ether", "ethereum", "hype", "hyperliquid").
2. **Two alias classes** (context gating follows [P11]):
   - *safe*: unambiguous names (Bitcoin, Ethereum, Solana, Hyperliquid). One occurrence triggers a card.
   - *risky*: common words (ONE, LINK, near, dot, uni, gas, ape, op). They trigger only if a finance context word appears within a 12-word window (coin, token, price, buy, sell, pump, dump, long, short, chart, stock, shares, earnings, crypto, market, ...). `up` and `down` were dropped: they are too common in conversation and let most risky aliases through.
3. **Normalization**: lowercase, punctuation removed, spelled-out letters merged ("b t c" becomes "btc").
4. **Matching**: trie over 1 to 3-word n-grams, plus edit distance 1 on safe aliases longer than 6 letters only, to absorb ASR errors [P10].
5. **Stability**: the card shows on the first final result, or after two consecutive interim results that both contain the asset. Its quote is requested when the card appears.
6. **No LLM in the detection loop for the MVP**, following the gate-then-generate split in [P3]. LLM disambiguation of risky aliases is an option if the measured false-positive rate is too high.

Measurement: an annotated transcript set (`fixtures/`) with trap sentences ("one more thing", "link me the doc", "near the station", "gas prices are up"). Target: 95% precision or better on that set.

### 7.5 Binance integration (core)

| Need | Endpoint | Notes |
|---|---|---|
| Price and 24h change | Mainnet public market data `GET /api/v3/ticker/24hr` | No key. Real prices on the card. |
| Lexicon source | Mainnet `GET /api/v3/exchangeInfo` | Build-time script. |
| Order | Spot Testnet `POST /api/v3/order` (MARKET, `quoteOrderQty`, `newClientOrderId`) | HMAC-SHA256 signed in the Worker with WebCrypto. |
| Balance and position | Spot Testnet `GET /api/v3/account` | Signed. |

- Testnet prices can differ from mainnet. The fill screen shows the testnet fill price, labelled "testnet".
- From the docs [D7], then exercised by real testnet fills on 2026-11-24 (section 12, live verification): Spot Testnet base URL `https://testnet.binance.vision/api`; MARKET BUY with `quoteOrderQty`; requests signed with HMAC-SHA256 over the query string, key in `X-MBX-APIKEY`. Keys are created on that site with a GitHub login, with trading enabled on the key.
- Testnet balances are reset roughly monthly without notice [D12]. The app reads balances from `/account` and never assumes a starting amount.
- **Open risk**: Binance API users report HTTP 451 responses from restricted regions [D14], and the Worker's egress location is not guaranteed. To test on the first deploy. Fallback for market data: the plugin calls `data-api.binance.vision` directly (the market-data-only host in [D15]), which answered with `access-control-allow-origin: *` in a local test on 2026-11-23 (observation, not documented).
- Per-user keys: out of scope. A pairing code flow (as suggested in [H1]) is listed as future work.

### 7.6 "Why" explanation

- **News**: Finnhub (extra tool, allowed on top of the track apps [H1]): `/company-news` for stocks, `/news?category=crypto` filtered to headlines whose words match the asset name or symbol for crypto (a loose relevance filter: common-word symbols can match unrelated headlines). Free tier coverage still to confirm with a real key [D6].
- **Model**: Claude Haiku 5.5 (`claude-haiku-5-5`), called from the Worker. Fast and cheap for one sentence.
- **Inputs**: symbol, change, and up to 8 dated headlines from the last 48 h. The price is never asked of the model [P12].
- **Structured output**: `{ "reason": string (max 60 characters), "headline_index": number | null }`. If `headline_index` is null or invalid, the card shows "no clear catalyst". Faithfulness guard inspired by [P13].
- Change below 1.5%: no LLM call, the line shows "flat".
- The explanation is requested once the quote has arrived, because the Worker needs the 24h change. There is no prefetch on interim results.
- Headlines are untrusted: control, zero-width and bidirectional characters in titles are replaced by spaces, titles are capped, and passed inside `<headlines>` tags declared as data. The returned reason must cite a headline, contain no currency, and use only numbers present in that headline; otherwise "no clear catalyst".

### 7.7 Display

- One page: a full-screen text container that captures events (`isEventCapture: 1`) and holds the card or confirm screen. Updates only through `textContainerUpgrade`, batched every 120 ms [G1].

### 7.8 Performance targets

Internal targets (see the gap in 3.2), measured at each milestone and recorded in the README:
- End of spoken word to price card: **under 1.5 s** in the simulator. Reference point: 1.0 to 1.4 s for non-streaming push-to-talk in [G6].
- "Why" line, first call, no cache: **under 3 s**.
- Confirm tap to fill shown: **under 2 s**.
- False positives: fewer than one per 10 minutes of non-crypto conversation.

### 7.9 Backend

- **Cloudflare Worker + Hono + KV.** Free, no server to run, simple CORS, already the choice of several G2 apps [G7]. Secrets via `wrangler secret`.
- Routes: `GET /stt-token`, `GET /quote/:pair`, `GET /why?symbol=&name=&kind=&change=`, `POST /order`, `GET /order/:clientOrderId?pair=` (read-only polling, never places), `GET /account`.
- Caches and order dedupe use in-memory, per-isolate stores until a KV namespace exists in the Cloudflare account. The order route narrows the cross-isolate gap with a Binance lookup by client order id before any placement and a read-only polling route. The lookup and the placement are not atomic, so two isolates handling the same attempt within the same instant could still both place; the plugin sends one request per confirm screen, and a Durable Object lock is the fix if the window matters.
- Protection: shared app key header, per-IP rate limiting, a cap on order size, and a cap on orders per minute on `/order`. The rate limit and the per-minute cap are per isolate, not global.

### 7.10 Privacy (section 2.1 rule, [P9])

- **Two listening modes**: continuous (default for the demo) and on demand (long press opens a 10 s window). Chosen on the phone and shown on the glasses.
- **Visible state**: a listening marker on the glasses and the phone whenever audio is sent.
- **Nothing stored**: audio streams straight to the STT provider and is never written. Transcripts live in memory only for the detection window and are never sent to our backend. Only detected asset symbols reach the Worker, with one exception since 2026-11-27: the subject of a spoken "odds on" question, four words at most (section 12, spoken odds).
- **STT provider retention**: requests use `mip_opt_out=true`, which excludes the audio from Deepgram's Model Improvement Program [D10]. The same page says data from opted-out requests is retained only for the time needed to process the request; it gives no period in days (checked 2026-11-27, stated in the README).
- **Speaker role**: the SDK 0.0.16 type declarations give each audio frame a `speakerRole` (self, other, unknown), described as an app-side algorithm result, and a raw `direction` tag [D13]. A "my voice only" mode could drop audio tagged `other` before it leaves the phone. This is filtering by a classifier, not speaker identification (nobody is named). Accuracy is undocumented; to evaluate in M1.

### 7.11 Tooling and quality

- pnpm monorepo: `plugin/`, `worker/`, `packages/detector/` (pure, no SDK dependency, testable alone).
- TypeScript strict, ESLint, Prettier, Vitest.
- GitHub Actions CI on each PR and on main: format check, lint, typecheck, tests, build, then `pnpm --filter @heads-up/plugin run pack` against the deployed Worker URL on Ubuntu, macOS and Windows.
- End-to-end test: simulator with `--automation-port`, reference audio injected, `/api/screenshot/glasses` captures compared [D3].
- Demo: a recorded conversation played into a virtual audio input (BlackHole) selected with `--aid`, for a reproducible video.

### 7.12 Working conventions

- One issue per task, one `feature/*` or `fix/*` branch per issue, one PR that closes the issue (`Closes #n`), green CI before merge, squash merge into `main`.
- Conventional commits. Root `CLAUDE.md`: build, run, test, pitfalls.
- Repo license: MIT, compatible with the official template.
- Everything written in English.

## 8. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| BLE plus STT latency too high | Loses the wow effect | Measure from M1. Cards appear on the second agreeing interim result. Compare Soniox through the interface. |
| False positives (one, link, near, gas) | Annoying, hurts credibility | Context-gated risky aliases, trap test set. |
| Accidental or duplicate order | Safety score, trust | Explicit confirm screen, timeout cancel, per-attempt dedupe (in memory per isolate for now, KV planned) plus a Binance lookup before placing (Binance client order IDs are not idempotent once filled), size cap, testnet only. |
| Judges see always-on listening as a privacy problem | Business and safety score | On-demand mode, visible state, nothing stored, documented in README and video. |
| Binance testnet differs from docs or is down | Write flow broken in the demo | Verify in M0. Fallback: local paper ledger at mainnet prices, clearly labelled. |
| Temporary STT token not usable from the WebView | Exposed key or no STT | WebSocket relay through the Worker. |
| Hallucinated explanation [P12] | Wrong information | Structured output with headline index, "no clear catalyst" fallback, price never from the LLM. |
| Real G2 behavior untested (simulator only) | Bugs invisible until judging | Strictly respect documented limits, state it in the README. |
| Tight schedule (6 days, solo) | Incomplete MVP | Milestone order: each milestone produces a filmable demo. |

## 9. Roadmap

Each milestone yields a demoable version. Each line becomes one or more issues.

- **M0 - Foundation**: monorepo, ASR template integrated, CI, `CLAUDE.md`, README (with prior-work section), `app.json` with permissions and whitelist, empty Worker deployed, Binance testnet key created and checked.
- **M1 - Listen**: mic capture, Deepgram `SttProvider`, temporary token (or relay), live transcript on phone and glasses, two listening modes. Latency measurement.
- **M2 - Recognize**: lexicon generation script, `detector` package with safe and risky aliases, fixtures and tests, wired to the STT stream.
- **M3 - Price card**: `/quote` route with cache, `CardController` (queue, cooldown, hide), 576x288 rendering, history.
- **M4 - Act**: `/order` and `/account` routes (signed, capped, idempotent), confirm state machine, fill screen.
- **M5 - Why**: news source, `/why` route with Claude Haiku and structured output, guards; the plugin asks once the quote is known.
- **M6 - Delivery**: end-to-end test in the simulator, measurements in the README, `.ehpk` package, demo script and video (3 min max), DoraHacks description, feature requests, repo made public, submission.

Stretch after M6, in order: position and PnL on the card, amount selection, Telegram share.

## 10. Open questions

1. Deepgram or Soniox: decide after measurement in M1? Proposal: Deepgram by default.
2. Accounts and keys: Deepgram, Anthropic, Cloudflare, Binance testnet, Finnhub. Who creates them and where are they stored?
3. App display name (20 characters max in `app.json`): "Heads Up"?
4. Demo Day in Dubai on Dec 3: on site or remote, if we are a finalist?

## 11. References

### Papers

- [P1] X. Liu et al. "Visual Captions: Augmenting Verbal Communication with On-the-fly Visuals." CHI 2023. https://doi.org/10.1145/3544548.3581566, https://research.google/pubs/visual-captions-augmenting-verbal-communication-with-on-the-fly-visuals/
- [P2] Y. Fujimoto. "ChatAR: Conversation Support using Large Language Model and Augmented Reality." arXiv:2506.16008, 2025. https://arxiv.org/abs/2506.16008
- [P3] T. Chen et al. "LlamaPIE: Proactive In-Ear Conversation Assistants." Findings of ACL 2025. https://arxiv.org/abs/2505.04066
- [P4] K. Pu et al. "ProMemAssist: Exploring Timely Proactive Assistance Through Working Memory Modeling in Multi-Modal Wearable Devices." UIST 2025. https://arxiv.org/abs/2507.21378
- [P5] E. Ofek, S. T. Iqbal, K. Strauss. "Reducing Disruption from Subtle Information Delivery during a Conversation: Mode and Bandwidth Investigation." CHI 2013. https://www.microsoft.com/en-us/research/?p=164431
- [P6] B. Rhodes. "The Wearable Remembrance Agent: A System for Augmented Memory." Personal Technologies, 1997. https://doi.org/10.1007/BF01682024, https://www.bradleyrhodes.com/Papers/wear-ra.html
- [P7] R. Rzayev et al. "Reading on Smart Glasses: The Effect of Text Position, Presentation Type and Walking." CHI 2018. https://doi.org/10.1145/3173574.3173619
- [P8] D. Jain et al. "Towards Accessible Conversations in a Mobile Context for People who are Deaf or Hard of Hearing." ASSETS 2018. https://soundability.eecs.umich.edu/img/portfolio/Jain_DHHMobileContexts_ASSETS18.pdf
- [P9] L. Plabst et al. "Five-day research-in-the-wild observation of notifications on smartglasses: a double edged sword." VRST 2025. https://mountainscholar.org/items/b722230e-c472-447c-bb4c-aaef0b03b595/full
- [P10] P. Szymanski et al. "Why Aren't We NER Yet? Artifacts of ASR Errors in Named Entity Recognition in Spontaneous Speech Transcripts." ACL 2023. https://aclanthology.org/2023.acl-long.98/
- [P11] W. Ding et al. "JEL: Applying End-to-End Neural Entity Linking in JPMorgan Chase." IAAI 2021. https://arxiv.org/abs/2411.02695
- [P12] H. Kang, X.-Y. Liu. "Deficiency of Large Language Models in Finance: An Empirical Examination of Hallucination." arXiv:2311.15548, 2023. https://arxiv.org/abs/2311.15548
- [P13] "Ploutos: Towards interpretable stock movement prediction with financial large language model." arXiv:2403.00782, 2024 (authors not verified). https://arxiv.org/abs/2403.00782

### GitHub projects (license and activity checked on 2026-11-23)

- [G1] https://github.com/even-realities/evenhub-templates
- [G2] https://github.com/even-realities/everything-evenhub
- [G3] https://github.com/FJiangArthur/Even-G2-Intelligence
- [G4] https://github.com/nickustinov/stt-even-g2
- [G5] https://github.com/XXXStars0/STT_G2_Demo
- [G6] https://github.com/tntpsu/even-voice-shim
- [G7] https://github.com/fabioglimb/even-market
- [G8] https://github.com/gracereel/market-intel-g2
- [G9] https://github.com/ARNLTony/even-g2-crypto-ticker
- [G10] https://github.com/fabioglimb/even-toolkit
- [G11] https://github.com/nickustinov/even-g2-notes
- [G12] https://github.com/pangoleen/awesome-even-realities-g2
- [G13] https://github.com/StephanAkkerman/stock-recognizer
- [G14] https://github.com/koa-fin/sep
- [G15] https://github.com/AI4Finance-Foundation/FinGPT

### Platform and vendor docs

- [D1] Even Hub docs, overview and FAQ. https://hub.evenrealities.com/docs/get-started/overview, https://hub.evenrealities.com/docs/reference/faq
- [D2] Even Hub docs, display and device APIs. https://hub.evenrealities.com/docs/build/display, https://hub.evenrealities.com/docs/build/device-apis
- [D3] Even Hub docs, simulator. https://hub.evenrealities.com/docs/test/simulator
- [D4] Deepgram streaming API reference (keyterm prompting). https://developers.deepgram.com/reference/streaming
- [D5] "Pipecat benchmarked 23 real-time STT models for voice agents: there isn't one winner." HackerNoon. https://hackernoon.com/pipecat-benchmarked-23-real-time-stt-models-for-voice-agents-there-isnt-one-winner
- [D6] Finnhub pricing. https://finnhub.io/pricing
- [D7] Binance Spot Testnet REST API: general information and trading endpoints. https://developers.binance.com/docs/binance-spot-api-docs/testnet/rest-api/general-api-information, https://developers.binance.com/docs/binance-spot-api-docs/testnet/rest-api/trading-endpoints
- [D8] Deepgram, token-based authentication and `/v1/auth/grant`. https://developers.deepgram.com/guides/fundamentals/token-based-authentication, https://developers.deepgram.com/reference/auth/tokens/grant
- [D9] Deepgram, using the Sec-WebSocket-Protocol. https://developers.deepgram.com/docs/using-the-sec-websocket-protocol
- [D10] Deepgram Model Improvement Program and `mip_opt_out`. https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program
- [D11] Deepgram, audio keep-alive. https://developers.deepgram.com/docs/audio-keep-alive
- [D12] Binance Spot Testnet changelog (balance resets). https://developers.binance.com/docs/binance-spot-api-docs/testnet/CHANGELOG
- [D13] `@evenrealities/even_hub_sdk` 0.0.16 type declarations (`AudioEvent.speakerRole`, `direction`), `dist/index.d.ts`. https://www.npmjs.com/package/@evenrealities/even_hub_sdk
- [D14] Binance developer community, "API error 451: unavailable for legal reasons" (user reports, not official policy). https://dev.binance.vision/t/api-error-451-unavailable-for-legal-reasons/13828
- [D15] Binance, market-data-only endpoints (`data-api.binance.vision`). https://developers.binance.com/docs/binance-spot-api-docs/faqs/market_data_only
- [D16] Deepgram, live streaming API reference. https://developers.deepgram.com/reference/speech-to-text/listen-streaming
- [D17] Cloudflare, how Workers KV works (eventual consistency). https://developers.cloudflare.com/kv/concepts/how-kv-works/

### Hackathon

- [H1] DoraHacks, "Heads Up: Even Realities Hackathon": overview, tracks, prizes, schedule, Build for G2, submission and rules, judging, builds list. https://dorahacks.io/hackathon/even-realities

## 12. Implementation notes (2026-11-23)

What the code does today, where it differs from the sections above.

- **Stocks**: Binance spot lists tokenized US stocks as `<TICKER>BUSDT` pairs (e.g. `NVDABUSDT`), and Spot Testnet lists them too. 27 well-known ones are in the lexicon, so stocks use the core track app for prices and orders; Finnhub is only a news source.
- **Detector precision** on 60 hand-written sentences (30 with assets, 30 everyday sentences built on risky aliases): 97.0% precision, 91.4% recall. Optimistic for live speech; to re-measure on real Deepgram transcripts.
- **Gestures**: tap on a result screen closes it; a card that already filled shows its fill again instead of buying twice; swipe or long press cancels a confirm screen; nothing cancels an order being placed or checked.
- **Order safety**: the plugin sends one `POST /order` per confirm screen, polls `GET /order/:id` when the outcome is uncertain, and moves to the next attempt only after a definite failure. Only the Worker's own refusal bodies count as "nothing was placed"; any other error is treated as pending.
- **Order amount**: a phone setting with three choices ($25, $50, $100), saved in the bridge local storage; `VITE_ORDER_USD` is only the default. On the confirm screen a swipe up or down moves the amount one step within those three (issue #86, as #29 first suggested), restarting the 8 s auto-cancel; long press and the auto-cancel cancel. A confirm screen for a retry that reuses an order id locks its amount, and swipe cancels there as before. Swipe up raises the amount, following the SDK's scroll-top event as `input.ts` maps it; the physical direction on real glasses is untested. An open confirm screen keeps the amount it shows, and a retry after an unknown outcome reuses the earlier amount because it reuses the same order id.
- **Position and PnL**: `GET /position/:pair` (read-only, signed) rebuilds an average-cost position from `/api/v3/myTrades` (last 1000 trades of the pair; an account with more trades on one pair would get a skewed average), capped by the `/api/v3/account` balance because testnet balances reset without notice. Coins the testnet gives every account are not counted, since they were never traded. Fees paid in BNB are ignored. The plugin shows `PnL <+/-x.xx> USD   held <qty> <symbol>` at the price fetched when the card appeared (not re-fetched), loads the position with the quote and again after a fill, and ignores answers older than the latest request.
- **Latency harness**: the debug build (`?debug=1`) logs p50/p90 every 30 s for `audioToInterim`, `audioToFinal`, `segmentToCard`, `cardToPrice` and `cardToWhy`. Speech-to-text delay is the arrival time of a result minus the time the audio chunk containing its end (`start + duration`, on Deepgram's per-stream audio clock) was sent; the clock restarts on reconnect and chunks dropped by backpressure do not count. It runs from the moment the phone sends the audio, so it includes the network both ways and Deepgram's processing but not glasses capture or the BLE hop: a lower bound on what the user sees. Each interim message is one sample, so `audioToInterim` is weighted by interim chatter.
- **24 h chart**: `/quote` adds the last 25 hourly closes from the public klines endpoint (`interval=1h&limit=25`, so the first close is about 24 h old, like the ticker's change); a klines failure only drops the chart. The plugin draws them on a canvas and sends a 288x80 PNG to an image container in the top-right corner, which the card header leaves empty, and a blank image on idle and order screens. One write at a time after a 300 ms pause so the text update goes first, latest wins, repeats skipped; a rejected write is followed by a blank image so a stale chart never sits next to another asset. The SDK documents `imageData` only as "grayscale bytes"; the simulator accepted PNG, 24-bit BMP, raw 8-bit and packed 4-bit gray alike, so PNG (smallest, and the host reports `imageToGray4Failed`, which suggests it converts) is unverified on real glasses.
- **Price alert**: armed from the phone tile, held in the plugin (`alerts/watcher.ts`, at most 5, checked every 30 s through `/quote`, which the Worker caches 15 s), so no server state, cron or storage binding is needed; the cost is that alerts stop when the app stops, which fits a trading-session use. A hit shows an alert screen on the glasses (order screens keep priority, any gesture closes it) and calls `POST /share` with `alertBase`. The Worker reuses the share route's limits (6 posts a minute per isolate) with a separate 5 min cooldown per pair for alerts, writes the message itself, and only posts if Binance's current price is 2.5% to 15% away from `alertBase`. The start price is client data and cannot be verified: anyone with the public app key can still post a real current price with a forged "since" figure within that band, at most once per pair every 5 minutes, and an alert only takes one of the 6 posts a minute once Binance confirms the move. On the glasses the alert closes after 8 s, on any gesture, when a new card arrives or when an order screen opens; a second alert replaces the first. The glasses have no free gesture on a live card (tap orders, swipes browse, long press toggles listening), hence the phone button.
- **Polymarket odds**: `GET /odds/:pair` (lexicon pairs only) calls Polymarket's public search, `gamma-api.polymarket.com/public-search?q=<asset name>&events_status=active` ([docs](https://docs.polymarket.com/api-reference/search/search-markets-events-and-profiles)), no key, cached 60 s per pair. It keeps markets that are open, not past their end date, Yes/No, whose question contains one of the asset's safe lexicon aliases as a whole word (assets whose only aliases are common words, such as ONE, SKY or DASH, get no odds rather than unrelated ones) and whose yes price is between 5% and 95%, and returns the one with the highest volume. Read-only by design, because the rules allow testnet, paper or read-only only and Polymarket's testnet is not open. Its exchange is deployed on Polygon Amoy (`0xdFE02Eb6733538f8Ea35D585af8DE5958AD99E40` from the Amoy config of the official `py-clob-client`; `eth_getCode` returned 17,208 bytes on 2026-11-24), but order matching is `onlyOperator` in [ctf-exchange](https://github.com/Polymarket/ctf-exchange/blob/main/src/exchange/CTFExchange.sol) (`fillOrder`, `fillOrders`, `matchOrders`) and [ctf-exchange-v2](https://github.com/Polymarket/ctf-exchange-v2/blob/main/src/exchange/CTFExchange.sol) (`matchOrders`). The documented way to trade on Amoy is the [NEX Sandbox](https://docs.polymarket.com/nex/overview.md), reachable after an approved [access request](https://docs.polymarket.com/nex/get-access.md) with allowlisted static IPv4 addresses or AWS PrivateLink; it is an early beta (checked 2026-11-24). The v2 Router's `split`/`merge` need no operator in the contract source, but splitting collateral into YES+NO sets is not a bet at market odds. On the card the odds take the lines left after the why line and the holding (up to two), so the frame never holds more than 7 body lines. Checked live on 2026-11-24 for BTC, ETH, SOL, XRP, DOGE, NVDA and TSLA: each returned an open market, e.g. "Will Solana dip to $40 by December 31, 2026?" at 10.7%. Relevance is still a heuristic: a stock name can match a market about the company rather than its price, and the odds are fetched once per card, so a card browsed later shows the snapshot from when it appeared.
- **Candles**: `/quote` also returns the newest 24 of the 25 hourly klines as `[open, high, low, close]`, dropped when any row is inconsistent (high below the body, low above it). The glasses chart draws them instead of the line: about 12 px per hour, odd body width centred on a 1 px wick, rising filled and falling hollow because the display has one colour; every body is at least 3 px tall (grown around its price) so a small falling candle is still hollow. Open times must be ascending and cover at most 24 h (Binance skips hours without trades), otherwise the chart is dropped; closes and candles are validated separately so a bad high or low only drops the candles. The phone tiles keep the closes line. The simulator demo had stalled here with its window hidden: the scripted conversation stopped after its first line and resumed once the window was brought to the front, which we attribute to macOS suspending the WebView's timers (observed, not confirmed by a timer probe). With the window in front and the e2e matchers updated for the framed screens, the e2e run passed 11/11 (2026-11-24), and 12/12 once it also checked the swipe amount and the simulator draws the PNG candles (`docs/screenshots/m6-sim-sol.png`). PNG is also the format of Even Realities' official image template, which encodes a canvas with `toBlob('image/png')` and lets the SDK convert it to 4-bit gray ([renderer.ts](https://github.com/even-realities/evenhub-templates/blob/main/image/src/image/renderer.ts)); real glasses are still untested.
- **Framed layout**: the page holds three text containers and the chart image (`containerTotalNum: 4`): a status bar and a hint bar at text brightness 2 (SDK `textColor`, 0 to 4), and a rounded, bordered frame at full brightness for the card body. Price and change sit in the frame's first three lines, cut to 20 characters, so the chart in the frame's top-right corner never covers them. Each change writes only the containers whose text differs, one flush at a time so an older screen cannot land after a newer one. Bars are 34 px high: at 32 px with 4 px padding the simulator showed a scroll indicator, so one line did not fit.
- **Telegram share**: `POST /share {pair}` looks the pair up in the detector lexicon (the Worker imports `@heads-up/detector`), fetches the ticker itself and posts a fixed three-line plain-text message (asset, price and 24h change, disclaimer) with `sendMessage`; no field from the request reaches the group, because the app key ships inside the plugin. Six shares per minute and one share per pair every 5 minutes, both per isolate: requests spread over many isolates are not capped globally, so the fixed message can still be repeated in volume until Telegram's own group limit throttles the bot (a Workers rate-limiting binding would close this). Prices below 1 keep 4 significant digits, labelled USDT. The phone lists the last five cards with a share button; the glasses gestures are unchanged.
- **Hyperliquid testnet venue** (issue #78): `POST /hl/order` and `GET /hl/order/:id` take the same body and ids as the Binance routes, so the plugin's order flow only switches the path; the venue is a phone setting saved like the amount, pinned with the amount on the confirm screen and on retries of an unresolved attempt. The pair must be in the lexicon and its symbol must be a listed, non-delisted perp in testnet `meta` (tokenized stocks are refused before anything is sent); amounts are $10 to $100, the exchange minimum being $10. The order is an IOC limit buy at mid x 1.05, price cut to 5 significant figures and at most 6 - szDecimals decimals, size rounded down to szDecimals ([tick and lot size](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size)); asset id = index in the perp universe ([asset ids](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/asset-ids)). Idempotency: the cloid is the first 16 bytes of SHA-256 of the client order id; before sending, `orderStatus` by cloid is checked, and fills are read back from `userFills` by oid ([info endpoint](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)). Each action carries `expiresAfter` = nonce + 30 s ([exchange endpoint](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint)), so an order still unknown 35 s after it was sent is reported as never having reached the exchange. Signing follows the docs' advice to use an SDK ([signing](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/signing)): `signL1Action` from `@nktkas/hyperliquid` 0.33.3 (MIT, listed among the TypeScript SDKs on the [API page](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api)) with a `viem` local account; tests pin it to two testnet vectors of the official Python SDK (`tests/signing_test.py`, order with and without cloid). The agent key is an API wallet that can only sign for the account ([nonces and API wallets](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/nonces-and-api-wallets)); both secrets are Worker secrets and are never logged. Hardening after the security review: the plugin treats only a typed refusal (`OrderRefusedError`) as a definite failure, so a request cut off by the 8 s client timeout or the network goes to `checking` and polls the same order id instead of sending a second order (both venues); the Worker answers `pending` after 6 s at most (`HL_REPLY_DEADLINE_MS`) and keeps the order running with `waitUntil`. Before the first order on an isolate, `userRole` of the agent address must be `agent` with `data.user` equal to `HL_ACCOUNT`, otherwise 503 `hl_misconfigured` and nothing is signed. Before each order, `clearinghouseState.marginSummary.totalNtlPos` plus the notional of orders still in flight plus the order must stay within $500 (`HL_EXPOSURE_CAP_USD`), else 409 with `hl_exposure_cap`; an unreadable exposure also refuses. The check and the reservation happen in one synchronous step right after the read, so parallel requests are admitted one by one, and the reservation is released in a `finally` once the order is filled, refused, failed, unknown or throws (the `waitUntil` continuation is the same promise). A limit price that rounding pushes above mid x 1.10 (sub-cent coins with few allowed decimals) or a missing, zero or non-numeric mid refuses the order. Nonces are `max(now, last + 1)`. Exchange errors are mapped to fixed messages (margin, minimum, liquidity, tick, rate limit, unapproved agent, otherwise a generic one), since upstream text can carry addresses. Both request shapes (`userRole`, `clearinghouseState`) were checked read-only against the real testnet. Leverage is not set by the app: `updateLeverage` would be one more signed action that cannot be verified without an approved agent, so the cap bounds notional and the setup note asks to set 1x isolated in the testnet UI. Known limits: the exposure reservation, the order store and the idempotency map all live in one isolate, so the cap and the dedupe hold per isolate only: two isolates could each admit an order against the same exposure, or each place the same client order id (the `orderStatus` check by cloid narrows but does not close that window). A Durable Object holding the reservations and the order records would make both global; and coins quoted in thousands on Hyperliquid (kPEPE, kSHIB, kBONK) are refused as not listed rather than converted. A smoke run against the real testnet with a throwaway, unregistered key got "User or API Wallet 0xe0c2... does not exist", the exact address of that key, so the testnet recomputed the same action hash. On 2026-11-25, with an approved API wallet, a real IOC long filled through the deployed Worker and was read back from `userFills`; the USDC-margined position is not shown on the card. Hyperliquid fills are perp longs, so the confirm screen says "Long $50 SOL perp" and the result shows USDC notional; the PnL line still reads the Binance account. The Worker bundle grows to 2.2 MB (383 KB gzip) with viem.
- **Listening notice** (2026-11-27): with the microphone (`VITE_STT_MODE=deepgram`), the first launch shows a notice on the phone: the microphone also hears the people the wearer is talking with, what leaves the phone, and how to stop. Until it is accepted the app requests no speech-to-text token, opens no connection to Deepgram and leaves the microphone off; the glasses show "Open Heads Up on your phone to allow listening" and ignore every gesture except the double tap that exits. The answer is kept in the bridge local storage (`listeningNotice`); a storage that is slow or unreadable asks again. Scripted mode captures no audio and shows no notice. Continuous listening stays the default mode. Checked in the simulator on 2026-11-27 (`docs/screenshots/m6-listening-notice.png` and `m6-listening-notice-phone.png`): both screens render, nothing was requested while the notice was waiting, and the speech-to-text token request followed the tap on "Allow listening". The ignored gestures are covered by unit tests only; real glasses are untested.
- **Spoken odds** (issue #96, 2026-11-27): a final transcript segment containing "odds on" or "odds for" is parsed in the plugin (`odds/subject.ts`): the words after the last trigger, cut at the first punctuation mark, without leading articles or "next", stopped at words such as "match", "game", "tonight" or "against", four words at most; spelled letters are joined before the article is dropped ("p s g", "a s roma"), dotted initials count as one word ("U.S."), and a pronoun or a one-letter subject rejects the question. When the segment ends on the trigger, the subject is taken from the next final segment within 5 s, provided that segment is six words or shorter and holds no rejected question of its own. A subject the detector recognizes as an asset is skipped, since its card already carries the odds line. `POST /odds {q}` (2 to 48 characters, five words at most, cached 60 s per subject) takes the subject in the body, because the Worker's platform logs record request URLs (`observability` is enabled) and the subject is what somebody said; the code never logs it. It answers in this order: for a one-word subject of four letters or fewer, the club behind the abbreviation in Polymarket's team list (`gamma-api.polymarket.com/teams?abbreviation=`, [docs](https://docs.polymarket.com/api-reference/sports/list-teams), the name most leagues use) and its next match (a failed search by club name falls through to the next step); the next match whose title contains the subject; the most traded open yes/no market whose question contains the subject and is still between 5% and 95%; nothing. A match is an event with open `moneyline` markets whose kick-off (`gameStartTime`) is not older than 2.5 h; matches trading less than a quarter of the busiest one found are dropped as homonyms (reserve sides, other sports), and the soonest of the rest wins. The answer carries 24 candles built from the price history of the outcome token that was asked about (`clob.polymarket.com/prices-history?interval=1w&fidelity=60`, [docs](https://docs.polymarket.com/api-reference/markets/get-prices-history)) and the hours they cover (the first side listed when the subject names neither); a history failure only drops the chart, and the team list and the history each get 2 s so that the whole answer stays within the plugin's 8 s request timeout in the usual case. The glasses show the answer as an overlay with the rules of a price alert, for 10 s (4 s for "no open market"), and an answer that returns after a newer card or alert is dropped: title and kick-off in the 20 characters beside the chart, one line per outcome, then what the chart follows and its move in points. Known limits: the subject must appear word for word in the title or the question, so a nickname Polymarket does not list ("Man City") only reaches the fallback market; a short generic word can collide with a team abbreviation; the volume rule can pass over a small club that shares a name with a big one. The scripted demo ends on "what are the odds on PSG" and the end-to-end check waits for a Polymarket screen after it, whatever Polymarket lists that day (issue #98). Checked on 2026-11-27 with a local Worker against the live API (PSG, Arsenal, Lakers, Real Madrid, Barcelona, Marseille, the Fed) and in the simulator with scripted input; the spoken phrase is not covered by a recorded microphone session and real glasses are untested. The Worker was redeployed and the `.ehpk` rebuilt with the route the same day, and the deployed `POST /odds` answered a live query, the next PSG match with its three outcome probabilities (#101).
- **Development without keys**: `VITE_STT_MODE=scripted` replaces speech-to-text with typed input on the phone, and `?demo=1` replays a scripted conversation. Scripted mode is the default when `VITE_STT_MODE` is unset; the packaging script refuses it.
- **Live verification** (2026-11-24 and 2026-11-25, Worker deployed on Cloudflare with every secret, simulator): Binance market data from Cloudflare egress (only `api-gcp.binance.com` answered there, issue #88), Spot Testnet orders filled and the position read back, a Deepgram grant token opening a Nova-3 session (silence only), the explanation citing a real Finnhub headline, Polymarket odds, Telegram shares and alerts, and a Hyperliquid IOC long filled with an approved API wallet and read back from `userFills`. Still unverified: speech from a real microphone and real G2 hardware.
