// Sketchmas — Netlify Server entry.
// A long-lived Express process: it holds the rooms in memory, keeps the
// WebSocket connections open, and runs the authoritative game loop. This IS
// the featured primitive: every core feature (live canvas sync, guessing,
// round timers, scores) lives here as server state.

import express from "express";
import { WebSocketServer } from "ws";
import * as game from "../../src/game.mjs";
import { gameMasterLine } from "../../src/gamemaster.mjs";

const app = express();
app.use(express.json());

const rooms = new Map(); // code -> room
const sockets = new Map(); // playerId -> Set<ws>

// ---------- helpers ----------

function send(ws, type, payload = {}) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type, ...payload }));
}

function broadcast(room, type, payload = {}, exceptId = null) {
  const msg = JSON.stringify({ type, ...payload });
  const targets = [
    ...room.players.values(),
    ...[...room.spectators.values()].map((s) => ({ id: s.socketId })),
  ];
  for (const p of targets) {
    if (p.id === exceptId) continue;
    for (const ws of sockets.get(p.id) ?? []) {
      if (ws.readyState === ws.OPEN) ws.send(msg);
    }
  }
}

function roomForPlayer(playerId) {
  for (const room of rooms.values()) {
    if (room.players.has(playerId)) return room;
  }
  return null;
}

// the word travels to the artist's sockets only — whoever holds the pencil now
function tellTheArtistTheirWord(room) {
  if (room.status !== "playing" || !room.word) return;
  const artist = game.currentArtist(room);
  if (!artist) return;
  for (const sock of sockets.get(artist.id) ?? []) {
    send(sock, "your-word", { word: room.word, mode: room.mode });
  }
  return artist;
}

function streaks(room) {
  // drawing strokes, but never the word or anything about it
  return room.strokes.slice(-400);
}

// ---------- REST surface (handy for judges curl-ing the app) ----------

app.get("/api/health", (req, res) => {
  res.json({ ok: true, rooms: rooms.size, uptime: process.uptime() });
});

app.get("/api/rooms/:code", (req, res) => {
  const room = rooms.get(req.params.code.toUpperCase());
  if (!room) return res.status(404).json({ error: "room not found" });
  res.json(game.publicState(room));
});

app.post("/api/rooms", (req, res) => {
  const code = game.newRoomCode(rooms);
  const room = game.createRoom(code, req.body?.nickname, req.body?.pack);
  rooms.set(code, room);
  res.status(201).json({ code });
});

// ---------- the game loop, driven by the server ----------

const TICK_MS = 500;
const tickTimer = setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    for (const event of game.tick(room, now)) {
      if (event.type === "round-over") {
        // reveal the word the round ENDED with; the new one stays secret
        broadcast(room, "round-over", {
          mode: event.mode,
          word: event.word,
          state: game.publicState(room),
        });
        broadcast(room, "chat", { nickname: "✨ Game Master", text: gameMasterLine("round-end", { word: event.word }, room.code + room.roundIndex) });
        broadcast(room, "round-start", {
          mode: room.mode,
          state: game.publicState(room),
        });
        broadcast(room, "chat", {
          nickname: "✨ Game Master",
          text: gameMasterLine("round-start", { mode: room.mode }, room.code + room.roundIndex),
        });
        tellTheArtistTheirWord(room);
      } else if (event.type === "game-over") {
        const standings = game.standings(room);
        broadcast(room, "game-over", { standings, word: event.word });
        const champ = standings[0]?.nickname ?? "someone";
        broadcast(room, "chat", { nickname: "✨ Game Master", text: gameMasterLine("game-over", { champ }, room.code) });
      } else if (event.type === "relay-reveal") {
        broadcast(room, "relay-reveal", { strokes: streaks(room) });
      } else if (event.type === "relay-turn-over") {
        // the pencil changed hands: the new relay artist gets the word privately
        tellTheArtistTheirWord(room);
      }
    }
    room.lastActivity = now;
  }
}, TICK_MS);
if (tickTimer.unref) tickTimer.unref();

// idle rooms fade away: the server is the owner of the state
const JANITOR_MS = 30_000;
const janitor = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    game.pruneDisconnected(room, now); // dropped players keep their seat for a grace period only
    const everyoneGone = room.players.size === 0;
    const idleFor = now - room.lastActivity;
    if ((everyoneGone && idleFor > 5 * 60_000) || idleFor > 2 * 60 * 60_000) {
      rooms.delete(code);
    }
  }
}, JANITOR_MS);
if (janitor.unref) janitor.unref();

// ---------- WebSockets: the live part ----------

