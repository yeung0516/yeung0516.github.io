import { createAudio } from "./audio.js";
import { documentLang, languagePackComplete, otherLang, resolveLang, t } from "./i18n.js";
import {
  canAcceptNearbyGuest,
  canUseNearbyWebrtc,
  createPeer,
  decodeQrFromImageData,
  drawQr,
  nearbySeatCount,
  packSignal,
  sendJson,
  unpackSignal,
  waitIce,
} from "./nearby.js";
import {
  FAST_GAME_MS,
  GAME_MS,
  MAX_PLAYERS,
  MINI_GAMES,
  capScore,
  drumHitQuality,
  isValidUsername,
  matchTotal,
  mulberry32,
  rollingLeaderboard,
  sanitizeUsername,
  scoreDrumDash,
  scoreStarPop,
} from "./rules.js";
import {
  HOST_ID,
  applyNearbyScore,
  createGuestSession,
  createHostSession,
  guestApplyRoster,
  guestApplyWelcome,
  hostAcceptHello,
  markNearbyReady,
  nearbyRoster as sessionRoster,
  readyMessage,
  relayGuestIds,
  rosterMessage,
  scoreMessage,
} from "./nearby-session.js";
import { nextGameAction, rosterFromRoom, scoreRows, shouldShowWaitingRoom } from "./sync.js";
import {
  answerTeach,
  checkRunningCount,
  choiceSeed,
  countChoices,
  countHint,
  createLesson,
  currentCard,
  dealHand,
  displayedRunningCount,
  handTotal,
  hiLoValue,
  hitHand,
  levelComplete,
  nextLevelId,
  oddsHintReady,
  standHand,
} from "./count21.js";

const COLORS = ["#ffb703", "#2fbfa8", "#8b74e8", "#ff7a59", "#4ea8de"];
const STORE_LANG = "pvp-lang";
const STORE_MUTE = "pvp-mute";
const STORE_BOARD = "pvp-board";

const params = new URLSearchParams(location.search);
const FAST = params.get("fast") === "1";
const COUNT_SEED = Number(params.get("seed") || 21);
const GAME_TIME = FAST ? FAST_GAME_MS : GAME_MS;
const audio = createAudio();

const state = {
  lang: resolveLang(localStorage.getItem(STORE_LANG)),
  username: "",
  mode: "home",
  players: [],
  me: "local",
  gameIndex: 0,
  scores: {},
  live: 0,
  nearby: null,
  socket: null,
  room: null,
  readySent: false,
  lesson: null,
};

const els = {
  home: document.getElementById("screenHome"),
  wait: document.getElementById("screenWait"),
  game: document.getElementById("screenGame"),
  score: document.getElementById("screenScore"),
  board: document.getElementById("screenBoard"),
  nearby: document.getElementById("screenNearby"),
  count: document.getElementById("screenCount"),
  username: document.getElementById("username"),
  playerCount: document.getElementById("playerCount"),
  waitCanvas: document.getElementById("waitCanvas"),
  waitHint: document.getElementById("waitHint"),
  addGuestBtn: document.getElementById("addGuestBtn"),
  gameCanvas: document.getElementById("gameCanvas"),
  drumPad: document.getElementById("drumPad"),
  starStage: document.getElementById("starStage"),
  gameTitle: document.getElementById("gameTitle"),
  gameHint: document.getElementById("gameHint"),
  timeLeft: document.getElementById("timeLeft"),
  liveScore: document.getElementById("liveScore"),
  scoreList: document.getElementById("scoreList"),
  scoreHint: document.getElementById("scoreHint"),
  boardList: document.getElementById("boardList"),
  boardEmpty: document.getElementById("boardEmpty"),
  homeNote: document.getElementById("homeNote"),
  langBtn: document.getElementById("langBtn"),
  muteBtn: document.getElementById("muteBtn"),
  nearbyWork: document.getElementById("nearbyWork"),
  qrCanvas: document.getElementById("qrCanvas"),
  signalBox: document.getElementById("signalBox"),
  scanVideo: document.getElementById("scanVideo"),
};

function apiBase() {
  return params.get("api") || document.documentElement.dataset.apiBase || "";
}

function show(name) {
  state.mode = name;
  for (const key of ["home", "wait", "game", "score", "board", "nearby", "count"]) {
    els[key].classList.toggle("hidden", key !== name);
  }
}

function applyLang() {
  document.documentElement.lang = documentLang(state.lang);
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = t(state.lang, node.dataset.i18n);
  });
  els.langBtn.textContent = t(state.lang, "lang");
  els.muteBtn.textContent = t(state.lang, audio.isMuted() ? "muted" : "mute");
  if (state.mode === "game") {
    els.gameTitle.textContent = t(state.lang, state.gameIndex === 0 ? "starPop" : "drumDash");
    els.gameHint.textContent = t(state.lang, state.gameIndex === 0 ? "starHint" : "drumHint");
  }
  if (state.mode === "count") renderCountLesson();
}

