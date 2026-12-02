import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addPlayer, addSpectator, buyPowerup, createRoom, currentArtist,
  handleGuess, hintWord, publicState, startGame, tick, scoreGuess,
} from "../src/game.mjs";

function playingRoom(mode) {
  const room = createRoom("TEST", null, "holidays");
  addPlayer(room, "a", "Ana");
  addPlayer(room, "b", "Beto");
  startGame(room, 0);
  if (mode) room.mode = mode;
  return room;
}

test("reverse scoring rewards patience, classic rewards speed", () => {
  // classic: guess with 80s left > guess with 5s left
  assert.ok(scoreGuess(80, 90) > scoreGuess(5, 90));
  // reverse: guess with 80s left < guess with 5s left
  assert.ok(scoreGuess(80, 90, true) < scoreGuess(5, 90, true));
  // both stay within the same band
  for (const rev of [false, true]) {
    assert.ok(scoreGuess(80, 90, rev) >= 60 && scoreGuess(5, 90, rev) <= 100);
  }
});

test("freeze adds 10s to the round clock, once per player", () => {
  const room = playingRoom("reverse");
  const guesser = currentArtist(room) ? [...room.players.values()].find((p) => p.id !== currentArtist(room).id) : null;
  guesser.score = 100;
  const before = room.roundEndsAt;
  const r = buyPowerup(room, guesser, "freeze", Date.now());
  assert.ok(r.ok);
  assert.equal(room.roundEndsAt - before, 10_000);
  guesser.score += 100;
  const again = buyPowerup(room, guesser, "freeze", Date.now());
  assert.match(again.error, /already used/);
});

test("power-ups reject players without points", () => {
  const room = playingRoom("classic");
  const guesser = [...room.players.values()].find((p) => p.id !== currentArtist(room).id);
  guesser.score = 10;
  assert.equal(buyPowerup(room, guesser, "hint", Date.now()).error, "not enough points");
});

test("snowbomb is artist-only and clears the canvas history", () => {
  const room = playingRoom("classic");
  const artist = currentArtist(room);
  const guesser = [...room.players.values()].find((p) => p.id !== artist.id);
  guesser.score = 100;
  assert.match(buyPowerup(room, guesser, "snowbomb", Date.now()).error, /only the artist/);
  artist.score = 100;
  room.strokes.push({ points: [[0, 0], [1, 1]], by: artist.id });
  const before = room.strokes.length;
  const r = buyPowerup(room, artist, "snowbomb", Date.now());
  assert.ok(r.ok);
  assert.ok(room.strokes.length > before); // the clear marker was appended
  assert.equal(room.strokes.at(-1).clear, true);
});

test("hint reveals one letter to the buyer only", () => {
  const room = playingRoom("classic");
  const guesser = [...room.players.values()].find((p) => p.id !== currentArtist(room).id);
  // the word is fully masked before any hint
  assert.ok(!/[a-z]/i.test(hintWord(room, guesser.id).replace(/ /g, "")));
  guesser.score = 100;
  const r = buyPowerup(room, guesser, "hint", Date.now());
  assert.ok(r.ok);
  assert.equal(typeof r.effect.index, "number");
  assert.equal(r.effect.letter, room.word[r.effect.index].toLowerCase());
  // masked view exposes exactly that letter position
  const masked = hintWord(room, guesser.id);
  assert.equal(masked[r.effect.index].toLowerCase(), r.effect.letter);
  // public state never carries hints or the word
  assert.ok(!JSON.stringify(publicState(room)).includes(`"${room.word}"`));
});

test("round-over reveals the finished word, never the next one", () => {
  const room = playingRoom("classic");
  const firstWord = room.word;
  const events = tick(room, room.roundEndsAt + 5);
  const over = events.find((e) => e.type === "round-over");
  assert.ok(over);
  assert.equal(over.word, firstWord);
  assert.notEqual(room.word, firstWord);
  // the new word must not appear anywhere in the event payload
  assert.ok(!JSON.stringify(events).includes(`"${room.word}"`));
});

test("spectators join without touching players", () => {
  const room = playingRoom("classic");
  const before = room.players.size;
  addSpectator(room, "spect1", "Nosy reindeer");
  assert.equal(room.players.size, before);
  assert.equal(publicState(room).spectators.length, 1);
});
