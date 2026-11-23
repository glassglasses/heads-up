# Demo video script (3 minutes max)

The hackathon requires a demo video of up to 3 minutes, in the simulator or on G2. This script follows the judging weights: usefulness (30%), read and write (25%), technical execution (20%), UX for display and voice (15%), business potential and safety (10%).

## Setup before recording

1. Worker running with real keys (`worker/.dev.vars`: `APP_KEY`, `DEEPGRAM_API_KEY`, `BINANCE_TESTNET_API_KEY`, `BINANCE_TESTNET_SECRET`, `ANTHROPIC_API_KEY`, `FINNHUB_API_KEY`), or deployed.
2. Plugin dev server. For the live take: `VITE_STT_MODE=deepgram`. For the safe take: `VITE_STT_MODE=scripted` and the `?demo=1` URL, which replays the conversation below.
3. Simulator: `npx evenhub-simulator 'http://localhost:5173/?demo=1' --automation-port 9898`, window placed next to a second window that plays the conversation audio (or a person talking).
4. Testnet account funded (check `GET /account`), so the order fills on camera.
5. Screen recorder on the simulator window and the phone panel side by side. Record at least two takes: one live (Deepgram), one scripted, and keep the best.

## Shot list

| Time      | On screen                                                                                                                             | Voice-over                                                                                                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00-0:15 | Two people talking, one wearing G2 (or the simulator next to a call window).                                                          | "You're on a call. Someone says Solana is ripping. Checking means pulling out your phone. Heads Up puts it in your glasses instead."                                                                                                                        |
| 0:15-0:40 | Conversation line: "everyone kept talking about Solana and the ETF news". The SOL card appears: price, 24h change, then the why line. | "Nobody touched anything. The glasses heard Solana, pulled the Binance price and change, and one line on why it moved, grounded in a real headline."                                                                                                        |
| 0:40-1:10 | Tap: confirm screen "Buy $50 SOL on Binance testnet?". Tap again: "Filled 0.26 SOL at ... (testnet)".                                 | "One tap to act. A second tap confirms. It's Binance Spot Testnet: no real money, no custody." (read and write)                                                                                                                                             |
| 1:10-1:30 | "Nvidia earnings are coming up too": NVDA card from the tokenized stock pair.                                                         | "Stocks too: Binance lists tokenized US stocks, so it's the same flow."                                                                                                                                                                                     |
| 1:30-1:45 | "Send me the link to the slides": nothing appears.                                                                                    | "And it doesn't fire on ordinary words: link, one, near, apple need a finance word nearby. 97% precision on our test set."                                                                                                                                  |
| 1:45-2:05 | Swipe down through history; long press shows `[mic off]`; phone panel shows the on-demand mode.                                       | "Swipe for the cards you missed. Long press to stop listening, or switch to on-demand: listen for ten seconds only when you ask." (privacy)                                                                                                                 |
| 2:05-2:35 | Quick cut of the repository, `plan.md` and a test run.                                                                                | "Under the hood: the G2 mic streams to Deepgram with a short-lived token, a local detector matches 127 assets, a Cloudflare Worker holds every key, and a lost order response is checked with Binance instead of being resent. 350+ tests, CI on every PR." |
| 2:35-2:55 | Phone panel disclaimer, README.                                                                                                       | "Testnet only, not financial advice, audio never stored. Heads Up: hear it, see it, act on it."                                                                                                                                                             |

## Rules for the recording

- Do not claim anything the take does not show. If the why line says "no clear catalyst", keep it: it is the honest fallback.
- Show the word "testnet" on screen during the order.
- Keep the audio of the conversation audible so judges hear what triggered each card.
- If the live take is used, mention in the description that the scripted take exists for reproducibility.
