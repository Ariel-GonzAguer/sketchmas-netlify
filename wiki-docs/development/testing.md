# Development — Testing

Two layers, both plain `node:test` with no framework: unit tests for the engine and a wire-level smoke test that plays a real game.

## Unit tests — `test/game.test.mjs`

- **Run**: `pnpm test` (resolves to `node --test 'test/*.test.mjs'`).
- **Scope**: `src/game.mjs` only — no server, no sockets. Every game rule is pinned here:
  - room codes: 4 chars, unambiguous alphabet, unique;
  - duplicate nicknames get a suffix;
  - the game needs 2+ players; modes always start with `classic`;
  - the word never appears in `publicState` during play;
  - scoring: correct guesses pay, the artist cannot guess, wrong guesses pay nothing;
  - `tick` advances rounds on time and finishes the game after the queue;
  - host migration and last-player-leaves reset;
  - `pickWord` avoids repeats until the pack is exhausted.
- **Current status**: 13/13 passing.

## Smoke test — `test/smoke.mjs`

- **Run**: boot the server (`PORT=3210 node netlify/server/index.mjs`), then `node test/smoke.mjs`; it kills nothing itself — kill the server by PID when done.
- **Scope**: the real server process, two WebSocket clients (Ana, host; Beto) playing:
  1. health check + room creation via REST;
  2. join both players; host rights verified;
  3. `start` → round-start broadcast;
  4. a guesser's `stroke` is rejected ("not your turn to draw");
  5. the artist's stroke broadcasts to the guesser;
  6. the artist receives `your-word`; a wrong guess echoes as chat; the correct guess scores (60–100) **without echoing the word**;
  7. `skip` advances to the next round;
  8. REST state is word-safe;
  9. a rejoin with the same id recovers the same seat and score.
- **Current status**: all assertions passing.

## Conventions

- Tests import the engine directly; no mocking of network is needed because the engine has no network.
- The smoke test is a script, not a `node:test` file: it is a linear scenario with `assert` at each step, and it exits non-zero on the first failure.
- Timeouts in the smoke helpers are 4 s per message; if a flow changes, expect `timeout waiting for <type>` and read the inbox list printed in the error.

## Not covered yet

- Client-side behavior (canvas rendering, reconnect UI) — manual testing in the browser.
- Load: never tested beyond 2 concurrent players; the platform cap for WebSockets is a couple hundred per instance.

## References

- [../deployment/troubleshooting.md](../deployment/troubleshooting.md) — real incidents these tests caught.
- [../development/workflow.md](workflow.md) — the daily loop.
- Code: `test/game.test.mjs`, `test/smoke.mjs`.
