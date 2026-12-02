# Architecture — Data flows

Two operations explain the whole system: a game round (control) and a canvas stroke (hot data).

## Round flow (control)

```
 Host                 Server                        Guessers
  │                     │                                │
  │── start ───────────▶│                                │
  │                     │ startGame() → roundQueue        │
  │                     │ pickWord() → room.word          │
  │                     │                                │
  │                     │── round-start ────────────────▶│
  │                     │── your-word {word} ─▶ artist   │ (artist socket only)
  │◀── your-word ───────│                                │
  │                     │  tick() loop every 500 ms:     │
  │                     │  - turnEndsAt (relay turns)    │
  │                     │  - roundEndsAt (round end)     │
  │                     │                                │
  │── stroke ──────────▶│── stroke ─────────────────────▶│ (broadcast, minus the artist)
  │                     │◀──────────── chat ─────────────│
  │                     │ handleGuess():                  │
  │                     │   hit    → points + announce    │
  │                     │   miss   → plain chat echo     │
  │                     │                                │
  │                     │── round-over ──────────────────▶│ (on expiry or skip)
  │                     │── round-start ─────────────────▶│ (next mode)
  │                     │── game-over + standings ───────▶│ (queue exhausted)
```

Key points:

- **Timers don't run anywhere**: `roundEndsAt` / `turnEndsAt` are absolute timestamps; the server only compares against `Date.now()` on each `tick()`, and clients render the countdown with their own clocks. No synchronized timers.
- `skip` does not cut the round directly: it sets `roundEndsAt = Date.now()` and lets `tick` perform the transition — a single path for state changes.
- The word is revealed at round end via the `round-over`/`round-start` flow; it never travels inside `publicState()`.

## Stroke flow (hot data)

```
 pointerdown/move ──▶ app.js: current.points.push([x, y])   (normalized 0..1)
 pointerup       ──▶ ws.send({ type: "stroke", points, color, width })
                          │
                          ▼
                 index.mjs: sanitizePoints() (0..1, max 400 points)
                          │        color ≤ 24 chars · width 1..40
                          │        room.strokes.push(stroke)
                          │
                          ▼
                 broadcast("stroke") to everyone EXCEPT the artist
                          │
                          ▼
                 app.js: drawStroke() → ctx.stroke() scaled to canvas
```

- The stroke the artist just drew is **not sent back to them**: they have it locally; the broadcast excludes them (`broadcast(room, "stroke", { stroke }, id)`).
- `strokes` is trimmed to the last 400 on reconnect (`streaks()`), so a rejoin does not ship an endless history.
- The special stroke `{ clear: true }` clears everyone's canvas.

## Reconnection flow

```
 WS close ──▶ onSocketClosed(): player.connected = false (NOT deleted)
                  │
                  ├─ another socket with the same id open? → nothing (still in game)
                  └─ was the artist? → roundEndsAt = now (round cut short)
                  │
  30 s janitor: pruneDisconnected() removes players
  disconnected for > RECONNECT_GRACE_MS (90 s)
                  │
  new join with the same id ──▶ same stats, same seat
```

Full detail in [../features/reconnection.md](../features/reconnection.md).

## References

- [overview.md](overview.md) — layers and structural decisions.
- [../backend/overview.md](../backend/overview.md) — WS message contract.
- Code: `src/game.mjs` (`tick`, `nextRound`, `handleGuess`), `netlify/server/index.mjs` (loop and broadcast), `public/app.js` (`addPoint`, `drawStroke`).
