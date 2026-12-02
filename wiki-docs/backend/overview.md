# Backend — Netlify Server

The backend is a single long-lived Node process (`netlify/server/index.mjs`): Express for REST, `ws` for WebSockets on the same HTTP server (`app.listen(process.env.PORT)`), and the `src/game.mjs` engine as its brain. Netlify provisions, deploys and scales this process (the **Netlify Server** primitive, Early Access).

## REST contract

| Method | Path | Body | Response | Errors |
|---|---|---|---|---|
| GET | `/api/health` | — | `{ ok, rooms, uptime }` | — |
| POST | `/api/rooms` | `{ nickname?, pack? }` | `201 { code }` | — |
| GET | `/api/rooms/:code` | — | `publicState(room)` (no secret word) | `404 { error: "room not found" }` |

`POST /api/rooms` generates the 4-character code (`newRoomCode`, without confusable letters: `0 O 1 I` excluded) and creates the room in the in-memory `Map`. The public GET exists for inspection and for judges; it **never** includes `room.word`.

## WebSocket contract (`/ws`)

All messages are JSON `{ type, ... }`. No authentication: identity is the random `id` the server assigns on join, which the client replays to reconnect.

### Client → Server

| type | Fields | Business rule |
|---|---|---|
| `join` | `code, nickname?, id?` | Join or rejoin; an existing `id` recovers the seat. Full room (8) → error. |
| `start` | — | Host only (`room.hostId`). |
| `stroke` | `points[], color, width` | Artist only, only while `playing`. Sanitized server-side. |
| `chat` | `text` | A guess; the artist cannot guess. |
| `skip` | — | Artist only; expires the round. |
| `phone` | `text` | Only in `telephone` mode, only by the current describer. |
| `ping` | — | Keepalive + `lastSeen`. |

### Server → Client

| type | Payload | Who |
|---|---|---|
| `joined` | `id, you, state, strokes` (+ `word` if you are the artist) | Only the joining socket |
| `player-joined` / `player-left` | `nickname?, state` | Everyone except the involved player |
| `round-start` | `mode, state` | Everyone |
| `your-word` | `word, mode` | **Only the artist's socket** |
| `stroke` | `stroke` | Everyone except the artist |
| `chat` | `nickname, text` | Everyone (word never included) |
| `correct-guess` | `nickname, points, whoGuessed, state` | Everyone |
| `round-over` | `state` | Everyone |
| `game-over` | `standings` | Everyone |
| `relay-reveal`, `phone-prompt`, `phone-passed` | see game modes | Everyone / the involved player |
| `error` | `error` | Only the failed sender |

## Internal loop and janitor

- `tick` every **500 ms** walks the rooms and runs `game.tick(room, now)`: relay turns expire, rounds advance, games end. Each event becomes a broadcast.
- `janitor` every **30 s**: `pruneDisconnected()` (players gone > 90 s) plus cleanup of empty rooms (> 5 min) or idle ones (> 2 h).

## Instance lifecycle

- Start: `app.listen(PORT)`; Netlify waits up to 10 s for it to listen before publishing the deploy.
- Shutdown: open sockets can live up to 90 s; the client reconnects with code `1012` immediately.
- Scales to zero with no traffic; on the Free plan the maximum is **1 instance**.

## References

- [../architecture/data-flow.md](../architecture/data-flow.md) — flows with diagrams.
- [../features/game-modes.md](../features/game-modes.md) — semantics of each mode.
- [../deployment/platform.md](../deployment/platform.md) — platform limits.
- Code: `netlify/server/index.mjs`.
