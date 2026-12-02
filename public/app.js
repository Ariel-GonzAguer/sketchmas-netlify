// Sketchmas client — dumb and happy: the Netlify Server owns the truth.
// This file renders whatever the server says and forwards input.

const $ = (sel) => document.querySelector(sel);
const views = {
  home: $("#view-home"), lobby: $("#view-lobby"),
  game: $("#view-game"), scores: $("#view-scores"),
};

let ws = null;
let me = null; // { id, nickname, isHost }
let joinedCode = null;
let amArtist = false;
let blindMode = false; // blind: you don't see your own strokes
let strokes = [];

function show(name) {
  for (const [k, el] of Object.entries(views)) el.classList.toggle("hidden", k !== name);
}

function connect(code, nickname, existingId) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.addEventListener("open", () => {
    ws.send(JSON.stringify({ type: "join", code, nickname, id: existingId }));
  });
  ws.addEventListener("close", (ev) => {
    // 1012 = server restarting (deploy / instance swap): reconnect at once
    if (ev.code === 1012) return connect(code, nickname, me?.id);
    sys("Connection lost — reconnecting…");
    setTimeout(() => { if (joinedCode) connect(joinedCode, nickname, me?.id); }, 1500);
  });
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    handle(msg);
  });
}

// ---------- server events ----------

function handle(msg) {
  const handlers = {
    joined: onJoined,
    "player-joined": () => renderLobby(msg.state),
    "player-left": () => {
      renderPlayers(msg.state);
      sys(`${msg.state ? "someone" : "someone"} left the room`);
    },
    "round-start": () => onRoundStart(msg),
    "your-word": () => {
      amArtist = true;
      $("#g-word").textContent = msg.word.toUpperCase();
      $("#g-overlay").classList.add("hidden");
      $("#g-overlay").innerHTML = "";
      toolsEnabled(true);
      sys(`Your word: ${msg.word} — mode: ${msg.mode}`);
      blindMode = msg.mode === "blind";
    },
    stroke: () => drawStroke(msg.stroke),
    chat: () => addChat(msg.nickname, msg.text),
    "correct-guess": () => {
      addChat(msg.nickname, `guessed it! +${msg.points}`, "win");
      renderPlayers(msg.state);
    },
    "round-over": () => {
      sys(`The word was “${msg.word}”.`);
      strokes = [];
      redrawAll();
    },
    reaction: () => emojiRain(msg.emoji),
    freeze: () => {
      sys(`${msg.by} froze the clock — +10 seconds.`);
      $("#g-timer").classList.add("frozen");
      setTimeout(() => $("#g-timer").classList.remove("frozen"), 1200);
      startTimer({ roundEndsAt: msg.until, turnEndsAt: null });
    },
    hint: () => {
      $("#g-hint").style.display = "inline";
      $("#g-hint").textContent = msg.word;
      sys(`A little bird sold you a letter: ${msg.word}`);
    },
    "relay-reveal": () => sys("Relay complete!"),
    "relay-turn-over": () => {
      amArtist = false; // your slice ended; wait for your-word if you're next
      toolsEnabled(false);
      sys("The pencil moves on…");
    },
    "phone-prompt": () => {
      $("#phone-form").classList.remove("hidden");
      $("#phone-input").focus();
      sys("Your turn: describe what you see in words.");
    },
    "phone-passed": () => {
      renderPlayers(msg.state);
      $("#phone-form").classList.add("hidden");
    },
    "game-over": () => showScores(msg.standings),
    pong: () => {},
    error: () => sys(`⚠ ${msg.error}`),
  };
  handlers[msg.type]?.(msg);
}

function onJoined(msg) {
  me = msg.you;
  joinedCode = msg.state.code;
  $("#room-code").textContent = msg.state.code;
  $("#player-count").textContent = msg.state.players.length;
  localStorage.setItem("sketchmas-nickname", me.nickname);
  strokes = msg.strokes ?? [];
  if (msg.state.status === "lobby") {
    show("lobby");
    renderLobby(msg.state);
  } else {
    show("game");
    renderPlayers(msg.state);
    redrawAll();
    amArtist = false;
    $("#g-word").textContent = "????";
    toolsEnabled(false);
  }
  $("#btn-start").classList.toggle("hidden", !me.isHost);
}

function renderLobby(state) {
  show("lobby");
  $("#player-count").textContent = state.players.length;
  renderPlayers(state);
}