function requireName() {
  const name = sanitizeUsername(els.username.value);
  if (!isValidUsername(name)) {
    els.homeNote.textContent = t(state.lang, "nameNeeded");
    els.username.focus();
    return "";
  }
  state.username = name;
  els.username.value = name;
  sessionStorage.setItem("pvp-name", name);
  return name;
}

function fitCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(320, Math.round(rect.width || canvas.width));
  const height = Math.max(420, Math.round(rect.height || canvas.height));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return { width, height };
}

function localPlayers() {
  return [{ id: state.me || "local", username: state.username, color: COLORS[0], score: 0 }];
}

function colorizeRoster(players) {
  return (players || []).map((player, index) => ({
    ...player,
    color: COLORS[index % COLORS.length],
    score: Number(player.score) || 0,
  }));
}

function drawStar(ctx, x, y, r) {
  ctx.save();
  ctx.fillStyle = "#ffc857";
  ctx.beginPath();
  for (let i = 0; i < 5; i += 1) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const b = a + Math.PI / 5;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    ctx.lineTo(x + Math.cos(b) * r * 0.45, y + Math.sin(b) * r * 0.45);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawBlob(ctx, x, y, color, label, bob) {
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, 0, 28, 24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.ellipse(0, -22, 18, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#23405a";
  ctx.beginPath();
  ctx.arc(-8, -4, 3, 0, Math.PI * 2);
  ctx.arc(8, -4, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ff8fab";
  ctx.beginPath();
  ctx.ellipse(-14, 4, 4, 2.5, 0, 0, Math.PI * 2);
  ctx.ellipse(14, 4, 4, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#23405a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 4, 8, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.fillStyle = "#23405a";
  ctx.font = "700 12px Trebuchet MS, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(label, 0, 40);
  ctx.restore();
}

function drawMeadow(ctx, canvas, now) {
  ctx.fillStyle = "#8fd6ff";
  ctx.fillRect(0, 0, canvas.width, 190);
  ctx.fillStyle = "#ffe08a";
  ctx.beginPath();
  ctx.arc(300, 48, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.ellipse(70, 50, 36, 16, 0, 0, Math.PI * 2);
  ctx.ellipse(210, 78, 42, 18, 0, 0, Math.PI * 2);
  ctx.ellipse(150, 36, 28, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#b7e38a";
  ctx.beginPath();
  ctx.ellipse(80, 230, 120, 40, 0, 0, Math.PI * 2);
  ctx.ellipse(280, 240, 140, 46, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c8f0a8";
  ctx.fillRect(0, 210, canvas.width, 210);
  ctx.fillStyle = "#f7d48a";
  ctx.fillRect(118, 300, 124, 54);
  ctx.fillStyle = "#ff8fab";
  for (let i = 0; i < 7; i += 1) {
    const x = 24 + i * 48;
    const y = 360 + Math.sin(now / 400 + i) * 2;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff4b0";
    ctx.beginPath();
    ctx.arc(x, y, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ff8fab";
  }
}

let waitAnim = 0;
let waitWalkers = [];
function startWaitingRoom(players) {
  state.players = players;
  els.playerCount.textContent = String(players.length);
  show("wait");
  els.addGuestBtn.classList.toggle("hidden", !(state.nearby?.role === "host" && canAcceptNearbyGuest(state.nearby.guests.length)));
  cancelAnimationFrame(waitAnim);
  const canvas = els.waitCanvas;
  const size = fitCanvas(canvas);
  const ctx = canvas.getContext("2d");
  waitWalkers = players.map((player, index) => ({
    ...player,
    x: 50 + index * 58,
    y: size.height - 170 + (index % 2) * 28,
    vx: index % 2 ? 0.6 : -0.5,
    color: player.color || COLORS[index % COLORS.length],
  }));
  const tick = (now) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawMeadow(ctx, canvas, now);
    waitWalkers.forEach((walker, index) => {
      walker.x += walker.vx;
      if (walker.x < 36 || walker.x > canvas.width - 36) walker.vx *= -1;
      drawBlob(ctx, walker.x, walker.y, walker.color, walker.username, Math.sin(now / 240 + index) * 4);
    });
    waitAnim = requestAnimationFrame(tick);
  };
  waitAnim = requestAnimationFrame(tick);
}

function stopWaitingRoom() {
  cancelAnimationFrame(waitAnim);
}

function setLive(score) {
  state.live = score;
  els.liveScore.textContent = String(score);
}

function playStarPop() {
  const canvas = els.gameCanvas;
  const size = fitCanvas(canvas);
  const ctx = canvas.getContext("2d");
  const rng = mulberry32(Date.now() % 100000);
  const items = [];
  let hits = 0;
  let storms = 0;
  let combo = 0;
  let comboBonus = 0;
  const started = performance.now();
  els.starStage.classList.remove("hidden");
  els.drumPad.classList.add("hidden");
  els.gameTitle.textContent = t(state.lang, "starPop");
  els.gameHint.textContent = t(state.lang, "starHint");

  function spawn() {
    items.push({
      x: 28 + rng() * (size.width - 56),
      y: 48 + rng() * (size.height - 96),
      storm: rng() < 0.22,
      r: 20,
      born: performance.now(),
    });
  }

  for (let i = 0; i < 7; i += 1) spawn();

  function pointer(event) {
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * size.width;
    const y = ((event.clientY - rect.top) / rect.height) * size.height;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = items[i];
      const dx = item.x - x;
      const dy = item.y - y;
      if (dx * dx + dy * dy <= (item.r + 10) ** 2) {
        items.splice(i, 1);
        if (item.storm) {
          storms += 1;
          combo = 0;
          audio.storm();
        } else {
          hits += 1;
          combo += 1;
          if (combo > 0 && combo % 4 === 0) comboBonus += 8;
          audio.pop();
        }
        setLive(scoreStarPop({ hits, storms, comboBonus }));
        spawn();
        break;
      }
    }
  }

  canvas.onpointerdown = pointer;
  let spawnAt = 0;
  let raf = 0;
  const loop = (now) => {
    const elapsed = now - started;
    const left = Math.max(0, GAME_TIME - elapsed);
    els.timeLeft.textContent = String(Math.ceil(left / 1000));
    if (now > spawnAt && items.length < 8) {
      spawn();
      spawnAt = now + (FAST ? 180 : 420);
    }
    ctx.clearRect(0, 0, size.width, size.height);
    ctx.fillStyle = "#9fe0ff";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.fillStyle = "#ffe08a";
    ctx.beginPath();
    ctx.arc(size.width - 48, 42, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.ellipse(70, 46, 34, 14, 0, 0, Math.PI * 2);
    ctx.ellipse(size.width * 0.55, 70, 40, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#c8f0a8";
    ctx.fillRect(0, size.height - 54, size.width, 54);
    items.forEach((item) => {
      if (item.storm) {
        ctx.fillStyle = "#8aa0b8";
        ctx.beginPath();
        ctx.ellipse(item.x, item.y, 22, 15, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        drawStar(ctx, item.x, item.y, 18);
      }
    });
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (now - items[i].born > (FAST ? 900 : 1800)) items.splice(i, 1);
    }
    while (items.length < 7) spawn();
    if (left <= 0) {
      canvas.onpointerdown = null;
      finishGame("star-pop", capScore("star-pop", scoreStarPop({ hits, storms, comboBonus })));
      return;
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  window.__pvpTest.tapStar = () => {
    const star = items.find((item) => !item.storm);
    if (!star) spawn();
    const target = items.find((item) => !item.storm);
    if (!target) return;
    hits += 1;
    combo += 1;
    items.splice(items.indexOf(target), 1);
    setLive(scoreStarPop({ hits, storms, comboBonus }));
  };
  window.__pvpTest.starSpread = () => {
    const stars = items.filter((item) => !item.storm);
    const ys = stars.map((item) => item.y);
    return {
      count: items.length,
      minY: ys.length ? Math.min(...ys) : 0,
      maxY: ys.length ? Math.max(...ys) : 0,
      height: size.height,
    };
  };
  window.__pvpTest.stopLoop = () => cancelAnimationFrame(raf);
}

function playDrumDash() {
  let perfect = 0;
  let good = 0;
  let mash = 0;
  const started = performance.now();
  const beatEvery = FAST ? 280 : 500;
  let nextBeat = started + beatEvery;
  els.starStage.classList.add("hidden");
  els.drumPad.classList.remove("hidden");
  els.gameTitle.textContent = t(state.lang, "drumDash");
  els.gameHint.textContent = t(state.lang, "drumHint");
  setLive(0);

  function hit() {
    const now = performance.now();
    const quality = drumHitQuality(now - nextBeat + beatEvery);
    if (quality === "perfect") perfect += 1;
    else if (quality === "good") good += 1;
    else mash += 1;
    audio.drum();
    setLive(scoreDrumDash({ perfect, good, mash }));
  }

  els.drumPad.onclick = hit;
  window.__pvpTest.tapDrum = hit;
  const onKey = (event) => {
    if (event.code === "Space") {
      event.preventDefault();
      hit();
    }
  };
  window.addEventListener("keydown", onKey);

  let raf = 0;
  const loop = (now) => {
    const left = Math.max(0, GAME_TIME - (now - started));
    els.timeLeft.textContent = String(Math.ceil(left / 1000));
    if (now >= nextBeat) {
      audio.beat();
      nextBeat += beatEvery;
    }
    if (left <= 0) {
      els.drumPad.onclick = null;
      window.removeEventListener("keydown", onKey);
      finishGame("drum-dash", capScore("drum-dash", scoreDrumDash({ perfect, good, mash })));
      return;
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}

function startMatch() {
  stopWaitingRoom();
  state.gameIndex = 0;
  state.readySent = false;
  state.scores[state.me] = {};
  show("game");
  setLive(0);
  playStarPop();
}

function playCurrentGame() {
  stopWaitingRoom();
  state.readySent = false;
  show("game");
  setLive(0);
  if (state.gameIndex === 0) playStarPop();
  else playDrumDash();
}

function broadcastNearby(payload) {
  if (!state.nearby) return;
  if (state.nearby.role === "host") {
    state.nearby.guests.forEach((guest) => sendJson(guest.channel, payload));
    return;
  }
  sendJson(state.nearby.channel, payload);
}

function finishGame(gameId, score) {
  state.scores[state.me] = state.scores[state.me] || {};
  state.scores[state.me][gameId] = score;
  const mine = state.players.find((player) => player.id === state.me);
  if (mine) mine.score = matchTotal(state.scores[state.me]);
  if (state.socket) {
    state.socket.send(JSON.stringify({ type: "score", gameId, score }));
  }
  if (state.nearby?.session) {
    applyNearbyScore(state.nearby.session, scoreMessage(state.nearby.session, gameId, score));
    if (state.nearby.role === "host") {
      state.players = colorizeRoster(sessionRoster(state.nearby.session));
      broadcastNearby(rosterMessage(state.nearby.session));
    } else {
      sendJson(state.nearby.channel, scoreMessage(state.nearby.session, gameId, score));
    }
  }
  renderScores();
  show("score");
}

function renderScores() {
  const rows = scoreRows(state.players, state.me, state.scores[state.me] || {});
  els.scoreList.innerHTML = rows.map((row) => `<li><span>${escapeHtml(row.username)}</span><span>${row.total}</span></li>`).join("");
  const last = state.gameIndex >= MINI_GAMES.length - 1;
  document.getElementById("nextBtn").textContent = t(state.lang, last ? "again" : "next");
}

function applyRoom(room, type) {
  state.room = room;
  state.players = rosterFromRoom(room, COLORS);
  els.playerCount.textContent = String(state.players.length);
  if (shouldShowWaitingRoom(room.phase, state.mode) || (room.phase === "waiting" && state.mode === "wait")) {
    startWaitingRoom(state.players);
  }
  if (state.mode === "score") {
    renderScores();
    if (room.readyCount) els.scoreHint.textContent = t(state.lang, "waitOthers");
  }
  if (type === "start") startMatch();
  if (type === "advance") {
    state.gameIndex = room.gameIndex;
    const action = nextGameAction(room);
    if (action === "results") {
      saveLocalScore(matchTotal(state.scores[state.me] || {}));
      audio.win();
      openBoard();
    } else if (action === "play") {
      playCurrentGame();
    }
  }
}

function handleSocketPayload(payload) {
  if (!payload) return;
  if (payload.room) applyRoom(payload.room, payload.type);
  else if (payload.type === "start") startMatch();
}

function nextAfterScore() {
  if (state.socket || state.nearby) {
    if (state.readySent) return;
    state.readySent = true;
    els.scoreHint.textContent = t(state.lang, "waitOthers");
    if (state.socket) state.socket.send(JSON.stringify({ type: "ready" }));
    if (state.nearby) handleNearbyReady(state.nearby.session?.me || state.me);
    return;
  }
  if (state.gameIndex < MINI_GAMES.length - 1) {
    state.gameIndex += 1;
    playCurrentGame();
    return;
  }
  saveLocalScore(matchTotal(state.scores[state.me] || {}));
  audio.win();
  openBoard();
}

function saveLocalScore(score) {
  const entries = readLocalBoard();
  entries.push({ username: state.username, score, gameId: "match", at: Date.now() });
  localStorage.setItem(STORE_BOARD, JSON.stringify(rollingLeaderboard(entries, Date.now(), undefined, 50)));
}

function readLocalBoard() {
  try {
    return JSON.parse(localStorage.getItem(STORE_BOARD) || "[]");
  } catch {
    return [];
  }
}

function renderBoard(entries) {
  els.boardEmpty.classList.toggle("hidden", entries.length > 0);
  els.boardList.innerHTML = entries
    .map((entry, index) => `<li><span>${index + 1}. ${escapeHtml(entry.username)}</span><span>${entry.score}</span></li>`)
    .join("");
}

async function openBoard() {
  show("board");
  renderBoard(rollingLeaderboard(readLocalBoard()));
  const base = apiBase();
  if (!base) return;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const response = await fetch(`${base.replace(/\/$/, "")}/leaderboard`, { signal: controller.signal });
    clearTimeout(timer);
    if (response.ok) {
      const data = await response.json();
      renderBoard(rollingLeaderboard(data.entries || []));
    }
  } catch {
    // Keep the local rolling board when the Worker is offline.
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function cardHtml(card, hidden = false) {
  if (!card) return "";
  if (hidden) return `<div class="play-card">?</div>`;
  const red = card.suit === "♥" || card.suit === "♦" ? " red" : "";
  return `<div class="play-card${red}">${card.rank}${card.suit}</div>`;
}

function renderCountLesson() {
  const lesson = state.lesson;
  if (!lesson) return;
  document.getElementById("countLevel").textContent = String(lesson.levelId);
  document.getElementById("countDeck").textContent = String(Math.max(0, lesson.deck.length - lesson.seen.length));
  document.getElementById("countRunning").textContent = displayedRunningCount(lesson);
  const hint = document.getElementById("countHint");
  const cards = document.getElementById("countCards");
  const choices = document.getElementById("countChoices");
  const hands = document.getElementById("handActions");
  const nextBtn = document.getElementById("countNextBtn");
  const feedback = document.getElementById("countFeedback");
  feedback.textContent = lesson.feedback === "good" ? t(state.lang, "countGood") : lesson.feedback === "retry" ? t(state.lang, "countRetry") : "";
  nextBtn.classList.toggle("hidden", !levelComplete(lesson));
  nextBtn.textContent = t(state.lang, nextLevelId(lesson.levelId) ? "nextLevel" : "lessonDone");

  if (lesson.kind === "teach") {
    hint.textContent = t(state.lang, "teachHint");
    const card = currentCard(lesson);
    cards.classList.remove("hand-layout");
    cards.innerHTML = card ? cardHtml(card) : lesson.seen.map((item) => cardHtml(item)).join("");
    choices.classList.toggle("hidden", !card);
    choices.innerHTML = `
      <button class="btn btn-teal" data-guess="1" type="button">+1</button>
      <button class="btn btn-gold" data-guess="0" type="button">0</button>
      <button class="btn btn-coral" data-guess="-1" type="button">-1</button>`;
    hands.classList.add("hidden");
  } else if (lesson.kind === "count") {
    hint.textContent = t(state.lang, "countAsk");
    const card = currentCard(lesson);
    cards.innerHTML = `${lesson.seen.map((item) => cardHtml(item)).join("")}${card ? cardHtml(card) : ""}`;
    const expected = lesson.count + (card ? hiLoValue(card.rank) : 0);
    const options = countChoices(expected, choiceSeed(lesson, expected));
    choices.classList.toggle("hidden", !card);
    choices.innerHTML = options.map((value) => `<button class="btn btn-teal" data-run="${value}" type="button">${value}</button>`).join("");
    hands.classList.add("hidden");
    cards.classList.remove("hand-layout");
  } else {
    hint.textContent = lesson.handOver ? t(state.lang, "countAsk") : t(state.lang, "handHint");
    const dealerCards = lesson.dealer.map((card, index) => cardHtml(card, !lesson.handOver && index === 1)).join("");
    cards.classList.add("hand-layout");
    cards.innerHTML = `<div class="hand-block dealer-hand"><div class="hand-label">${t(state.lang, "dealer")} ${handTotal(lesson.handOver ? lesson.dealer : lesson.dealer.slice(0, 1))}</div><div class="card-row">${dealerCards}</div></div><div class="hand-block player-hand"><div class="hand-label">${t(state.lang, "you")} ${handTotal(lesson.player)}</div><div class="card-row">${lesson.player.map((card) => cardHtml(card)).join("")}</div></div>`;
    hands.classList.toggle("hidden", lesson.handOver);
    if (lesson.handOver && lesson.awaitingCount) {
      const options = countChoices(lesson.count, choiceSeed(lesson, lesson.count));
      choices.classList.remove("hidden");
      choices.innerHTML = options.map((value) => `<button class="btn btn-teal" data-run="${value}" type="button">${value}</button>`).join("");
    } else {
      choices.classList.add("hidden");
    }
    if (lesson.handOver) {
      const playerTotal = handTotal(lesson.player);
      const dealerTotal = handTotal(lesson.dealer);
      const result = playerTotal > 21 || (dealerTotal <= 21 && dealerTotal > playerTotal) ? "youLose" : playerTotal === dealerTotal ? "push" : "youWin";
      if (oddsHintReady(lesson)) {
        const odds = countHint(lesson.count);
        feedback.textContent = `${t(state.lang, result)} ${t(state.lang, odds === "plus" ? "plusHint" : odds === "minus" ? "minusHint" : "evenHint")}`;
      } else if (lesson.feedback === "retry") {
        feedback.textContent = `${t(state.lang, result)} ${t(state.lang, "countRetry")}`;
      } else {
        feedback.textContent = t(state.lang, result);
      }
    }
  }

  choices.querySelectorAll("[data-guess]").forEach((button) => {
    button.onclick = () => {
      answerTeach(lesson, Number(button.dataset.guess));
      renderCountLesson();
    };
  });
  choices.querySelectorAll("[data-run]").forEach((button) => {
    button.onclick = () => {
      if (lesson.kind === "count") {
        const card = currentCard(lesson);
        const expected = lesson.count + (card ? hiLoValue(card.rank) : 0);
        if (Number(button.dataset.run) === expected && card) {
          lesson.seen.push(card);
          lesson.count = expected;
          lesson.index += 1;
          lesson.feedback = "good";
        } else {
          lesson.feedback = "retry";
        }
      } else {
        checkRunningCount(lesson, Number(button.dataset.run));
      }
      renderCountLesson();
    };
  });
}

function startCountLesson(levelId = 1) {
  if (!requireName()) return;
  audio.unlock();
  state.lesson = createLesson(levelId, COUNT_SEED);
  if (state.lesson.kind === "hand") dealHand(state.lesson);
  show("count");
  renderCountLesson();
}

async function startPractice() {
  if (!requireName()) return;
  audio.unlock();
  state.me = "local";
  startWaitingRoom(localPlayers());
}

async function startOnline() {
  if (!requireName()) return;
  const base = apiBase();
  if (!base) {
    els.homeNote.textContent = t(state.lang, "onlineNeedWorker");
    return;
  }
  audio.unlock();
  els.homeNote.textContent = t(state.lang, "connecting");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  const response = await fetch(`${base.replace(/\/$/, "")}/match`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: state.username }),
    signal: controller.signal,
  });
  clearTimeout(timer);
  if (!response.ok) {
    els.homeNote.textContent = t(state.lang, response.status === 409 ? "full" : "onlineNeedWorker");
    return;
  }
  const data = await response.json();
  state.me = data.playerId;
  state.room = data.room;
  const wsUrl = `${base.replace(/^http/, "ws").replace(/\/$/, "")}${data.wsPath}`;
  const socket = new WebSocket(wsUrl);
  state.socket = socket;
  socket.onerror = () => {
    els.homeNote.textContent = t(state.lang, "onlineNeedWorker");
  };
  socket.onmessage = (event) => {
    handleSocketPayload(JSON.parse(event.data));
  };
  startWaitingRoom(rosterFromRoom(data.room, COLORS));
}

async function showNearby() {
  if (!requireName()) return;
  show("nearby");
  els.nearbyWork.classList.add("hidden");
}

function nearbyRoster() {
  if (state.nearby?.session) return colorizeRoster(sessionRoster(state.nearby.session));
  return localPlayers();
}

function syncNearbyRoster() {
  state.players = nearbyRoster();
  if (state.mode === "wait" || state.mode === "nearby") startWaitingRoom(state.players);
  if (state.mode === "score") renderScores();
}

async function makeHostOffer() {
  if (!canAcceptNearbyGuest(state.nearby?.guests.length || 0)) {
    els.waitHint.textContent = t(state.lang, "full");
    return;
  }
  const pc = await createPeer((message) => handleNearbyMessage(message), () => {});
  const channel = pc.createDataChannel("carnival");
  const pending = { pc, channel, id: `guest-${(state.nearby?.session?.guests.length || 0) + 1}` };
  channel.onopen = () => {
    sendJson(channel, { type: "hello-host", username: state.username });
  };
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitIce(pc);
  const code = await packSignal({
    kind: "offer",
    sdp: pc.localDescription,
    username: state.username,
    seat: nearbySeatCount(state.nearby?.guests.length || 0),
  });
  state.nearby = state.nearby || { role: "host", guests: [], ready: [], session: createHostSession(state.username) };
  state.nearby.role = "host";
  state.nearby.session = state.nearby.session || createHostSession(state.username);
  state.nearby.pending = pending;
  els.nearbyWork.classList.remove("hidden");
  els.signalBox.value = code;
  drawQr(els.qrCanvas, code);
  show("nearby");
}

async function hostNearby() {
  if (!canUseNearbyWebrtc()) {
    els.homeNote.textContent = t(state.lang, "flight");
    return;
  }
  state.me = HOST_ID;
  state.nearby = { role: "host", guests: [], ready: [], pending: null, session: createHostSession(state.username) };
  await makeHostOffer();
}

async function joinNearby() {
  els.nearbyWork.classList.remove("hidden");
  els.signalBox.value = "";
  await startScanner();
}

async function applyNearbyCode() {
  const payload = await unpackSignal(els.signalBox.value);
  if (payload.kind === "offer") {
    const pc = await createPeer((message) => handleNearbyMessage(message), (status) => {
      if (status === "connected") startWaitingRoom(nearbyRoster());
    });
    await pc.setRemoteDescription(payload.sdp);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitIce(pc);
    const code = await packSignal({ kind: "answer", sdp: pc.localDescription, username: state.username });
    els.signalBox.value = code;
    drawQr(els.qrCanvas, code);
    pc.ondatachannel = (event) => {
      state.nearby = {
        role: "guest",
        pc,
        channel: event.channel,
        guests: [],
        ready: [],
        session: createGuestSession(state.username),
      };
      event.channel.onopen = () => sendJson(event.channel, { type: "hello", username: state.username });
    };
    return;
  }
  if (payload.kind === "answer" && state.nearby?.pending?.pc) {
    await state.nearby.pending.pc.setRemoteDescription(payload.sdp);
  }
}

function handleNearbyReady(playerId) {
  if (state.nearby?.role === "guest") {
    sendJson(state.nearby.channel, readyMessage(state.nearby.session));
    return;
  }
  if (state.nearby?.role !== "host" || !state.nearby.session) return;
  const result = markNearbyReady(state.nearby.session, playerId);
  if (!result.ok) return;
  if (!result.advanced) {
    els.scoreHint.textContent = t(state.lang, "waitOthers");
    broadcastNearby({ type: "ready-wait", readyCount: result.ready.length });
    return;
  }
  if (state.gameIndex < MINI_GAMES.length - 1) {
    state.gameIndex += 1;
    broadcastNearby({ type: "advance", gameIndex: state.gameIndex, phase: "playing" });
    playCurrentGame();
    return;
  }
  broadcastNearby({ type: "advance", gameIndex: state.gameIndex, phase: "results" });
  saveLocalScore(matchTotal(state.scores[state.me] || {}));
  audio.win();
  openBoard();
}

function handleNearbyMessage(message) {
  if (message.type === "hello" && state.nearby?.role === "host") {
    if (!canAcceptNearbyGuest(state.nearby.session.guests.length)) return;
    const pending = state.nearby.pending;
    if (!pending) return;
    const accepted = hostAcceptHello(state.nearby.session, message.username, pending.id);
    if (!accepted.ok) return;
    state.nearby.guests.push({
      id: accepted.guest.id,
      username: accepted.guest.username,
      pc: pending.pc,
      channel: pending.channel,
      score: 0,
    });
    state.nearby.pending = null;
    sendJson(pending.channel, accepted.welcome);
    state.nearby.guests.forEach((guest) => sendJson(guest.channel, accepted.roster));
    syncNearbyRoster();
    return;
  }
  if (message.type === "welcome" && state.nearby?.role === "guest") {
    guestApplyWelcome(state.nearby.session, message);
    state.me = state.nearby.session.me;
    return;
  }
  if (message.type === "roster" && state.nearby?.role === "guest") {
    guestApplyRoster(state.nearby.session, message);
    syncNearbyRoster();
    return;
  }
  if (message.type === "hello-host" && state.nearby?.role === "guest") {
    return;
  }
  if (message.type === "start") startMatch();
  if (message.type === "score" && state.nearby?.session) {
    const applied = applyNearbyScore(state.nearby.session, message);
    if (!applied.ok) return;
    if (state.nearby.role === "host") {
      state.players = colorizeRoster(sessionRoster(state.nearby.session));
      const roster = rosterMessage(state.nearby.session);
      relayGuestIds(state.nearby.session, message.id).forEach((guestId) => {
        const guest = state.nearby.guests.find((item) => item.id === guestId);
        sendJson(guest?.channel, roster);
      });
      const sender = state.nearby.guests.find((item) => item.id === message.id);
      sendJson(sender?.channel, roster);
    }
    if (state.mode === "score") renderScores();
  }
  if (message.type === "ready" && state.nearby?.role === "host") {
    handleNearbyReady(message.id);
  }
  if (message.type === "ready-wait") {
    els.scoreHint.textContent = t(state.lang, "waitOthers");
  }
  if (message.type === "advance") {
    state.gameIndex = message.gameIndex;
    if (message.phase === "results") {
      saveLocalScore(matchTotal(state.scores[state.me] || {}));
      audio.win();
      openBoard();
    } else {
      playCurrentGame();
    }
  }
}

async function startScanner() {
  if (!navigator.mediaDevices?.getUserMedia) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    els.scanVideo.srcObject = stream;
    els.scanVideo.classList.remove("hidden");
    await els.scanVideo.play();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const tick = async () => {
      if (els.scanVideo.readyState >= 2) {
        canvas.width = els.scanVideo.videoWidth;
        canvas.height = els.scanVideo.videoHeight;
        ctx.drawImage(els.scanVideo, 0, 0);
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const value = await decodeQrFromImageData(image);
        if (value) {
          els.signalBox.value = value;
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  } catch {
    // Camera permission is optional; paste still works.
  }
}

async function registerWorker() {
  if (!navigator.serviceWorker) return;
  try {
    await navigator.serviceWorker.register("./pvp-sw.js");
    els.homeNote.textContent = t(state.lang, "cacheReady");
  } catch {
    els.homeNote.textContent = t(state.lang, "cacheNeed");
  }
}

function bind() {
  document.getElementById("practiceBtn").onclick = startPractice;
  document.getElementById("learnCountBtn").onclick = () => startCountLesson(1);
  document.getElementById("countBackBtn").onclick = () => show("home");
  document.getElementById("hitBtn").onclick = () => {
    hitHand(state.lesson);
    if (handTotal(state.lesson.player) > 21) standHand(state.lesson);
    renderCountLesson();
  };
  document.getElementById("standBtn").onclick = () => {
    standHand(state.lesson);
    renderCountLesson();
  };
  document.getElementById("countNextBtn").onclick = () => {
    const next = nextLevelId(state.lesson.levelId);
    if (!next) {
      show("home");
      return;
    }
    startCountLesson(next);
  };
  document.getElementById("onlineBtn").onclick = () => startOnline().catch(() => {
    els.homeNote.textContent = t(state.lang, "onlineNeedWorker");
  });
  document.getElementById("nearbyBtn").onclick = showNearby;
  document.getElementById("boardBtn").onclick = openBoard;
  document.getElementById("startBtn").onclick = () => {
    if (state.socket) state.socket.send(JSON.stringify({ type: "start" }));
    else if (state.nearby?.role === "host") {
      broadcastNearby({ type: "start" });
      startMatch();
    } else if (state.nearby?.role === "guest") {
      els.waitHint.textContent = t(state.lang, "waitHost");
    } else startMatch();
  };
  els.addGuestBtn.onclick = () => makeHostOffer().catch(() => {});
  document.getElementById("waitBackBtn").onclick = () => {
    stopWaitingRoom();
    show("home");
  };
  document.getElementById("nextBtn").onclick = nextAfterScore;
  document.getElementById("boardBackBtn").onclick = () => show("home");
  document.getElementById("nearbyBackBtn").onclick = () => show("home");
  document.getElementById("hostNearbyBtn").onclick = () => hostNearby().catch(() => {});
  document.getElementById("joinNearbyBtn").onclick = () => joinNearby().catch(() => {});
  document.getElementById("applyCodeBtn").onclick = () => applyNearbyCode().catch(() => {});
  document.getElementById("copyCodeBtn").onclick = async () => {
    try {
      await navigator.clipboard.writeText(els.signalBox.value);
    } catch {
      els.signalBox.select();
    }
  };
  els.langBtn.onclick = () => {
    state.lang = otherLang(state.lang);
    localStorage.setItem(STORE_LANG, state.lang);
    applyLang();
    audio.tap();
  };
  els.muteBtn.onclick = () => {
    audio.setMuted(!audio.isMuted());
    localStorage.setItem(STORE_MUTE, audio.isMuted() ? "1" : "0");
    applyLang();
  };
}

window.__pvpTest = {
  state,
  languagePackComplete,
  startPractice,
  startMatch,
  handleSocketPayload,
  handleNearbyMessage,
  nearbySeatCount,
  canAcceptNearbyGuest,
  tapStar() {},
  tapDrum() {},
  startCountLesson,
  countState() {
    return state.lesson;
  },
  answerCount(value) {
    if (!state.lesson) return;
    if (state.lesson.kind === "teach") answerTeach(state.lesson, value);
    else if (state.lesson.kind === "count") {
      const card = currentCard(state.lesson);
      const expected = state.lesson.count + (card ? hiLoValue(card.rank) : 0);
      if (Number(value) === expected && card) {
        state.lesson.seen.push(card);
        state.lesson.count = expected;
        state.lesson.index += 1;
        state.lesson.feedback = "good";
      }
    } else {
      checkRunningCount(state.lesson, value);
    }
    renderCountLesson();
  },
  hitCount: () => {
    hitHand(state.lesson);
    renderCountLesson();
  },
  standCount: () => {
    standHand(state.lesson);
    renderCountLesson();
  },
  nextCountLevel: () => {
    const next = nextLevelId(state.lesson.levelId);
    if (next) startCountLesson(next);
  },
};

audio.setMuted(localStorage.getItem(STORE_MUTE) === "1");
if (sessionStorage.getItem("pvp-name")) els.username.value = sessionStorage.getItem("pvp-name");
bind();
applyLang();
registerWorker();
show("home");