const server = app.listen(process.env.PORT || 3000);
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws, req) => {
  ws.playerId = null;
  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return send(ws, "error", { error: "bad json" });
    }
    handleMessage(ws, msg).catch((err) => {
      send(ws, "error", { error: "internal" });
      console.error("handleMessage failed:", err);
    });
  });
  ws.on("close", () => onSocketClosed(ws));
});

async function handleMessage(ws, msg) {
  const { type } = msg ?? {};

  // --- connection: join or rejoin a room ---
  if (type === "join") {
    const code = String(msg.code ?? "").toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return send(ws, "error", { error: "room not found" });

    // rejoin: same player id reconnects (network blip, refresh)
    const existing = room.players.get(msg.id);
    const { player, error } = existing
      ? { player: existing }
      : game.addPlayer(room, msg.id ?? cryptoId(), msg.nickname);
    if (error) return send(ws, "error", { error });
    const id = player.id;

    ws.playerId = id;
    if (!sockets.has(id)) sockets.set(id, new Set());
    sockets.get(id).add(ws);
    player.connected = true;
    player.lastSeen = Date.now();
    room.lastActivity = Date.now();

    // the drawer gets the word; guessers never do
    const you = { ...player, isHost: room.hostId === id };
    const isArtist = game.isArtist(room, id);
    send(ws, "joined", {
      id,
      you,
      state: game.publicState(room),
      strokes: streaks(room),
      // the word travels only to the artist, only while playing
      ...(isArtist && room.status === "playing" ? { word: room.word } : {}),
    });
    broadcast(room, "player-joined", { nickname: player.nickname, state: game.publicState(room) }, id);
    broadcast(room, "chat", {
      nickname: "✨ Game Master",
      text: gameMasterLine("join", { who: player.nickname }, id),
    }, id);
    return;
  }

  // --- spectate: watch the room, no seat, no drawing ---
  if (type === "spectate") {
    const code = String(msg.code ?? "").toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return send(ws, "error", { error: "room not found" });
    const id = cryptoId();
    const { nickname } = game.addSpectator(room, id, msg.nickname);
    room.spectators.get(id).socketId = id;
    ws.playerId = id;
    ws.spectatorOf = code;
    if (!sockets.has(id)) sockets.set(id, new Set());
    sockets.get(id).add(ws);
    send(ws, "joined", {
      id,
      you: { id, nickname, spectator: true },
      state: game.publicState(room),
      strokes: streaks(room),
    });
    return;
  }

  const id = ws.playerId;
  if (!id) return send(ws, "error", { error: "not joined" });
  let room = roomForPlayer(id);
  const player = room?.players.get(id) ?? null;
  if (!room && ws.spectatorOf) room = rooms.get(ws.spectatorOf); // spectators react too
  if (!room) return send(ws, "error", { error: "room is gone" });
  if (!player && !ws.spectatorOf) return send(ws, "error", { error: "not in this room" });
  room.lastActivity = Date.now();

  switch (type) {
    case "start": {
      if (!player) return send(ws, "error", { error: "spectators just watch" });
      if (room.hostId !== id) return send(ws, "error", { error: "only the host starts" });
      const r = game.startGame(room);
      if (r.error) return send(ws, "error", { error: r.error });
      broadcast(room, "round-start", {
        mode: room.mode,
        state: game.publicState(room),
      });
      broadcast(room, "chat", {
        nickname: "✨ Game Master",
        text: gameMasterLine("round-start", { mode: room.mode }, room.code),
      });
      // each player learns privately whether they draw this round
      tellTheArtistTheirWord(room);
      return;
    }

    case "stroke": {
      if (!player) return send(ws, "error", { error: "spectators just watch" });
      if (room.status !== "playing") return;
      if (!game.isArtist(room, id)) return send(ws, "error", { error: "not your turn to draw" });
      const stroke = {
        // points: [[x, y], ...] normalized 0..1, plus color and width
        points: sanitizePoints(msg.points),
        color: String(msg.color ?? "#1d4ed8").slice(0, 24),
        width: Math.min(40, Math.max(1, Number(msg.width) || 4)),
        by: id,
        at: Date.now(),
      };
      room.strokes.push(stroke);
      // everyone else renders it; the artist already drew it locally
      return broadcast(room, "stroke", { stroke }, id);
    }

    case "chat": {
      if (!player) return send(ws, "error", { error: "spectators just watch" });
      const text = String(msg.text ?? "").slice(0, 80);
      const result = game.handleGuess(room, player, text, Date.now());
      if (result.correct) {
        // correct guesses are announced without echoing the word
        broadcast(room, "correct-guess", {
          nickname: player.nickname,
          points: result.points,
          whoGuessed: result.whoGuessed,
          state: game.publicState(room),
        });
        return broadcast(room, "chat", {
          nickname: "✨ Game Master",
          text: gameMasterLine("correct", { who: player.nickname, points: result.points }, id),
        });
      }
      if (result.ignored) return; // artist stays silent, no echo of nothing
      return broadcast(room, "chat", { nickname: player.nickname, text });
    }

    case "powerup": {
      if (!player) return send(ws, "error", { error: "spectators just watch" });
      if (room.status !== "playing") return;
      const r = game.buyPowerup(room, player, String(msg.kind ?? ""), Date.now());
      if (r.error) return send(ws, "error", { error: r.error });
      if (r.kind === "hint") {
        // the revealed letter goes to the buyer's sockets only
        for (const sock of sockets.get(id) ?? []) {
          send(sock, "hint", { index: r.effect.index, letter: r.effect.letter, word: game.hintWord(room, id) });
        }
        return broadcast(room, "chat", {
          nickname: "✨ Game Master",
          text: `${player.nickname} bought a letter from me. Bold.`,
        }, id);
      }
      if (r.kind === "freeze") {
        return broadcast(room, "freeze", { by: player.nickname, until: room.roundEndsAt, state: game.publicState(room) });
      }
      if (r.kind === "snowbomb") {
        return broadcast(room, "stroke", { stroke: room.strokes.at(-1) }, id);
      }
      return;
    }

    case "react": {
      // emoji rain: anyone in the room (players + spectators) can react
      const emoji = String(msg.emoji ?? "❄️").slice(0, 4);
      const from = player?.nickname ?? room.spectators.get(id)?.nickname ?? "someone";
      return broadcast(room, "reaction", { emoji, from });
    }

    case "skip": {
      if (!player) return send(ws, "error", { error: "spectators just watch" });
      if (room.status !== "playing" || !game.isArtist(room, id)) return;
      // skipping a hopeless word ends the round early; the word it ended gets
      // revealed by the Game Master, never the one coming next
      const doomed = room.word;
      room.roundEndsAt = Date.now();
      return broadcast(room, "chat", {
        nickname: "✨ Game Master",
        text: gameMasterLine("skip", { word: doomed }, id),
      });
    }

    case "phone": {
      // telephone mode: a guesser describes what they see, next artist draws it
      if (!player) return send(ws, "error", { error: "spectators just watch" });
      if (room.mode !== "telephone" || room.status !== "playing") return;
      if (room.telephone?.currentArtistId !== id) return;
      const text = String(msg.text ?? "").slice(0, 80);
      room.telephone.chain.push({ type: "text", value: text, by: id });
      const order = [...room.players.keys()].filter((x) => x !== id);
      const nextId = order[Math.floor(Math.random() * order.length)] ?? null;
      room.telephone.currentArtistId = nextId;
      room.roundEndsAt = Math.min(room.roundEndsAt, Date.now() + 25_000);
      if (nextId) {
        for (const sock of sockets.get(nextId) ?? []) {
          send(sock, "phone-prompt", { prompt: text });
        }
      }
      return broadcast(room, "phone-passed", { state: game.publicState(room) });
    }

    case "ping": {
      player.lastSeen = Date.now();
      return send(ws, "pong", { now: Date.now(), status: room.status });
    }

    default:
      return send(ws, "error", { error: `unknown type: ${type}` });
  }
}

function sanitizePoints(points) {
  if (!Array.isArray(points)) return [];
  return points
    .slice(0, 400)
    .map((p) => [
      Math.min(1, Math.max(0, Number(p?.[0]) || 0)),
      Math.min(1, Math.max(0, Number(p?.[1]) || 0)),
    ]);
}

function cryptoId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function onSocketClosed(ws) {
  const id = ws.playerId;
  if (!id) return;
  const set = sockets.get(id);
  if (set) {
    set.delete(ws);
    if (set.size > 0) return; // another tab/window still holds the seat
    sockets.delete(id);
  }
  if (ws.spectatorOf) {
    const room = rooms.get(ws.spectatorOf);
    room?.spectators.delete(id);
    return;
  }
  const room = roomForPlayer(id);
  if (!room) return;
  const player = room.players.get(id);
  if (player) {
    player.connected = false;
    player.lastSeen = Date.now();
  }
  room.lastActivity = Date.now();
  // the player keeps their seat for a grace period (refresh, network blip):
  // a dropped artist ends the round early, otherwise the game just goes on.
  if (room.status === "playing" && game.isArtist(room, id)) {
    room.roundEndsAt = Date.now();
  }
  broadcast(room, "player-left", { state: game.publicState(room) });
}

export default server;
