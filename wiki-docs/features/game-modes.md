# Feature — Game modes

Five modes rotate per game. The queue is built by `pickModes(count)` in `src/game.mjs`: it always opens with `classic` (to teach the game) and then shuffles the rest; the round count grows with the player count (4+ players → 5 rounds).

## Inventory

| Mode | Artist | What changes | Where it is decided |
|---|---|---|---|
| `classic` | 1 per round (rotation by `roundIndex`) | Baseline: you draw, they guess in chat. | `currentArtist()` |
| `blind` | 1 per round | The artist draws **without seeing their own ink** (the client skips live redraw). | `public/app.js` (`blindMode`) |
| `relay` | everyone, 15 s each | One collective drawing: each artist continues the previous slice. | `room.relay`, `beginRelayTurn()` |
| `telephone` | 1 draws, another describes | A draw → text → draw chain (broken telephone). | `room.telephone`, `phone` handler |
| `reverse` | 1 per round | The slowest correct guess wins: inverted scoring (`scoreGuess(..., reverse)` pays for elapsed time, not speed). | `pickModes` + `scoreGuess` |

## `relay` flow (the most complex)

```
startGame → nextRound detects "relay"
   │
   ▼
room.relay = { artistQueue: [shuffled players], currentArtistId: null }
   │
   ▼ beginRelayTurn() each time turnEndsAt expires (15 s)
 ┌──────────────────────────────────────────────────┐
 │ Artists left in the queue?                        │
 │  yes → currentArtistId = shift(); strokes.push    │
 │        ({ relayBoundary: true })  ← separator   │
 │        (the boundary is not drawn; it marks the  │
 │         hand-off point in the stroke history)    │
 │  no  → relay-reveal: 10 s to admire the drawing  │
 └──────────────────────────────────────────────────┘
```

The `relayBoundary` marker is persisted in `room.strokes`, but the client's `drawStroke()` ignores it — it exists so the replay history knows where the pencil changed hands.

## `telephone` flow

1. The artist draws (normal strokes).
2. The `phone` handler receives a `text` from the current describer: it is stored in `room.telephone.chain` and `roundEndsAt` is shortened to +25 s.
3. The server picks the next artist and sends them **privately** a `phone-prompt` with the text; everyone else only sees `phone-passed` (public state, without the text).
4. When the round expires, the chain is revealed like any other round.

## Scoring

`scoreGuess(secondsLeft, totalSeconds)` = **60 base points + 40 × the fraction of time left** (rounded). Guessing at second 1 of 90 pays up to 100; at second 89, just 60. The artist neither guesses nor scores directly: they only benefit indirectly as the room advances.

## Word packs

`WORD_PACKS` in `src/game.mjs`: `holidays` (classics), `tico` (Costa Rica: tamal, farol, gallo pinto…), `party` (potluck, white elephant…). `pickWord(pack, used)` avoids repeats until the pack is exhausted.

## References

- [../architecture/data-flow.md](../architecture/data-flow.md) — where each mode hooks into the tick.
- [../backend/overview.md](../backend/overview.md) — `stroke` and `phone` handlers.
- Code: `src/game.mjs` (`MODES`, `pickModes`, `nextRound`, `beginRelayTurn`, `scoreGuess`), `netlify/server/index.mjs` (`phone` handler), `public/app.js` (`MODE_RULES`).
