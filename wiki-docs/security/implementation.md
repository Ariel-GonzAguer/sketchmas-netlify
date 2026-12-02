# Security — Implementation

Sketchmas is a party game with no accounts, no personal data and no payments. Its security surface is small: input validation on the WebSocket, the secret-word guarantees, and rate/size caps to keep a single client from hurting the room.

## Input validation on every message

All client input passes through `handleMessage`, which validates before touching game state:

| Input | Validation | Fallback |
|---|---|---|
| `join.code` | `String(...).toUpperCase().trim()`; room must exist | `error "room not found"` |
| `join.nickname` | trimmed, max 20 chars; duplicates suffixed ("Ana 2") | default "Anonymous elf" |
| `stroke.points` | `sanitizePoints()`: max 400 points, each coordinate clamped to `0..1` via `Number()` coercion | empty array |
| `stroke.color` | string, max 24 chars | `"#1d4ed8"` |
| `stroke.width` | clamped `1..40` | `4` |
| `chat.text` / `phone.text` | trimmed, max 80 chars | ignored if empty |
| Unknown `type` | rejected | `error "unknown type"` |
| Malformed JSON | caught per message | `error "bad json"` — the socket survives |

Every `handleMessage` call is wrapped in a catch: a handler crash answers `error "internal"` and logs, without taking the process or the room down.

## Authorization rules (game-level)

- Only the artist can draw (`stroke`), skip (`skip`) or trigger the phone pass.
- Only the host can `start` a game.
- The artist cannot guess (`handleGuess` early-returns).
- Guessers can never receive the word: see [../features/word-security.md](../features/word-security.md) for the full guarantee set and its tests.

## Size and rate caps

- Rooms: max 8 players (`MAX_PLAYERS`).
- Strokes: max 400 points each; the reconnect history is capped at the last 400 strokes.
- A 500 ms server tick and a 30 s janitor bound state growth.
- Ping keepalive (20 s from the client) refreshes `lastSeen` without touching game state.

## What is explicitly not defended

- **Social cheating**: the artist can leak the word by drawing it. Out of scope.
- **Room code guessing**: codes are 4 chars from a 32-symbol alphabet (~1M combinations) and unauthenticated by design — anyone with the code joins the party. That is the product.
- **DDoS / flood**: Netlify's edge absorbs traffic before the server; no app-level rate limiting exists yet. If a room is brigaded, the host can let it die and open another.

## Secure request flow

```
 WS message ──▶ JSON.parse (bad json → error, socket lives)
      │
      ▼
 joined? (playerId set?) ── no ──▶ error "not joined"
      │
      ▼
 roomForPlayer(id) ── gone ──▶ error "room is gone"
      │
      ▼
 switch (type) → per-case validation → game engine
      │                              │
      ▼                              ▼
 broadcast to room          engine returns {error} → error to sender
```

## References

- [../features/word-security.md](../features/word-security.md) — the secret-word guarantees.
- [../backend/overview.md](../backend/overview.md) — the full WS contract.
- Code: `netlify/server/index.mjs` (`sanitizePoints`, `handleMessage`, the catch wrapper), `src/game.mjs` (`MAX_PLAYERS`).
