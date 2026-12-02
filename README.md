# 🎨 Sketchmas

A live multiplayer drawing-and-guessing party game for the holidays. One room code, up to 8 friends, five ways to be wrong about a snowman.

Built for **[Netlify Unwrapped 2026](https://www.netlify.com/unwrapped/)** — Week 1 (gifting & games), powered by the **Netlify Server** primitive: the entire game state, round timers, and the live canvas sync live as authoritative state inside one long-lived server process.

## Why it's a server, not functions

Sketchmas is real-time multiplayer: every stroke, guess, and score tick must reach every player instantly, and the game needs one owner of the truth. That's exactly what Netlify Server gives:

- **WebSockets held open** (`/ws`) — live strokes, guesses, and reactions.
- **Authoritative game loop** — the server ticks every 500 ms: rounds advance, turn timers expire, scores land. Clients render; they never decide.
- **State in memory between requests** — rooms, players, and the secret word live in the process. The word travels to exactly one socket: the artist's.
- **Graceful reconnects** — drop your connection and your seat stays warm for 90 seconds: same nickname, same score, same host rights.

## Five round modes

| Mode | Twist |
|---|---|
| **Classic** | Draw the secret word, the room guesses in chat. |
| **Blind ink** | The artist draws without seeing their own ink. |
| **Relay** | One drawing, many artists: 15 seconds each, continue the previous slice. |
| **Telephone** | Draw → describe in text → draw again from the text. Broken telephone, with pictures. |
| **Reverse** | The slowest correct guess wins. |

Word packs included: **Holiday classics**, **Tico holiday** (Costa Rica: tamal, farol, gallo pinto…), and **Party & potluck**.

## Power-ups, reactions & spectators

- **Hint (35 pts)** — buy one letter of the secret word. It arrives at your socket only; everyone else just sees the Game Master raising an eyebrow.
- **Freeze (25 pts)** — +10 seconds on the round clock, once per game.
- **Snowbomb (30 pts)** — the artist wipes the canvas and starts over.
- **Emoji rain** — anyone can react mid-round: players, spectators, your uncle.
- **Spectators** — join a room without a seat and watch the whole show live.

And a **Game Master** with opinions announcing every round, guess, and surrender — local and deterministic, no external model required.

## Stack

- **Client**: vanilla JS + 2D canvas — no build step, no framework.
- **Server**: Node 24, Express + [`ws`](https://npmjs.com/ws), as a Netlify Server (`netlify/server/index.mjs`).
- **Engine**: `src/game.mjs` — pure, socket-free game logic, fully unit-tested.
- **Tests**: `node:test` (13 engine tests) plus a scripted **smoke test that plays a real 2-player game** over the wire (`test/smoke.mjs`).

## Run it

```bash
pnpm install
pnpm dev          # netlify dev: server + frontend, hot reload
pnpm test         # engine unit tests
```

For wire-level work:

```bash
PORT=3210 node netlify/server/index.mjs &
node test/smoke.mjs
```

Then open two tabs, create a room in one, and join with the 4-letter code in the other.

## Deploy

It deploys to Netlify like any project (`publish = "public"` plus the server under `netlify/server/`):

```bash
netlify deploy --build
```

Requires a credit-based Netlify plan (the free one works — Netlify Server is free during Early Access) and Node 24+.

## How it plays over the wire

- `POST /api/rooms` → `{ code }` — create a room.
- `GET /api/rooms/:code` — public room state (never the secret word).
- `WS /ws` — join, draw (`stroke`), guess (`chat`), skip, and the server broadcasts rounds, scores, and strokes to everyone.

Full protocol: [`wiki-docs/backend/overview.md`](wiki-docs/backend/overview.md).

## Documentation

The whole project is documented in [`wiki-docs/`](wiki-docs/quickstart.md): architecture, data flows, the WebSocket contract, each feature (game modes, secret-word security, reconnection), deployment limits, and a troubleshooting page with real incidents.

## Status

Work in progress — racing the Week 1 deadline (**Dec 7, 2026, 11:59pm PT**). The engine, server, and client are green end to end; polish and the AI game master are on the way.
