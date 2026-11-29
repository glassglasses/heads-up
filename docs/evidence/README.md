# Evidence

Dated outputs behind the claims in the main [README](../../README.md). Everything in this folder was produced on 2026-11-27 at commit `264320e` of `main`, on one machine (macOS on arm64, Node 24.15.0, pnpm 12.18.0). The files are raw outputs; the only edit is the speech-to-text token, replaced by its length.

## What each file shows

| File                                                             | What it shows                                                                                                                                                                 |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`2026-11-27-clean-clone.md`](2026-11-27-clean-clone.md)         | Fresh clones of `main` pass install, format check, lint, typecheck, 690 tests and build under Node 24, 22 and 20.                                                             |
| [`2026-11-27-e2e.txt`](2026-11-27-e2e.txt)                       | Output of `pnpm --filter @heads-up/plugin e2e`: 14 of 14 steps, exit code 0.                                                                                                  |
| [`2026-11-27-e2e-glasses.txt`](2026-11-27-e2e-glasses.txt)       | Every screen the plugin sent to the glasses during that run, with its time, read from the `[heads-up display]` lines of the debug build.                                      |
| `2026-11-27-e2e-*.png`                                           | The simulator's 576x288 glasses screen at four moments of that run (below).                                                                                                   |
| [`2026-11-27-backend-live.jsonl`](2026-11-27-backend-live.jsonl) | Seventeen requests to a local Worker that holds real provider keys, against the live services: one JSON object per line with the request, status, duration and full response. |

### The end-to-end run

Setup: `pnpm --filter @heads-up/worker dev` with provider keys in `worker/.dev.vars`, the plugin dev server in scripted mode, Even Hub simulator 0.9.5 on `http://localhost:5173/?demo=1&debug=1`. The input is the scripted conversation, not a microphone.

What the glasses log shows, in order:

- "Solana" in a sentence opens the SOL card, and its price arrives 366 ms later: 73.41 USD, +3.09% over 24 h, then the Polymarket line and "PnL +1.46 USD held 0.36 SOL" read from the testnet account.
- A tap opens "Buy $50 SOL on Binance testnet?", a swipe changes it to $100, a long press cancels. No order is placed in this run.
- "Nvidia" gives the tokenized stock card (153.03 USD), "Hyperliquid" gives the HYPE card (66.13 USD).
- "can you send me the link to the slides later" gives no card: the log shows the idle screen at 14:00:55 and nothing more until the Polymarket answer at 14:01:04.
- "what are the odds on PSG" gives the Polymarket screen: Paris Saint-Germain FC vs. FC Lorient, kick-off, three probabilities and what the chart follows.

![SOL card during the run](2026-11-27-e2e-sol-card.png)
![Confirm screen during the run](2026-11-27-e2e-confirm.png)
![NVDA card during the run](2026-11-27-e2e-nvda-card.png)
![Answer to "what are the odds on PSG" during the run](2026-11-27-e2e-odds.png)

### The backend requests

| Request                          | Status | What came back                                                                                              |
| -------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| `GET /health`, no key            | 200    | `{"ok":true}`                                                                                               |
| `GET /quote/SOLUSDT`, no key     | 401    | `unauthorized`: every other route needs the app key                                                         |
| `GET /stt-token`                 | 200    | A Deepgram token of 485 characters valid for 30 s (removed from the file)                                   |
| `GET /quote/SOLUSDT`             | 200    | 73.38 USD, +3.004% over 24 h, 24 candles                                                                    |
| `GET /quote/NVDABUSDT`           | 200    | 153.16 USD, +1.397% over 24 h, 24 candles                                                                   |
| `GET /quote/NOTAPAIRUSDT`        | 404    | `unknown_pair`: only lexicon pairs are served                                                               |
| `GET /odds/SOLUSDT`              | 200    | "Will Solana dip to $40 by December 31, 2026?", yes at 8%                                                   |
| `GET /position/SOLUSDT`          | 200    | 0.36 SOL at an average cost of 69.36 USDT, rebuilt from the testnet account's trades                        |
| `POST /odds {"q":"psg"}`         | 200    | Paris Saint-Germain FC vs. FC Lorient, 2026-11-28 19:45 UTC: 81.5%, draw 12.5%, 6.5%; 24 candles over 160 h |
| `POST /odds {"q":"arsenal"}`     | 200    | Arsenal FC vs. Manchester City FC: 49.5%, draw 25.5%, 25.5%                                                 |
| `POST /odds {"q":"lakers"}`      | 200    | Lakers vs. Spurs: 34.5%, 65.5%                                                                              |
| `POST /odds {"q":"real madrid"}` | 200    | Real Madrid CF vs. Deportivo Alavés: 87.5%, draw 8.5%, 4.5%                                                 |
| `POST /odds {"q":"barcelona"}`   | 200    | RC Deportivo A Coruña vs. FC Barcelona: 8.5%, draw 11.5%, 80.5%                                             |
| `POST /odds {"q":"marseille"}`   | 200    | AJ Auxerre vs. Olympique de Marseille: 26.5%, draw 25.5%, 49.5%                                             |
| `POST /odds {"q":"fed"}`         | 200    | "Will the Fed increase interest rates by 25 bps after the December 2026 meeting?", yes at 94.5%             |
| `POST /odds {"q":"zzzz"}`        | 200    | `{"odds":null}`: nothing open mentions it                                                                   |
| `POST /odds {"q":"x"}`           | 400    | `invalid_query`: a subject needs two characters                                                             |

Each request took between 3 ms and 1,039 ms. These are single requests from one home connection, not a benchmark.

## What this folder does not show

- **Speech from a real microphone.** The end-to-end run uses scripted text. The only Deepgram call here is the token grant.
- **Real G2 glasses.** Everything ran in the Even Hub simulator.
- **The deployed Worker.** The requests went to a local Worker running the same code.
- **The explanation written by the model.** The local Worker had no valid model key that day. The run only shows the two answers that need no model: "flat over 24h" for a move under 1.5% and "no clear catalyst" when no headline is usable.
- **An order being filled.** The run opens the confirm screen and cancels it. The position line comes from fills made earlier on the testnet account.

## Reproduce

```sh
# backend requests, with the Worker running and APP_KEY set to its app key
curl -s -H "x-app-key: $APP_KEY" http://localhost:8787/quote/SOLUSDT
curl -s -H "x-app-key: $APP_KEY" -H 'content-type: application/json' -d '{"q":"psg"}' http://localhost:8787/odds

# end-to-end run, with the Worker, the dev server and the simulator running (README, Setup)
pnpm --filter @heads-up/plugin e2e
```

Prices and odds change by the minute, so a new run gives other numbers.
