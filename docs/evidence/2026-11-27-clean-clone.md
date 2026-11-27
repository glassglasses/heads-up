# Clean clone, 2026-11-27

Three fresh clones of `main` at commit `264320e`, one per Node version, each in an empty directory with no `.env` or `.dev.vars` file. pnpm 12.18.0, macOS on arm64. The steps are the ones in `AGENTS.md`, run in this order.

| Step                                      | Node 24.15.0   | Node 22.16.0   | Node 20.19.4   |
| ----------------------------------------- | -------------- | -------------- | -------------- |
| `pnpm install --frozen-lockfile`          | exit 0         | exit 0         | exit 0         |
| `pnpm format:check`                       | exit 0         | exit 0         | exit 0         |
| `pnpm lint`                               | exit 0         | exit 0         | exit 0         |
| `pnpm typecheck`                          | exit 0         | exit 0         | exit 0         |
| `pnpm test`                               | exit 0         | exit 0         | exit 0         |
| `pnpm build`                              | exit 0         | exit 0         | exit 0         |
| Tests passed (detector + plugin + worker) | 64 + 378 + 248 | 64 + 378 + 248 | 64 + 378 + 248 |

`package.json` asks for Node 24. The checks above also pass on 22 and 20, but the scripts that Node runs as TypeScript (`plugin/scripts/pack.ts`, `plugin/scripts/e2e.ts`, the lexicon generator) need a Node that runs `.ts` files directly: 24.15.0 does, 22.16.0 and 20.19.4 do not (`process.features.typescript` is unset there).

Reproduce one column:

```sh
git clone https://github.com/glassglasses/heads-up.git && cd heads-up
pnpm install --frozen-lockfile
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```
