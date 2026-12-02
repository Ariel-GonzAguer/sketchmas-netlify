import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addPlayer, createRoom, currentArtist, handleGuess, newRoomCode,
  nextRound, pickWord, pickModes, publicState, removePlayer, startGame, tick,
} from "../src/game.mjs";

function freshRoom(rooms = new Map(), code = "TEST") {
  const room = createRoom(code, null, "holidays");
  addPlayer(room, "a", "Ana");
  addPlayer(room, "b", "Beto");
  return room;
}

test("room codes are 4 chars and unique", () => {
  const rooms = new Map();
  const codes = new Set();
  for (let i = 0; i < 20; i++) codes.add(newRoomCode(rooms));
  for (const c of codes) {
    assert.match(c, /^[A-Z2-9]{4}$/);
    rooms.set(c, true);
  }
});

test("duplicate nicknames get a suffix", () => {
  const room = freshRoom();
  const { player } = addPlayer(room, "c", "ana");
  assert.equal(player.nickname, "ana 2");
});

test("game needs at least 2 players", () => {
  const solo = createRoom("SOL0", null, "holidays");
  addPlayer(solo, "a", "Ana");
  assert.ok(startGame(solo).error);
});

test("startGame rotates modes and always starts with classic", () => {
  const room = freshRoom();
  const { started } = startGame(room, 0);
  assert.ok(started);
  assert.equal(room.status, "playing");
  assert.equal(room.mode, "classic");
  assert.ok(room.word);
  assert.equal(room.roundQueue[0], "classic");
});

test("the word is never in the public state during play", () => {
  const room = freshRoom();
  startGame(room, 0);
  const state = JSON.stringify(publicState(room));
  assert.ok(!state.includes(room.word));
  assert.ok(!state.includes('"word"'));
});

test("correct guess scores points, artist cannot guess", () => {
  const room = freshRoom();
  startGame(room, 0);
  const artist = currentArtist(room);
  const guesser = [...room.players.values()].find((p) => p.id !== artist.id);
  assert.ok(handleGuess(room, guesser, room.word.toUpperCase(), 60_000).correct);
  assert.ok(guesser.score > 0);
  const artistGuess = handleGuess(room, artist, room.word, 60_000);
  assert.ok(!artistGuess.correct);
});

test("wrong guess does not score", () => {
  const room = freshRoom();
  startGame(room, 0);
  const artist = currentArtist(room);
  const guesser = [...room.players.values()].find((p) => p.id !== artist.id);
  const before = guesser.score;
  handleGuess(room, guesser, "a snowman maybe", 60_000);
  assert.equal(guesser.score, before);
});

test("tick advances rounds when time runs out", () => {
  const room = freshRoom();
  startGame(room, 0);
  const firstMode = room.mode;
  const events = tick(room, room.roundEndsAt + 5);
  assert.ok(events.some((e) => e.type === "round-over"));
  assert.notEqual(room.mode, firstMode);
});

test("tick finishes the game after the round queue", () => {
  const room = freshRoom();
  startGame(room, 0);
  while (room.status === "playing") tick(room, (room.roundEndsAt ?? 0) + 10);
  assert.equal(room.status, "finished");
});

test("host migration on leave", () => {
  const room = createRoom("MIGR", null, "holidays");
  const { player: a } = addPlayer(room, "a", "Ana");
  addPlayer(room, "b", "Beto");
  assert.equal(room.hostId, "a");
  removePlayer(room, a.id);
  assert.equal(room.hostId, "b");
});

test("last player leaving resets the room", () => {
  const room = createRoom("LAST", null, "holidays");
  const { player: a } = addPlayer(room, "a", "Ana");
  const r = removePlayer(room, a.id);
  assert.ok(r.emptied);
});

test("pickWord avoids repeats until exhausted", () => {
  const used = new Set();
  let w;
  while ((w = pickWord("holidays", used)) && used.size < 10) {
    assert.ok(!used.has(w));
    used.add(w);
  }
  assert.equal(used.size, 10);
});

test("pickModes always leads with classic and is at least length 2", () => {
  for (let i = 0; i < 10; i++) {
    const modes = pickModes(i % 6);
    assert.equal(modes[0], "classic");
    assert.ok(modes.length >= 2);
  }
});
