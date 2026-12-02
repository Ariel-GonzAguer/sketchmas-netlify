# Feature — Power-ups and reactions

Two social systems layered on the core game: strategic power-ups bought with your own points, and free emoji reactions for everyone in the room (players and spectators alike).

## Power-ups

Points earned from correct guesses become a currency. `POWERUPS` in `src/game.mjs` defines the catalog; `buyPowerup()` validates and charges server-side — the client can only ask.

| Kind | Cost | Who | Effect | Limits |
|---|---|---|---|---|
| `hint` | 35 | guessers | Reveals one letter of the secret word — to the buyer's sockets only | repeatable |
| `freeze` | 25 | guessers | +10 s on the round clock (`roundEndsAt += 10_000`) | once per player per game |
| `snowbomb` | 30 | the artist | Wipes the canvas clean (a `{ clear: true }` stroke) | repeatable |

```
 client: { type: "powerup", kind } ──▶ server: buyPowerup()
   ├─ invalid kind / not playing ──▶ error
   ├─ already used (freeze)     ──▶ error "already used this game"
   ├─ score < cost              ──▶ error "not enough points"
   ├─ wrong role (artist/guesser) ─▶ error
   ▼ ok
 hint      ─▶ "hint" { index, letter, word: masked } → buyer's sockets ONLY
 freeze   ─▶ "freeze" { by, until } → broadcast
 snowbomb ─▶ "stroke" { clear stroke } → broadcast
```

### Hint privacy

The reveal is private by construction: the `hint` message goes to the buyer's sockets, everyone else just sees a Game Master tease ("bought a letter from me. Bold."). `hintWord(room, playerId)` renders the masked word — underscores except the revealed indexes — and is only ever sent to that player. The full word never appears in any broadcast or in `publicState()`.

## Reactions (emoji rain)

Anyone in the room can react — players and spectators:

```
 client: { type: "react", emoji: "🔥" } ──▶ server
   └─▶ broadcast("reaction", { emoji, from: nickname })
         └─▶ client spawns 8 emoji drops over the canvas (2.2 s CSS animation)
```

- Emoji capped at 4 characters; nickname comes from the sender (player or spectator).
- The animation is pure CSS (`@keyframes fall`) and honors `prefers-reduced-motion`.

## Spectators

Joining with `{ type: "spectate", code, nickname }` adds a watcher instead of a seat:

- No seat, no drawing, no guessing — every player-only message rejects with "spectators just watch".
- They receive every broadcast: strokes, rounds, scores, reactions, and the Game Master.
- Their sockets register in the same `sockets` map, and `broadcast()` iterates players **and** spectators.

## Limits

- Power-up buttons are always visible in the UI; the server is the enforcer, and errors surface as chat lines.
- Reactions are unthrottled in the client; a determined spammer can rain emoji until the server adds a rate limit (see security doc — accepted, not defended).

## References

- [../security/implementation.md](../security/implementation.md) — role enforcement and caps.
- [../backend/overview.md](../backend/overview.md) — the `powerup`, `react` and `spectate` messages.
- [game-modes.md](game-modes.md) — where points come from.
- Code: `src/game.mjs` (`POWERUPS`, `buyPowerup`, `hintWord`), `netlify/server/index.mjs` (handlers), `public/app.js` (`emojiRain`, button wiring), `public/style.css` (`.emoji-rain`, `@keyframes fall`).
