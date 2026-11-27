# Demo video script (3 minutes max)

The hackathon requires a demo video of up to 3 minutes, in the simulator or on G2. This script follows the judging weights: usefulness (30%), read and write (25%), technical execution (20%), UX for display and voice (15%), business potential and safety (10%).

## Setup before recording

1. Worker running with real keys (`worker/.dev.vars`: `APP_KEY`, `DEEPGRAM_API_KEY`, `BINANCE_TESTNET_API_KEY`, `BINANCE_TESTNET_SECRET`, `ANTHROPIC_API_KEY`, `FINNHUB_API_KEY`), or deployed.
2. Plugin dev server. For the live take: `VITE_STT_MODE=deepgram`. For the scripted take: `VITE_STT_MODE=scripted` and the `?demo=1` URL; the scripted conversation starts on the first tap on the idle screen, so the take can begin when the recorder is ready.
3. Simulator: `npx evenhub-simulator 'http://localhost:5173/?demo=1' --automation-port 9898`, next to a second window that plays the conversation audio (or a person talking).
4. Testnet account funded (check `GET /account`), so the order fills on camera.
5. README status table up to date (#24) before it appears on screen.
6. Screen recorder on the simulator window and the phone panel side by side. Record at least two takes, one live (Deepgram) and one scripted, and keep the best.

## Shot list

| Time      | On screen                                                                                                                         | Voice-over                                                                                                                                                                                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0:00-0:15 | Two people talking, one wearing G2 (or the simulator next to a call window).                                                      | "You're on a call. Someone says Solana is ripping. Checking means pulling out your phone. Heads Up puts it in your glasses instead."                                                                                                                                     |
| 0:15-0:40 | Line: "honestly everyone kept talking about Solana and the ETF news". The SOL card appears: price, 24h change, then the why line. | "Nobody touched anything. The glasses heard Solana and pulled the Binance price and 24h change. The line below explains the move from recent headlines, or says there is no clear catalyst."                                                                             |
| 0:40-1:05 | Tap: confirm screen "Buy $50 SOL on Binance testnet?". Tap again: "Filled ... SOL at ... (testnet)".                              | "One tap to act, a second tap to confirm. It's Binance Spot Testnet: no real money, no custody." (read and write)                                                                                                                                                        |
| 1:05-1:20 | "yeah and Nvidia earnings are coming up too": NVDA card from the tokenized stock pair.                                            | "Stocks too: Binance lists tokenized US stocks, so it's the same flow."                                                                                                                                                                                                  |
| 1:20-1:35 | "did you see what Hyperliquid did this morning": HYPE card.                                                                       | "And the long tail: a hundred crypto assets with their spoken names."                                                                                                                                                                                                    |
| 1:35-1:50 | "can you send me the link to the slides later": nothing appears.                                                                  | "Ordinary words like link, one or apple need a finance word nearby. On our 60 annotated sentences that gives 97% precision."                                                                                                                                             |
| optional  | "what are the odds on PSG": the Polymarket screen with the next match, the probability of each outcome and a one-week chart.      | "Beyond assets: ask for the odds on a match or on any open Polymarket market. Read-only."                                                                                                                                                                                |
| 1:50-2:10 | Swipe down through history; long press shows `[mic off]`; phone panel switches to on-demand.                                      | "Swipe for the cards you missed. Long press to stop listening, or switch to on-demand: it listens for ten seconds only when you ask." (privacy)                                                                                                                          |
| 2:10-2:35 | Quick cut of the repository, `plan.md` and a test run.                                                                            | "Under the hood: the G2 mic streams to Deepgram with a short-lived token, a local detector matches 127 assets, a Cloudflare Worker holds every provider key, and a lost order response is checked with Binance instead of being resent. Over 580 tests, CI on every PR." |
| 2:35-2:55 | Phone panel disclaimer, README.                                                                                                   | "Testnet only, not financial advice, and Heads Up never stores audio. Heads Up: hear it, see it, act on it."                                                                                                                                                             |

## Rules for the recording

- Do not claim anything the take does not show. If the why line says "no clear catalyst" or "flat over 24h", keep it and say so: it is the honest fallback.
- Show the word "testnet" on screen during the order.
- Keep the audio of the conversation audible so judges hear what triggered each card.
- If the live take is used, mention in the description that the scripted take exists for reproducibility.
- The optional Polymarket shot takes about 10 seconds: shorten the repository shot (2:10-2:35) by as much to stay under 3 minutes. The scripted conversation asks the question 6 seconds after the trap sentence.