function renderPlayers(state) {
  const list = state.players.map((p) => ({
    ...p,
    me: p.id === me?.id,
    host: p.id === state.hostId,
  }));
  const toLi = (p) => {
    const li = document.createElement("li");
    li.className = `${p.me ? "me" : ""} ${p.host ? "host" : ""}`.trim();
    li.innerHTML = `<span>${p.nickname}${p.connected ? "" : ' <span class="offline">offline</span>'}</span>` +
      (state.status === "playing" ? `<span class="pts">${p.score}</span>` : "");
    return li;
  };
  $("#lobby-players").replaceChildren(...list.map(toLi));
  $("#g-players").replaceChildren(...list.map(toLi));
  $("#g-round").textContent = `${Math.max(1, state.roundIndex + 1)}/${state.roundTotal}`;
  $("#g-mode").textContent = state.mode ?? "classic";
}

function onRoundStart(msg) {
  show("game");
  amArtist = false;
  blindMode = msg?.mode === "blind";
  strokes = [];
  redrawAll();
  $("#g-hint").style.display = "none";
  $("#g-timer").classList.remove("frozen");
  $("#g-word").textContent = amArtist ? $("#g-word").textContent : "????";
  toolsEnabled(false);
  $("#phone-form").classList.add("hidden");
  $("#g-overlay").classList.remove("hidden");
  $("#g-overlay").innerHTML = `<div><div class="big">${modeName(msg?.mode)} round!</div>
    <p class="hint">${modeRules(msg?.mode)}</p></div>`;
  setTimeout(() => {
    if (!amArtist) $("#g-overlay").classList.add("hidden");
  }, 2600);
  renderPlayers(msg.state);
  startTimer(msg.state);
}

const MODE_NAMES = {
  classic: "Classic", blind: "Blind ink", relay: "Relay", telephone: "Telephone", reverse: "Shush!",
};
const MODE_RULES = {
  classic: "One of you draws, the rest guess in the chat.",
  blind: "The artist draws without seeing their own ink.",
  relay: "Each artist gets 15s to continue the previous slice.",
  telephone: "Draw, describe in text, draw again from the text.",
  reverse: "The slowest correct guess wins — no rush.",
};
const modeName = (m) => MODE_NAMES[m] ?? "Mystery";
const modeRules = (m) => MODE_RULES[m] ?? "Good luck out there.";

// ---------- timer ----------

let timerHandle = null;
function startTimer(state) {
  clearInterval(timerHandle);
  const endsAt = state?.turnEndsAt ?? state?.roundEndsAt ?? Date.now();
  const tick = () => {
    const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
    const el = $("#g-timer");
    el.textContent = left;
    el.classList.toggle("low", left <= 10);
    if (left <= 0) clearInterval(timerHandle);
  };
  tick();
  timerHandle = setInterval(tick, 500);
}

// ---------- canvas ----------

const canvas = $("#canvas");
const ctx = canvas.getContext("2d");

function drawStroke(s) {
  if (s.relayBoundary) {
    // relay slice boundary: don't draw anything, it's a separator marker
    return;
  }
  if (s.clear) {
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const [x0, y0] = denorm(s.points[0]);
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  for (let i = 1; i < s.points.length; i++) {
    const [x, y] = denorm(s.points[i]);
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

const denorm = ([x, y]) => [x * canvas.width, y * canvas.height];
const norm = (x, y) => [x / canvas.width, y / canvas.height];

function redrawAll() {
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const s of strokes) drawStroke(s);
}

function beginStroke() { return { color: $("#color").value, width: Number($("#width").value), points: [] }; }
let current = null;

canvas.addEventListener("pointerdown", (ev) => {
  if (!amArtist) return;
  canvas.setPointerCapture(ev.pointerId);
  current = beginStroke();
  addPoint(ev);
});
canvas.addEventListener("pointermove", (ev) => {
  if (!current) return;
  addPoint(ev);
});
canvas.addEventListener("pointerup", () => {
  if (!current) return;
  if (current.points.length < 2) current.points.push(current.points[0]);
  strokes.push(current);
  send({ type: "stroke", ...current });
  current = null;
});

function addPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = (ev.clientX - rect.left) / rect.width;
  const y = (ev.clientY - rect.top) / rect.height;
  current.points.push([x, y]);
  if (!blindMode) drawStroke(current); // blind artists draw blind
}

function toolsEnabled(on) {
  $("#tools").style.visibility = on ? "visible" : "hidden";
}

$("#btn-clear").addEventListener("click", () => {
  if (!amArtist) return;
  const clearStroke = { clear: true, points: [] };
  strokes.push(clearStroke);
  send({ type: "stroke", ...clearStroke });
});

$("#btn-skip").addEventListener("click", () => send({ type: "skip" }));

// ---------- chat / guessing ----------

$("#chat-form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const input = $("#chat-input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  if (amArtist) return sys("You're drawing — no hints!");
  send({ type: "chat", text });
});

// ---------- lobby actions ----------

$("#btn-create").addEventListener("click", async () => {
  const nickname = $("#nickname").value.trim() || "Anonymous elf";
  const pack = $("#pack").value;
  const res = await fetch("/api/rooms", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ nickname, pack }),
  });
  const { code } = await res.json();
  location.hash = code;
  connect(code, nickname, null);
});

