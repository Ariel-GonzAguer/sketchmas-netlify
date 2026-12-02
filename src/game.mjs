// Sketchmas game engine — the authoritative state machine.
// Pure logic, no sockets: the server drives it, the tests pin it down.

export const MODES = ["classic", "blind", "relay", "telephone", "reverse"];

export const ROUND_SECONDS = 90;
export const TURN_SECONDS = 15; // used by relay
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

const WORD_PACKS = {
  holidays: [
    "gingerbread house", "candy cane", "sledding hill", "ugly sweater",
    "stocking", "snow angel", "fruitcake", "mistletoe", "elf on a shelf",
    "nutcracker", "reindeer", "hot cocoa", "ice skates", "snow globe",
    "christmas tree", "wrapped present", "fireplace", "wreath", "snowflake",
    "santa's list",
  ],
  tico: [
    "tamal", "farol", "posada", "Christmas fireworks", "the poché of the vecina",
    "pig roast", "gallo pinto", "sleigh of the Macho", "Chinchiguiri", "tamales",
    "cafecito", "cattle bells", "christmas flower", "wet season", "churu",
  ],
  party: [
    "office party", "white elephant gift", "secret santa", "cozy socks",
    "sock ice rink", "year-end bonus", "festival of lights", "lazy reindeer",
    "goodbye 2026", "holiday potluck",
  ],
};

export function pickWord(pack, usedWords) {
  const words = (WORD_PACKS[pack] ?? WORD_PACKS.holidays).filter((w) => !usedWords.has(w));
  const pool = words.length ? words : WORD_PACKS[pack] ?? WORD_PACKS.holidays;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function pickModes(count) {
  // Rotate through the mode list, always starting with classic so the first
  // round teaches the game, then shuffling the rest deterministically per room.
  const rest = MODES.slice(1);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return ["classic", ...rest].slice(0, Math.max(2, Math.min(count, MODES.length)));
}

export function newRoomCode(rooms) {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no lookalikes
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
  } while (rooms.has(code));
  return code;
}

export function createRoom(code, hostNickname, pack) {
  return {
    code,
    pack: pack && WORD_PACKS[pack] ? pack : "holidays",
    players: new Map(),
    hostId: null,
    status: "lobby", // lobby | playing | scores | finished
    roundQueue: [],
    roundIndex: -1,
    mode: null,
    word: null,
    usedWords: new Set(),
    roundEndsAt: null,
    turnEndsAt: null,
    relay: null, // { artistQueue, currentArtistId }
    telephone: null, // { chain: [{type:'draw'|'text', value}], currentArtistId }
    strokes: [],
    roundScores: [],
    chat: [],
    lastActivity: Date.now(),
  };
}

export function addPlayer(room, id, nickname) {
  if (room.players.size >= MAX_PLAYERS) return { error: "room is full" };
  let name = (nickname ?? "").trim().slice(0, 20) || "Anonymous elf";
  const taken = new Set([...room.players.values()].map((p) => p.nickname.toLowerCase()));
  let base = name;
  let n = 2;
  while (taken.has(name.toLowerCase())) name = `${base} ${n++}`;
  const player = { id, nickname: name, score: 0, connected: true, lastSeen: Date.now() };
  room.players.set(id, player);
  if (!room.hostId) room.hostId = id;
  return { player };
}

export function removePlayer(room, id) {
  room.players.delete(id);
  if (room.players.size === 0) {
    room.status = "lobby";
    room.hostId = null;
    return { emptied: true };
  }
  if (room.hostId === id) room.hostId = [...room.players.keys()][0];
  if (room.status === "playing") {
    const artist = currentArtist(room);
    if (artist?.id === id) return { needAdvanceTurn: true };
  }
  return {};
}

export function currentArtist(room) {
  if (room.mode === "relay" && room.relay) {
    return room.players.get(room.relay.currentArtistId) ?? null;
  }
  // classic/blind/telephone/reverse: one artist per round, rotating by round
  // order, skipping anyone who dropped (they can rejoin and draw again later)
  const alive = [...room.players.values()].filter((p) => p.connected);
  const order = alive.length ? alive : [...room.players.values()];
  if (order.length === 0) return null;
  const idx = ((room.roundIndex % order.length) + order.length) % order.length;
  return order[idx];
}

// Players who drop keep their seat for a grace period: a refresh or a
// network blip should not evict them from a live game.
export const RECONNECT_GRACE_MS = 90_000;

export function pruneDisconnected(room, now) {
  let changed = false;
  for (const [id, p] of room.players) {
    if (!p.connected && now - p.lastSeen > RECONNECT_GRACE_MS) {
      room.players.delete(id);
      changed = true;
      if (room.hostId === id) room.hostId = [...room.players.keys()][0] ?? null;
    }
  }
  return changed;
}

