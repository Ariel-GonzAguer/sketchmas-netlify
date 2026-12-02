# Quickstart

Welcome to Sketchmas's wiki. This is the map; each document is plain Markdown with relative links.

## Map

**Architecture**
- [Overview](architecture/overview.md) — layers, structural decisions, known limits.
- [Data flows](architecture/data-flow.md) — round control flow, stroke hot path, reconnection.

**Backend**
- [Netlify Server](backend/overview.md) — REST + WebSocket contract, loop and janitor, instance lifecycle.

**Features**
- [Game modes](features/game-modes.md) — classic, blind, relay, telephone, reverse; scoring; word packs.
- [Secret word security](features/word-security.md) — how the word stays inside the server.
- [Reconnection](features/reconnection.md) — seat grace, host migration, reconnect-by-id.
- [Power-ups and reactions](features/powerups-and-reactions.md) — hint/freeze/snowbomb economy, emoji rain, spectators.

**Security**
- [Implementation](security/implementation.md) — input validation, authorization rules, size caps.

**Deployment**
- [Platform](deployment/platform.md) — Netlify Server Early Access, requirements, limits.
- [Troubleshooting](deployment/troubleshooting.md) — real incidents and their fixes.

**Development**
- [Testing](development/testing.md) — unit + smoke layers, coverage, conventions.
- [Workflow](development/workflow.md) — daily loop, working agreements, definition of done.

## Up and running in 4 steps

```bash
pnpm install                     # 1. deps (pnpm is the project's package manager)
pnpm test                        # 2. engine unit tests — 13/13 should pass
pnpm dev                         # 3. netlify dev: server + frontend together
# 4. open two tabs on the local URL: create a room in one, join with the code in the other
```

For the bare server (wire-level work): `PORT=3210 node netlify/server/index.mjs` and then `node test/smoke.mjs`.

## Stack at a glance

| Layer | Tech |
|---|---|
| Client | Vanilla JS + 2D canvas, no build step |
| Server | Node 24, Express + ws, as a Netlify Server (Early Access primitive) |
| Engine | `src/game.mjs`, pure functions over in-memory room state |
| Tests | `node:test` (unit) + scripted WebSocket scenario (smoke) |
| Deploy | Netlify (`publish = "public"` + `netlify/server/index.mjs`) |

## Highlight features (start here if you're new)

1. [Game modes](features/game-modes.md) — what makes it a party game.
2. [Secret word security](features/word-security.md) — the one secret in the system.
3. [Reconnection](features/reconnection.md) — why a refresh doesn't kill your seat.
4. [Power-ups and reactions](features/powerups-and-reactions.md) — the points economy and the emoji rain.

## Next steps for a new dev

- Read [architecture/overview.md](architecture/overview.md) first (10 minutes), then [backend/overview.md](backend/overview.md) (the message contract).
- Run the smoke test and read it top to bottom — it is a guided tour of a full round.
- Pick up a small change (a word pack, a mode tweak) and follow [development/workflow.md](development/workflow.md)'s definition of done.
