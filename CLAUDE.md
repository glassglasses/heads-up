# Heads Up

Even Realities G2 plugin for the "Heads Up" hackathon (deadline 2026-11-29 23:59 Dubai time). When a crypto asset or tokenized stock is mentioned in a conversation, the glasses show a card with price, 24h change and one line on why it moved, and one tap places a Binance Spot **Testnet** order. Full spec and roadmap: `plan.md`.

## Commands

Node 24 is required (`.node-version`; with fnm: `eval "$(fnm env)" && fnm use 24`). pnpm version is pinned in `package.json`.

- `pnpm install`
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm format` (writes files), `pnpm format:check` (CI runs format:check, lint, typecheck, test, build)
- Plugin dev server: `pnpm --filter @heads-up/plugin dev` (port 5173)
- Simulator: `pnpm --filter @heads-up/plugin simulate`, or with the automation API: `pnpm --filter @heads-up/plugin exec evenhub-simulator 'http://localhost:5173/?demo=1&debug=1' --automation-port 9898` (then `GET /api/screenshot/glasses`, `POST /api/input {"action":"click"}`)
- Worker: `pnpm --filter @heads-up/worker dev`; secrets in `worker/.dev.vars` (copy `.dev.vars.example`)
- Regenerate the asset lexicon (network): `pnpm --filter @heads-up/detector lexicon`

## Workflow

- One GitHub issue per task, milestones M0 to M6 are the sprints. Branch `feature/<issue>-<slug>`, `fix/...`, `docs/...`; one PR per issue with `Closes #n`; squash merge after review and green CI.
- Conventional commits. Everything written in English. No emoji.
- Merge only after `gh pr checks <n>` exits 0. Never chain a merge behind a pipe that hides the exit code.

## Conventions

- `packages/detector` is pure TypeScript with no SDK or DOM dependency; keep it that way so it stays testable and fast.
- Imports inside `packages/detector` use `.ts` extensions so Node can run its scripts directly (`allowImportingTsExtensions` in the base tsconfig).
- Never put API keys in the plugin: it ships as a package to users. Keys live in Worker secrets.
- Plugin display writes go through `display.show()` (120 ms debounce); the BLE queue cannot take per-token writes.

## Pitfalls

- `CLICK_EVENT` is 0 and protobuf drops zero values: a tap arrives as an envelope without `eventType`. Use `gestureOf()` in `plugin/src/input.ts`; never default the type outside the envelope check or audio frames read as taps.
- Double tap is reserved for exiting the app (system confirmation). Do not bind app actions to it.
- In the simulator, swipes arrive as `textEvent`, taps and long press as `sysEvent`.
- pnpm 12 fails CI installs on unapproved build scripts: new native deps need an `allowBuilds` entry in `pnpm-workspace.yaml`.
- Binance testnet `newClientOrderId` is unique only among open orders; a filled MARKET order frees it (Binance spot testnet docs). Order dedupe must live in the Worker (plan.md 6.2).
- Binance tokenized stocks trade as `<TICKER>BUSDT` (e.g. `NVDABUSDT`); the lexicon maps them to display symbols.
- TypeScript is pinned to 6.0.x because typescript-eslint does not support 6.1+ yet.
- A Windows checkout with CRLF line endings can fail `pnpm format:check`. Use an LF checkout to match Linux CI. The pack script uses `execFileSync`, which cannot launch the Windows `pnpm.cmd` shim. Run the README packaging command in WSL or Linux with Node 24 and pnpm installed there. This keeps the checks for the backend URL, network allowlist, app key, and Deepgram mode before the build, plus the secret scan before packaging.
