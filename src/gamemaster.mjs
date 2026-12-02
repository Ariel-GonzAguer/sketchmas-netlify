// The Game Master — Sketchmas's announcer.
// Deterministic personality: festive, a little smug, loves a good wrong guess.
// No external model; every line is local so it works offline and judges fast.

const OPENERS = {
  classic: "Classic rules: one draws, everyone shouts. You know this one.",
  blind: [
    "Blind ink round: the artist draws from memory — and from faith.",
    "Trust your hand, artist. Your eyes are on vacation.",
  ],
  relay: [
    "Relay! One drawing, many hands. Fifteen seconds each — no hogging the pencil.",
    "Relay time. Continue your predecessor's masterpiece. Or ruin it. Your call.",
  ],
  telephone: [
    "Telephone: draw it, describe it, draw it again. Chaos is the point.",
    "Broken telephone, with pictures. What could possibly go wrong.",
  ],
  reverse: [
    "Reverse round: the SLOWEST right answer wins. Panic accordingly.",
    "Slow and steady takes the points this round. Turtles on top.",
  ],
};

const CHEERS = [
  "Right on the nose! {who} pockets {points} points.",
  "{who} sees it! {points} points, well hunted.",
  "That's the word! {who} +{points}. The rest of you: hurt feelings.",
  "Bingo — {who} with {points}. Was it the snowball or the guess that helped?",
];

const SKIPS = [
  "The artist folds. The word was {word} — a classic surrender.",
  "Skipped! It was {word}. We shall never speak of this drawing.",
  "{word}. That's what it was. Apparently.",
];

const ROUND_ENDS = [
  "Time! The word was {word}. Some of you were… close-ish.",
  "Pencils down. It was {word}. I've seen worse. Not today, but I've seen it.",
  "The round ends. {word}, friends. {word}.",
];

const GAME_OVER = [
  "That's the game! {champ} takes the crown — and the bragging rights.",
  "Final board: {champ} on top. The sleigh rides home with them.",
  "{champ} wins! Everyone else: wonderful effort, better luck next winter.",
];

const JOINS = [
  "{who} slides in on a sled. Welcome.",
  "{who} arrived! The elves were getting worried.",
  "Look who it is: {who}. Grab a pencil.",
];

function pick(list, seed) {
  // cheap stable "random": hash the seed into an index
  let h = 0;
  for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) | 0;
  const i = Math.abs(h) % list.length;
  return list[i];
}

function fill(line, vars) {
  return line.replace(/\{(\w+)\}/g, (_, k) => vars?.[k] ?? "");
}

export function gameMasterLine(kind, vars = {}, seed = kind) {
  switch (kind) {
    case "round-start": {
      const list = OPENERS[vars.mode] ?? OPENERS.classic;
      return fill(pick(list, seed + (vars.mode ?? "")), vars);
    }
    case "correct": return fill(pick(CHEERS, seed), vars);
    case "skip": return fill(pick(SKIPS, seed), vars);
    case "round-end": return fill(pick(ROUND_ENDS, seed), vars);
    case "game-over": return fill(pick(GAME_OVER, seed), vars);
    case "join": return fill(pick(JOINS, seed), vars);
    default: return "";
  }
}