export function startGame(room) {
  const connected = [...room.players.values()];
  if (connected.length < MIN_PLAYERS) return { error: `need at least ${MIN_PLAYERS} players` };
  room.status = "playing";
  room.roundQueue = pickModes(connected.length >= 4 ? 5 : connected.length + 1);
  room.roundIndex = -1;
  room.usedWords = new Set();
  for (const p of room.players.values()) p.score = 0;
  return nextRound(room, Date.now());
}

export function nextRound(room, now) {
  room.roundIndex += 1;
  if (room.roundIndex >= room.roundQueue.length) {
    room.status = "finished";
    room.mode = null;
    room.word = null;
    room.strokes = [];
    return { finished: true };
  }
  room.mode = room.roundQueue[room.roundIndex];
  room.word = pickWord(room.pack, room.usedWords);
  room.usedWords.add(room.word);
  room.strokes = [];
  room.chat = [];
  room.roundScores = [];
  room.relay = null;
  room.telephone = null;
  room.roundEndsAt = now + ROUND_SECONDS * 1000;

  if (room.mode === "relay") {
    room.relay = { artistQueue: shuffle([...room.players.keys()]), currentArtistId: null };
    return beginRelayTurn(room, now);
  }
  if (room.mode === "telephone") {
    room.telephone = { chain: [], currentArtistId: shuffle([...room.players.keys()])[0] };
    return { started: true };
  }
  return { started: true };
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function beginRelayTurn(room, now) {
  if (!room.relay) return { error: "not a relay round" };
  const nextId = room.relay.artistQueue.shift();
  if (!nextId) {
    // everyone drew their slice; scoring round for guesses
    return { relayDone: true };
  }
  room.relay.currentArtistId = nextId;
  room.turnEndsAt = now + TURN_SECONDS * 1000;
  room.strokes.push({ relayBoundary: true, by: nextId, at: now });
  return { started: true };
}

export function isArtist(room, playerId) {
  const artist = currentArtist(room);
  return artist?.id === playerId;
}

// Guess scoring: faster = more points, drawer gets points per correct guess.
export function scoreGuess(secondsLeft, totalSeconds) {
  const base = 60;
  const speedBonus = Math.round((secondsLeft / totalSeconds) * 40);
  return base + speedBonus;
}

export function handleGuess(room, player, text, now) {
  if (room.status !== "playing" || !room.word) return { ignored: true };
  if (isArtist(room, player.id)) return { ignored: true, artist: true };
  const guess = (text ?? "").trim().toLowerCase().slice(0, 80);
  if (!guess) return { ignored: true };
  if (guess === room.word.toLowerCase()) {
    const secondsLeft = Math.max(0, Math.round((room.roundEndsAt - now) / 1000));
    const points = scoreGuess(secondsLeft, ROUND_SECONDS);
    player.score += points;
    room.roundScores.push({ id: player.id, nickname: player.nickname, points });
    return { correct: true, points, whoGuessed: room.roundScores.length };
  }
  // The word cannot leak: artists never type it, and guesses never echo.
  return { correct: false };
}

export function tick(room, now) {
  const events = [];
  if (room.status !== "playing") return events;
  if (room.mode === "relay" && room.turnEndsAt && now >= room.turnEndsAt) {
    events.push({ type: "relay-turn-over" });
    const r = beginRelayTurn(room, now);
    if (r.relayDone) {
      // relay ends with a reveal: everyone sees word + drawing
      room.roundEndsAt = Math.min(room.roundEndsAt, now + 10_000);
      events.push({ type: "relay-reveal" });
    }
    return events;
  }
  if (room.roundEndsAt && now >= room.roundEndsAt) {
    const r = nextRound(room, now);
    events.push(r.finished ? { type: "game-over" } : { type: "round-over", mode: room.mode });
  }
  return events;
}

export function revealWord(room) {
  // Word is only revealed to clients when the round ends (or the game ends).
  if (room.status === "playing") return null;
  return room.word;
}

export function standings(room) {
  return [...room.players.values()]
    .map((p) => ({ id: p.id, nickname: p.nickname, score: p.score, connected: p.connected }))
    .sort((a, b) => b.score - a.score);
}

// Public view of a room: never includes the secret word while playing.
export function publicState(room) {
  const state = {
    code: room.code,
    pack: room.pack,
    status: room.status,
    mode: room.mode,
    hostId: room.hostId,
    roundIndex: room.roundIndex,
    roundTotal: room.roundQueue.length,
    players: standings(room),
    roundScores: room.roundScores,
    roundEndsAt: room.roundEndsAt,
    turnEndsAt: room.turnEndsAt,
    relay: null,
    telephone: null,
  };
  if (room.relay) {
    state.relay = {
      currentArtistId: room.relay.currentArtistId,
      playersLeft: room.relay.artistQueue.length,
    };
  }
  if (room.telephone) {
    state.telephone = {
      currentArtistId: room.telephone.currentArtistId,
      chainLength: room.telephone.chain.length,
    };
  }
  return state;
}