$("#btn-join").addEventListener("click", () => {
  const code = $("#join-code").value.trim().toUpperCase();
  if (code.length !== 4) return sys("Room codes are 4 characters.");
  const nickname = $("#nickname").value.trim() || "Anonymous elf";
  location.hash = code;
  if ($("#spectate").checked) return spectate(code, nickname);
  connect(code, nickname, null);
});

// ---------- spectators ----------
function spectate(code, nickname) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.addEventListener("open", () => {
    ws.send(JSON.stringify({ type: "spectate", code, nickname }));
  });
  ws.addEventListener("message", (ev) => handle(JSON.parse(ev.data)));
}

// ---------- reactions & power-ups ----------

for (const btn of document.querySelectorAll("button.react")) {
  btn.addEventListener("click", () => send({ type: "react", emoji: btn.dataset.emoji }));
}

$("#guesser-powerups").addEventListener("click", (ev) => {
  const kind = ev.target.dataset?.kind;
  if (kind) send({ type: "powerup", kind });
});
$("#btn-snowbomb").addEventListener("click", () => send({ type: "powerup", kind: "snowbomb" }));

function emojiRain(emoji) {
  const wrap = document.createElement("div");
  wrap.className = "emoji-rain";
  const canvasWrap = document.querySelector(".canvas-wrap");
  canvasWrap.append(wrap);
  for (let i = 0; i < 8; i++) {
    const drop = document.createElement("span");
    drop.textContent = emoji;
    drop.style.left = `${Math.random() * 92}%`;
    drop.style.animationDelay = `${Math.random() * 0.6}s`;
    wrap.append(drop);
  }
  setTimeout(() => wrap.remove(), 3000);
}

$("#phone-form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const input = $("#phone-input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  $("#phone-form").classList.add("hidden");
  send({ type: "phone", text });
});

$("#btn-start").addEventListener("click", () => send({ type: "start" }));
$("#btn-leave").addEventListener("click", () => {
  ws?.close();
  ws = null; joinedCode = null;
  show("home");
});
$("#join-code").addEventListener("keydown", (ev) => {
  if (ev.key === "Enter") $("#btn-join").click();
});

$("#btn-again").addEventListener("click", () => {
  // the room survives on the server: back to the lobby for a rematch
  if (joinedCode) { show("lobby"); return; }
  show("home");
});

// ---------- chat helpers ----------

function addChat(nickname, text, cls = "") {
  const line = document.createElement("div");
  if (cls) line.className = cls;
  line.innerHTML = `<span class="nick"></span><span class="txt"></span>`;
  line.querySelector(".nick").textContent = `${nickname}:`;
  line.querySelector(".txt").textContent = text;
  const box = $("#chat");
  box.append(line);
  box.scrollTop = box.scrollHeight;
  return line;
}
// ---------- final podium ----------

function showScores(standings) {
  show("scores");
  const list = $("#scores-list");
  const medals = ["🥇", "🥈", "🥉"];
  const top = standings.slice(0, 3);
  const rest = standings.slice(3);
  $("#scores-title").textContent =
    top.length ? `${medals[0]} ${top[0].nickname} takes the crown!` : "Scores";
  list.replaceChildren(
    ...top.map((p, i) => {
      const li = document.createElement("li");
      li.className = "podium";
      li.innerHTML = `<span class="medal"></span><span class="name"></span><span class="pts"></span>`;
      li.querySelector(".medal").textContent = medals[i];
      li.querySelector(".name").textContent = p.nickname;
      li.querySelector(".pts").textContent = `${p.score} pts`;
      if (p.id === me?.id) li.classList.add("me");
      return li;
    }),
    ...rest.map((p) => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="name"></span><span class="pts"></span>`;
      li.querySelector(".name").textContent = p.nickname;
      li.querySelector(".pts").textContent = `${p.score} pts`;
      if (p.id === me?.id) li.classList.add("me");
      return li;
    }),
  );
}

function sys(text) { addChat("✨", text, "sys"); }

function send(obj) {
  ws?.send(JSON.stringify(obj));
}

// keep the seat warm: a ping every 20s doubles as liveness
setInterval(() => { if (ws?.readyState === 1) send({ type: "ping" }); }, 20_000);

// ---------- boot ----------

$("#nickname").value = localStorage.getItem("sketchmas-nickname") ?? "";
redrawAll();
const fromHash = location.hash.replace("#", "").toUpperCase();
if (/^[A-Z2-9]{4}$/.test(fromHash)) {
  $("#join-code").value = fromHash;
  connect(fromHash, $("#nickname").value.trim() || "Anonymous elf", null);
}
