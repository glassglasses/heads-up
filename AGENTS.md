# Heads Up: notes for coding agents

Even Realities G2 plugin: an asset heard in conversation becomes a card on the glasses (price, 24h change, why it moved), and tap then confirm places a Binance Spot **Testnet** order. Product and status: `README.md`. Design and every deviation from it: `plan.md` (section 12). Conventions and pitfalls: `CLAUDE.md`, which applies here too.

## Check the repository

Node 24 (`.node-version`) and the pnpm version pinned in `package.json`.

```bash
pnpm install --frozen-lockfile
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Expected: every step exits 0; `pnpm test` reports 64 detector, 382 plugin and 251 worker tests. Only `pnpm install` needs the network: every test mocks its upstream APIs, and the suite passes with outbound network denied.

Dated outputs of these checks on clean clones, of an end-to-end run and of live backend requests: `docs/evidence/README.md`.

Needs more than a checkout:

- `pnpm --filter @heads-up/plugin e2e`: the Even Hub simulator running with its automation port, plus a local Worker (README, Setup).
- Live upstreams (Deepgram, Binance testnet orders, Finnhub, Anthropic, Telegram, Hyperliquid): keys in `worker/.dev.vars`, never in the plugin.
- `pnpm --filter @heads-up/detector lexicon`: regenerates `src/lexicon.json` from Binance and CoinGecko; the committed file is what the tests use.

## Where the guarantees live

| Guarantee                                                                      | Code                                                             | Tests                                          |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ---------------------------------------------- |
| A lost order response is polled, never resent                                  | `plugin/src/order/flow.ts`, `worker/src/routes/order.ts`         | `flow.test.ts`, `order.test.ts`                |
| Hyperliquid exposure cap and idempotent cloid                                  | `worker/src/routes/hl-order.ts`, `worker/src/lib/hyperliquid.ts` | `hl-order.test.ts`, `hyperliquid.test.ts`      |
| The package never bundles a secret or a dev backend                            | `plugin/scripts/package-checks.ts`                               | `package-checks.test.ts`                       |
| The explanation must cite a fetched headline, prices never come from the model | `worker/src/lib/explainer.ts`                                    | `explainer.test.ts`, `why.test.ts`             |
| The bot only posts messages the Worker writes                                  | `worker/src/routes/share.ts`                                     | `share.test.ts`                                |
| Ambiguous words need a finance word nearby                                     | `packages/detector/src/matcher.ts`                               | `test/traps.test.ts`, `test/precision.test.ts` |
| No token, connection or microphone before the listening notice is accepted     | `plugin/src/app/heads-up.ts`, `plugin/src/config.ts`             | `heads-up.test.ts`, `config.test.ts`           |
| Only the few words after "odds on" leave the phone as text, never for an asset | `plugin/src/odds/subject.ts`, `plugin/src/app/heads-up.ts`       | `subject.test.ts`, `heads-up.test.ts`          |

## Rules

- Testnet only: never add a mainnet endpoint or a key for one.
- Change behavior together with its test, and update the README or `plan.md` section 12 when a documented figure or limit changes (`precision.test.ts` pins the published detector figures).
