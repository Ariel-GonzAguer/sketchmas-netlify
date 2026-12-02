# Feature — Secret word security

The word is the game's only secret. This feature is the set of guarantees that keep it inside the server until the round ends — enforced by construction, verified by tests.

## Guarantees

1. **The word exists only in `room.word`** (server memory). No client holds it except the artist.
2. **It travels once, to one socket**: the `your-word` message is sent per-artist-socket inside the round-start sequence, never broadcast.
3. **Guesses never echo**: a correct guess is announced as `correct-guess` with `nickname, points, whoGuessed` — no text, no word.
4. **Public state is sanitized by design**: `publicState(room)` simply does not include a `word` field; there is nothing to scrub.

```
 round-start (broadcast)          your-word (artist socket only)
      │                                       │
      ▼                                       ▼
 guessers: mode + timers           artist: the word + mode
      │
      ▼
 chat → handleGuess()
      ├─ hit   → correct-guess { nickname, points }   (word NOT echoed)
      └─ miss  → chat { nickname, text }               (text can't contain the
                                                         word: the guesser never
                                                         knew it)
```

## Enforcement points

| Layer | Rule | Code |
|---|---|---|
| Draw permission | Only the artist can send strokes | `handleMessage` case `"stroke"` |
| Guess permission | The artist cannot guess | `handleGuess` early return |
| Reveal timing | Word only revealed after the round ends | `revealWord(room)` refuses while `playing` |
| REST | `GET /api/rooms/:code` returns `publicState` | no `word` key exists |
| Reconnect | Rejoins get `strokes` + `state`, plus the word **only if they are the artist** | join handler spread |

## Test coverage

- `test/game.test.mjs`: "the word is never in the public state during play" — JSON-stringifies `publicState` and asserts neither the word nor a `"word"` key appears.
- `test/smoke.mjs`: both players' `joined` messages are asserted word-free; the correct-guess broadcast is asserted not to contain the word; the REST state is asserted word-safe.

## Limits and considerations

- The artist can always leak the word by drawing it or typing it in another channel — social cheating is out of scope for a party game.
- The artist's own browser knows the word (it must display it); a malicious artist could read it from devtools. Accepted: the artist is a player, not an adversary.
- Chat text is free-form; a guesser typing the exact word scores, which is the game working as intended.

## References

- [../backend/overview.md](../backend/overview.md) — the WS contract and the `your-word`/`correct-guess` messages.
- [../architecture/data-flow.md](../architecture/data-flow.md) — round flow showing the private word path.
- Code: `src/game.mjs` (`publicState`, `revealWord`, `handleGuess`), `netlify/server/index.mjs` (join, `chat` handlers), `test/smoke.mjs`.
