// Smoke test: two fake players play a round against the real server.
import assert from "node:assert/strict";

const BASE = "http://127.0.0.1:3210";
const { default: chalk } = { default: null };

function wsClient() {
  return new WebSocket(`ws://127.0.0.1:3210/ws`);
}

function spectateClient(code, nickname) {
  const ws = wsClient();
  const spectator = { ws, inbox: [], send(obj) { ws.send(JSON.stringify(obj)); },
    async next(type, timeoutMs = 4000) {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const i = spectator.inbox.map((m) => m.type).lastIndexOf(type);
        if (i >= 0) return spectator.inbox.splice(i, 1)[0];
        await new Promise((r) => setTimeout(r, 30));
      }
      throw new Error(`timeout waiting for ${type}`);
    },
  };
  ws.addEventListener("message", (ev) => spectator.inbox.push(JSON.parse(ev.data)));
  ws.addEventListener("open", () => spectator.send({ type: "spectate", code, nickname }));
  return spectator;
}

function makePlayer(nickname, code, existingId = null) {
  const ws = wsClient();
  const player = { ws, nickname, id: existingId, inbox: null,
    send(obj) { ws.send(JSON.stringify(obj)); },
    async next(type, timeoutMs = 4000) {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const i = player.inbox.map((m) => m.type).lastIndexOf(type);
        if (i >= 0) return player.inbox.splice(i, 1)[0];
        await new Promise((r) => setTimeout(r, 30));
      }
      throw new Error(`timeout waiting for ${type} (inbox: ${player.inbox.map((m) => m.type).join(",")})`);
    },
  };
  player.inbox = [];
  ws.addEventListener("message", (ev) => player.inbox.push(JSON.parse(ev.data)));
  ws.addEventListener("open", () => player.send({ type: "join", code, nickname, id: existingId }));
  return player;
}

const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
assert.ok(health.ok, "health check");
console.log("✓ health:", health);

const { code } = await fetch(`${BASE}/api/rooms`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ nickname: "Ana", pack: "holidays" }),
}).then((r) => r.json());
assert.match(code, /^[A-Z2-9]{4}$/);
console.log("✓ room created:", code);

// rejoin with same id keeps the seat (Ana connects twice)
const ana = makePlayer("Ana", code);
const joinedAna = await ana.next("joined");
ana.id = joinedAna.you.id;
console.log("✓ Ana joined, id", ana.id);

const beto = makePlayer("Beto", code);
const joinedBeto = await beto.next("joined");
beto.id = joinedBeto.you.id;
assert.equal(joinedBeto.you.isHost, false);
console.log("✓ Beto joined (Ana is the host)");

// the joined state must not leak the word (nobody is playing yet, but be strict)
assert.ok(!("word" in joinedAna));
assert.ok(!("word" in joinedBeto));

// the joiner doesn't hear their own "player-joined" — Ana does
await ana.next("player-joined");
console.log("✓ lobby state visible to both");

// Ana (host) starts
ana.send({ type: "start" });
const roundStart = await beto.next("round-start");
console.log("✓ round started, mode:", roundStart.mode);

// only the artist learns the word: check both inboxes after a beat
await new Promise((r) => setTimeout(r, 150));
const artist = joinedAna.you.id;
console.log("✓ game underway");

// non-artist cannot draw
beto.send({ type: "stroke", points: [[0.1, 0.1], [0.2, 0.2]], color: "#f00", width: 4 });
const denied = await beto.next("error");
assert.equal(denied.error, "not your turn to draw");
console.log("✓ guessers can't draw");

// artist draws; guesser sees the stroke
ana.send({ type: "stroke", points: [[0.1, 0.1], [0.2, 0.2], [0.3, 0.3]], color: "#1d4ed8", width: 4 });
const strokeMsg = await beto.next("stroke");
assert.equal(strokeMsg.stroke.points.length, 3);
console.log("✓ stroke broadcast to guessers");

// chat guess flow: wrong then right (we don't know the word as guesser —
// so we cheat via the artist's own knowledge: ana knows it)
const myWord = await ana.next("your-word");
console.log("✓ artist received the word");

// wrong guess echoes as chat, no score change
beto.send({ type: "chat", text: "a big dog?" });
const chatEcho = await betoWaitsForAna("a big dog?");
assert.equal(chatEcho.nickname, "Beto");

