# Deployment — Troubleshooting

Entries below are incidents actually seen during development of this project, with their real fixes. Nothing here is speculative.

## `npm ci` fails / package-lock.json absent

```
npm error Run "npm help ci" for more information
```

- **Cause**: the project is managed with pnpm (there is a `pnpm-lock.yaml`, no `package-lock.json`).
- **Fix**: use `pnpm install`. The package manager is pnpm for this project, always.

## `@netlify/server@^1.0.0` — No matching version found

```
error code ETARGET
error notarget No matching version found for @netlify/server@^1.0.0
```

- **Cause**: the package is on `0.1.x`; `^1.0.0` does not exist.
- **Fix**: `"@netlify/server": "^0.1.6"` in `package.json` (`pnpm view @netlify/server versions` to confirm the latest).

## `node --test test/` fails with `Cannot find module .../test`

- **Cause**: this environment's Node wrapper does not resolve the directory form the way stock Node docs suggest.
- **Fix**: run with a glob: `node --test 'test/*.test.mjs'` (that is what `pnpm test` runs).

## The smoke test "passes" against a stale server

Symptom: assertions about a new behavior still fail while older flows pass, and `/api/health` reports an `uptime` far larger than your last boot.

- **Cause**: a previous `node netlify/server/index.mjs` was still listening on the port; `pkill -f` did not match because the command line carries no path (`node netlify/server/index.mjs`), only the relative entry.
- **Fix**: kill by PID (`echo $! > file` when backgrounding; `ss -ltnp | grep <port>` to find it) — or reuse a single supervisor command. Then re-run the smoke test against a fresh boot.

## Rejoin creates a second player ("Ana 2") instead of recovering the seat

- **Cause**: a destructuring bug — `const { player } = existing ?? addPlayer(...)` yields `undefined` when the player already exists (the Player object has no `player` key), so the join handler crashed on `player.connected = true` and the client saw `error "internal"`.
- **Fix**: normalize first — `existing ? { player: existing } : game.addPlayer(...)` — and the smoke test's rejoin assertion (`rejoined.you.id === ana.id`) now guards it.

## Round advance seems to repeat a mode ("classic → classic")

- **Cause**: test artifact — the player's inbox still held the previous `round-start` message, so `next("round-start")` resolved the stale one.
- **Fix in tests**: drain stale `round-start` messages before triggering the round change. The engine's `pickModes` queue never repeats `classic` mid-queue (verified in `test/game.test.mjs`).

## Further reading

- [platform.md](platform.md) — the deploy model and platform limits.
- [../development/testing.md](../development/testing.md) — how to run unit and smoke tests.
- Evidence: `test/smoke.mjs`, `src/game.mjs` (`pickModes`), `package.json`.
