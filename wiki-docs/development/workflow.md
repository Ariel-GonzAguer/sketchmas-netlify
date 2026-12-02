# Development — Workflow

## Prerequisites

- Node.js **24+** and pnpm (the project's package manager, always).
- Netlify CLI 27.17.0+ for `netlify dev` and deploys (only needed for local full-stack runs and shipping).

## Daily loop

```
pnpm install                     # once, and after dependency changes
pnpm dev                         # netlify dev: server + static frontend, hot restart on server changes
pnpm test                        # engine unit tests (fast, run often)
PORT=3210 node netlify/server/index.mjs &   # bare server when iterating on the wire
node test/smoke.mjs              # full wire-level scenario against the boot above
```

Where things live:

| Change | File |
|---|---|
| Game rule (mode, scoring, timing) | `src/game.mjs`, then pin it in `test/game.test.mjs` |
| Wire behavior (a new message, validation) | `netlify/server/index.mjs`, extend `test/smoke.mjs` |
| UI / canvas / interactions | `public/app.js` (+ `index.html`, `style.css`) |
| Words | `WORD_PACKS` in `src/game.mjs` |

## Working agreements observed in this codebase

- **pnpm, always**: no `package-lock.json`; installs and scripts go through pnpm.
- **The engine stays pure**: `src/game.mjs` must not import network or platform modules; anything socket-related belongs in the server entry.
- **One state transition path**: round changes happen in `tick()`; handlers may set deadlines (`roundEndsAt`, `turnEndsAt`) but never jump states directly.
- **Never broadcast the word**: any new message type must be audited against [../features/word-security.md](../features/word-security.md).
- **Commit early, dated**: Netlify Unwrapped rules allow asking for the commit history to prove the app is new (built on or after Dec 1, 2026); the repo's history started Dec 2, 2026.

## Definition of done for a change

1. `pnpm test` green.
2. Smoke scenario covering the new behavior (or an explicit reason it cannot).
3. Manual pass in the browser for anything visual.
4. Wiki updated when a flow or contract changed ([../backend/overview.md](../backend/overview.md) is the contract of record).

## References

- [testing.md](testing.md) — the two test layers.
- [../deployment/platform.md](../deployment/platform.md) — deploys and platform limits.
- Code: `package.json` scripts, `netlify/server/index.mjs`.