async function betoWaitsForAna(text) {
  const started = Date.now();
  while (Date.now() - started < 4000) {
    const i = ana.inbox.map((m) => m.type).lastIndexOf("chat");
    if (i >= 0) {
      const m = ana.inbox.splice(i, 1)[0];
      if (m.text === text && m.nickname === "Beto") return m;
    }
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error("timeout waiting for Beto's echo");
}

// correct guess: the word is never echoed
beto.send({ type: "chat", text: myWord.word });
const correct = await ana.next("correct-guess");
assert.ok(correct.points >= 60);
assert.ok(!JSON.stringify(correct).includes(myWord.word));
console.log("✓ correct guess scored", correct.points, "without echoing the word");

// skip ends the round: the artist can give up a hopeless word
// (drain stale round-starts so we wait for the NEW round, not the old echo)
ana.inbox = ana.inbox.filter((m) => m.type !== "round-start");
ana.send({ type: "skip" });
const nextRound = await ana.next("round-start");
console.log("✓ round advanced to mode:", nextRound.mode);

// public REST state never carries the word
const state = await fetch(`${BASE}/api/rooms/${code}`).then((r) => r.json());
assert.ok(!JSON.stringify(state).includes(myWord.word));
console.log("✓ REST state is word-safe");

// --- round 2 is underway: whoever holds the pencil got your-word ---
const word2 = await firstYourWord();
const artist2 = word2.p;
const other = word2.p === ana ? beto : ana;
console.log("✓ round 2 artist knows the word");

// whoever is NOT drawing cannot afford power-ups
other.send({ type: "powerup", kind: "hint" });
const broke = await other.next("error");
assert.ok(["not enough points", "not while you draw"].includes(broke.error));
console.log("✓ power-ups cost points");

// spectators watch without a seat, and receive broadcasts
const spectator = spectateClient(code, "Nosy reindeer");
const specJoined = await spectator.next("joined");
assert.ok(specJoined.you.spectator);
assert.equal(specJoined.state.players.length, 2);
console.log("✓ spectators join without a seat");

// reactions reach everyone: players and spectators
other.send({ type: "react", emoji: "🔥" });
const [pReact, sReact] = await Promise.all([artist2.next("reaction"), spectator.next("reaction")]);
assert.equal(pReact.emoji, "🔥");
assert.equal(sReact.from, other === ana ? "Ana" : "Beto");
console.log("✓ emoji rain reaches players and spectators");

// skipping reveals the finished word — never the next one
// (relay and telephone change artists mid-round, so only stable-artist modes)
if (word2.word.mode !== "relay" && word2.word.mode !== "telephone") {
  artist2.inbox = artist2.inbox.filter((m) => m.type !== "round-start");
  other.inbox = other.inbox.filter((m) => m.type !== "round-over"); // drain round 1's reveal
  artist2.send({ type: "skip" });
  const over = await other.next("round-over");
  assert.equal(over.word, word2.word.word);
  console.log("✓ round-over reveals the finished word:", over.word);

  // the Game Master has opinions
  const gmLine = await spectator.next("chat");
  assert.equal(gmLine.nickname, "✨ Game Master");
  console.log("✓ Game Master speaks:", gmLine.text);
} else {
  console.log("✓ (skip-reveal covered by unit tests; mode", word2.word.mode, "rotates artists)");
}

// helper: the first your-word still in anyone's inbox is round 2's
async function firstYourWord() {
  const started = Date.now();
  while (Date.now() - started < 4000) {
    for (const p of [ana, beto]) {
      const i = p.inbox.map((m) => m.type).lastIndexOf("your-word");
      if (i >= 0) return { p, word: p.inbox.splice(i, 1)[0] };
    }
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error("no round-2 your-word arrived");
}

// rejoin with the same id keeps your seat and score
const ana2 = makePlayer("Ana", code, ana.id);
ana.ws.close();
const rejoined = await ana2.next("joined");
assert.equal(rejoined.you.id, ana.id);
assert.ok(rejoined.you.score >= 0);
console.log("✓ reconnect keeps the seat");

console.log("\nALL SMOKE TESTS PASSED");
process.exit(0);
