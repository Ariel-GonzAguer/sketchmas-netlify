# Architecture — Overview

Sketchmas is a multiplayer party game (draw and guess) built as a single full-stack JavaScript application with no frontend framework and no database. Game state lives **in the Netlify Server process memory**, which is the authoritative owner of the truth; clients are dumb terminals that render whatever the server says and forward input.

## Layer diagram

```
┌─────────────────────────────────────────────────────────┐
│ Browser (public/)                                       │
│                                                         │
│  index.html · app.js · style.css                        │
│  - 2D canvas (strokes normalized 0..1)                  │
│  - client WebSocket + reconnect (code 1012)            │
│  - chat / guessing                                      │
└───────────────────────┬─────────────────────────────────┘
                        │ WS /ws  +  REST /api/*
                        ▼
┌─────────────────────────────────────────────────────────┐
│ Netlify Server (netlify/server/index.mjs)               │
│                                                         │
│  Express (REST) + ws (WebSocket)                        │
│  - rooms in memory: Map<code, room>                     │
│  - game loop: tick every 500 ms                        │
│  - janitor: dead rooms and players                     │
│  - input enforcement: only the artist draws            │
└───────────────────────┬─────────────────────────────────┘
                        │ imports
                        ▼
┌─────────────────────────────────────────────────────────┐
│ Game engine (src/game.mjs) — pure logic                 │
│                                                         │
│  no sockets, no HTTP: functions + room state only       │
│  modes · secret word · scoring · host migration         │
└─────────────────────────────────────────────────────────┘
```

## Structural decisions

| Decision | Rationale |
|---|---|
| Vanilla client, no build step | Direct deploy of `public/`; zero build tooling to maintain during a hackathon. |
| State in server memory (no DB) | The Free plan runs **1 instance** of Netlify Server, so a `Map` in the process is valid — and it is the entry's pitch: the primitive powers the core feature. |
| Engine split from the server | `src/game.mjs` imports nothing network-related; it is tested with `node:test` without booting anything. |
| Normalized coordinates (0..1) | The canvas is 800×600 server-side but any resolution client-side; strokes travel as fractions and scale at render time. |
| One secret word per round | Only the server knows it; it is sent **only to the artist's socket**. See [../security/implementation.md](../security/implementation.md). |

## Known limits

- A single instance (Free plan) means **all state is lost** on a redeploy or restart: games do not survive deploys. This is a conscious trade-off for a short-lived room game.
- No game persistence or accounts: a player is a nickname + random id in memory.
- The frontend uses no framework; if the project grows in screens, evaluate one.

## References

- [../backend/overview.md](../backend/overview.md) — REST and WebSocket protocol.
- [data-flow.md](data-flow.md) — round and stroke flows.
- [../features/game-modes.md](../features/game-modes.md) — the five game modes.
- Code: `netlify/server/index.mjs`, `src/game.mjs`, `public/app.js`.
