# Feature — Reconnection and seat grace

Players drop: a refresh, a subway tunnel, a laptop asleep mid-round. Sketchmas keeps their seat warm instead of evicting them.

## Design

- **Disconnect ≠ removal.** `onSocketClosed` marks `player.connected = false` and stops. The player stays in `room.players` with their score and nickname.
- **Grace window: 90 s** (`RECONNECT_GRACE_MS` in `src/game.mjs`). The janitor's `pruneDisconnected()` removes players whose `lastSeen` is older than that, and migrates the host if the host was the one pruned.
- **Identity is the player id**, not the connection. A `join` carrying a known `id` reattaches to the existing player: same nickname, same score, same host rights.
- **Multiple tabs are one player.** Sockets are tracked per player id in a `Set`; a close only ends the seat when it was the last socket.

```
 join #1 (id X) ──▶ sockets[X] = {ws1}
 refresh closes ws1 ──▶ sockets[X] = {} → player.connected = false, seat kept
 join #2 (id X) ──▶ sockets[X] = {ws2} → connected = true, same stats
 90 s pass without rejoin ──▶ janitor prunes X, host migrates if needed
```

## Edge cases handled

| Situation | Behavior |
|---|---|
| Artist drops mid-round | `roundEndsAt = Date.now()` — the round ends instead of hanging. |
| Host drops | Host stays theirs until the grace window expires; then `hostId` migrates to the first remaining player. |
| Everyone drops | The room sits empty; the janitor deletes it after 5 idle minutes. |
| Rejoin while playing | The client gets `state` + `strokes` (last 400) and the word **only if they are the artist**. |
| Round artist selection | `currentArtist()` filters to connected players, so a dropped player never blocks the rotation. |

## Client side

`public/app.js` reconnects on close: immediately for code `1012` (server restarting, e.g. a redeploy), otherwise after 1.5 s, replaying the same player `id`. The player id travels in the join message, and the client keeps it in memory for the session.

## Limits

- The grace window is a single 90 s constant; a slow rejoiner past it becomes a new player with a suffixed nickname ("Ana 2").
- In-memory state means a server restart (redeploy) still kills rooms entirely; the client reconnects into a fresh lobby. This is the platform limit documented in [../deployment/platform.md](../deployment/platform.md).

## References

- [../architecture/data-flow.md](../architecture/data-flow.md) — reconnection flow diagram.
- [../backend/overview.md](../backend/overview.md) — join handler and janitor cadence.
- Code: `src/game.mjs` (`RECONNECT_GRACE_MS`, `pruneDisconnected`, `currentArtist`), `netlify/server/index.mjs` (`onSocketClosed`), `public/app.js` (close listener).
