# DoraHacks submission

## Name

Heads Up

## One-liner

Hear an asset in a conversation, see its price and why it moved on your G2, buy it on Binance testnet with a tap and a confirm.

## Track

03 · Exchanges & Stocks (core integration: Binance market data and Binance Spot Testnet). Also entered for the special prize, Best Telegram integration (shares and price alerts posted by a bot). Read-only Polymarket odds on each card add context from 02 · Crypto & DeFi.

## Problem

Traders spend their day in calls, Spaces and meetups where assets come up constantly. Checking one means pulling out a phone, opening an exchange app and searching it: rude in the moment and slow. Acting on it takes even longer.

## Who it is for

Active crypto and stock traders who want to stay in the conversation and still check and act on what is being said.

## How it works

1. The G2 microphone streams to Deepgram through a short-lived token from our backend.
2. A local detector recognizes 100 crypto assets and 27 tokenized US stocks listed on Binance by their spoken names, and ignores ordinary words like "link" or "apple" unless a finance word is nearby (97.0% precision, 91.4% recall on 60 annotated sentences).
3. A framed card shows the Binance price and 24h change next to 24 hourly candles (rising filled, falling hollow on the one-colour display), then one line on why it moved, written by Claude Haiku 5.5 from recent headlines and required to cite one of them. If the testnet account holds the asset, the card adds the PnL.
4. The card also shows the live Polymarket market about the asset, read-only (Polymarket's testnet, the NEX Sandbox on Polygon Amoy, needs approved access), e.g. "Polymarket 11%: Will Solana dip to $40 by December 31, 2026?". Saying "odds on PSG" asks Polymarket directly: the glasses show the next match with the probability of each outcome and a one-week candle chart, or the most traded open market on the subject.
5. Tap, confirm, and a MARKET order is placed on Binance Spot Testnet ($25, $50 or $100, set on the phone). Lost responses are polled, never blindly resent. A phone setting switches the venue to a long on Hyperliquid testnet perps instead (crypto only) (immediate-or-cancel buy at most 5% above the mid, $500 exposure cap).
6. From the phone, a recent card can be shared to a Telegram group with its Binance price, or watched with a price alert that fires once on a 3% move either way from the price when it was set: when it fires, the glasses show it and the bot posts it to the group. The backend writes every message itself from Binance numbers, so the public app key cannot make the bot post free text.

Read and write: the read is automatic (zero taps), the write is two taps with an amount chosen once on the phone. Privacy: a first-launch notice that the microphone also hears the people around you (nothing is sent before it is accepted), on-demand listening mode, visible microphone state, no audio stored. Besides the detected assets, only the few words after "odds on" reach the backend.

## Status

Live checks against the deployed Cloudflare Worker on 2026-11-24 covered Binance market data (prices, 24h change and candles), Polymarket odds, Binance Spot Testnet MARKET fills followed by a position read, the explanation line citing a real headline (Finnhub + Claude), and Telegram shares and price alerts posted to a group. Of the public Binance market data hosts probed from the Worker in Cloudflare's CDG location, only `api-gcp.binance.com` returned HTTP 200. The `.ehpk` is packaged against that deployment.

Spoken Polymarket odds ("odds on PSG") were added on 2026-11-27 and checked with a local Worker against the live Polymarket API and in the simulator with scripted input. The Worker was redeployed and the `.ehpk` repackaged with them the same day, and the deployed `POST /odds` answered a live query (the next PSG match with its three outcome probabilities).

A temporary Deepgram token opened a real streaming session with silence as input. Speech recognition from a real microphone still needs a test.

Hyperliquid: checked live on 2026-11-25 with an approved API wallet — a real immediate-or-cancel long filled on the testnet through the deployed Worker and was read back from `userFills`; request signing matches the official SDK's testnet vectors. Real G2 glasses remain untested; everything above ran in the simulator or against the deployed backend.

## Safety

Testnet only, no custody, no user funds, not financial advice. All provider keys stay in the backend; the plugin package build refuses to bundle secrets.

## What existed before

The `asr` template from even-realities/evenhub-templates (MIT) and public open-source libraries. Everything else was built during the hackathon week.

## Feature requests (APIs we used)

1. **Even Hub SDK**: built-in speech-to-text (or an official token pattern for third-party STT), so every voice plugin does not need its own backend.
2. **Even Hub SDK**: documented frame rate and BLE latency for display updates, and a way to receive glasses events while the app is in the background (our alerts only run while the app is open).
3. **Even Hub simulator**: an automation endpoint to reload the page and to type into the WebView, so end-to-end tests can run unattended.
4. **Binance Spot API**: idempotent `newClientOrderId` across filled orders (today it only blocks duplicates among open orders), so a client can retry an order safely.
5. **Deepgram**: document how a browser passes a short-lived JWT in the WebSocket subprotocol.
