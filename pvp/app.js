import { createAudio } from "./audio.js";
import { languagePackComplete, normalizeLang, otherLang, t } from "./i18n.js";
import {
  bluetoothStatus,
  canUseNearbyWebrtc,
  createPeer,
  decodeQrFromImageData,
  drawQr,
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

const COLORS = ["#ffb703", "#2fbfa8", "#8b74e8", "#ff7a59", "#4ea8de"];
const STORE_LANG = "pvp-lang";
const STORE_MUTE = "pvp-mute";
const STORE_BOARD = "pvp-board";

const params = new URLSearchParams(location.search);
const FAST = params.get("fast") === "1";
const GAME_TIME = FAST ? FAST_GAME_MS : GAME_MS;
const audio = createAudio();

const state = {
  lang: normalizeLang(localStorage.getItem(STORE_LANG) || ((navigator.language || "").startsWith("zh") ? "zh-Hant" : "en")),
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
};

const els = {
  home: document.getElementById("screenHome"),
  wait: document.getElementById("screenWait"),
  game: document.getElementById("screenGame"),
  score: document.getElementById("screenScore"),
  board: document.getElementById("screenBoard"),
  nearby: document.getElementById("screenNearby"),
  username: document.getElementById("username"),
  playerCount: document.getElementById("playerCount"),
  waitCanvas: document.getElementById("waitCanvas"),
  gameCanvas: document.getElementById("gameCanvas"),
  drumPad: document.getElementById("drumPad"),
  starStage: document.getElementById("starStage"),
  gameTitle: document.getElementById("gameTitle"),
  gameHint: document.getElementById("gameHint"),
  timeLeft: document.getElementById("timeLeft"),
  liveScore: document.getElementById("liveScore"),
  scoreList: document.getElementById("scoreList"),
  boardList: document.getElementById("boardList"),
  boardEmpty: document.getElementById("boardEmpty"),
  homeNote: document.getElementById("homeNote"),
  langBtn: document.getElementById("langBtn"),
  muteBtn: document.getElementById("muteBtn"),
  btNote: document.getElementById("btNote"),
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
  for (const key of ["home", "wait", "game", "score", "board", "nearby"]) {
    els[key].classList.toggle("hidden", key !== name);
  }
}

function applyLang() {
  document.documentElement.lang = state.lang === "zh-Hant" ? "zh-Hant" : "en";
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = t(state.lang, node.dataset.i18n);
  });
  els.langBtn.textContent = t(state.lang, "lang");
  els.muteBtn.textContent = t(state.lang, audio.isMuted() ? "muted" : "mute");
  const bt = bluetoothStatus();
  els.btNote.textContent = t(state.lang, bt.supported ? "bluetoothYes" : "bluetoothNo");
}

function requireName() {
  const name = sanitizeUsername(els.username.value);
  if (!isValidUsername(name)) {
    els.username.focus();
    return "";
  }
  state.username = name;
  els.username.value = name;
  return name;
}

function localPlayers() {
  return [{ id: "local", username: state.username, color: COLORS[0] }];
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

let waitAnim = 0;
function startWaitingRoom(players) {
  state.players = players;
  els.playerCount.textContent = String(players.length);
  show("wait");
  cancelAnimationFrame(waitAnim);
  const canvas = els.waitCanvas;
  const ctx = canvas.getContext("2d");
  const walkers = players.map((player, index) => ({
    ...player,
    x: 50 + index * 60,
    y: 250 + (index % 2) * 30,
    vx: index % 2 ? 0.6 : -0.5,
    color: player.color || COLORS[index % COLORS.length],
  }));
  const tick = (now) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#8fd6ff";
    ctx.fillRect(0, 0, canvas.width, 180);
    ctx.fillStyle = "#c8f0a8";
    ctx.fillRect(0, 180, canvas.width, 240);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.ellipse(70, 50, 36, 16, 0, 0, Math.PI * 2);
    ctx.ellipse(250, 70, 42, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    walkers.forEach((walker, index) => {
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
      x: 30 + rng() * (canvas.width - 60),
      y: -20,
      vy: 1.4 + rng() * 1.4,
      storm: rng() < 0.22,
      r: 18,
    });
  }

  function pointer(event) {
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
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
    if (now > spawnAt) {
      spawn();
      spawnAt = now + (FAST ? 180 : 420);
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#9fe0ff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    items.forEach((item) => {
      item.y += item.vy;
      if (item.storm) {
        ctx.fillStyle = "#8aa0b8";
        ctx.beginPath();
        ctx.ellipse(item.x, item.y, 20, 14, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        drawStar(ctx, item.x, item.y, 16);
      }
    });
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i].y > canvas.height + 30) items.splice(i, 1);
    }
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
    setLive(scoreStarPop({ hits, storms, comboBonus }));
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

function currentGame() {
  return MINI_GAMES[state.gameIndex];
}

function startMatch() {
  stopWaitingRoom();
  state.gameIndex = 0;
  state.scores[state.me] = {};
  show("game");
  setLive(0);
  playStarPop();
}

function finishGame(gameId, score) {
  state.scores[state.me] = state.scores[state.me] || {};
  state.scores[state.me][gameId] = score;
  if (state.socket) {
    state.socket.send(JSON.stringify({ type: "score", gameId, score }));
  }
  if (state.nearby?.channel) {
    sendJson(state.nearby.channel, { type: "score", username: state.username, gameId, score });
  }
  renderScores();
  show("score");
}

function renderScores() {
  const rows = state.players.map((player) => {
    const total = player.id === state.me ? matchTotal(state.scores[state.me] || {}) : player.score || 0;
    return { username: player.username, total };
  }).sort((a, b) => b.total - a.total);
  els.scoreList.innerHTML = rows.map((row) => `<li><span>${escapeHtml(row.username)}</span><span>${row.total}</span></li>`).join("");
  const last = state.gameIndex >= MINI_GAMES.length - 1;
  document.getElementById("nextBtn").textContent = t(state.lang, last ? "again" : "next");
}

function nextAfterScore() {
  if (state.gameIndex < MINI_GAMES.length - 1) {
    state.gameIndex += 1;
    show("game");
    setLive(0);
    playDrumDash();
    if (state.socket) state.socket.send(JSON.stringify({ type: "advance" }));
    return;
  }
  const total = matchTotal(state.scores[state.me] || {});
  saveLocalScore(total);
  audio.win();
  if (state.socket) state.socket.send(JSON.stringify({ type: "advance" }));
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

async function openBoard() {
  show("board");
  let entries = rollingLeaderboard(readLocalBoard());
  const base = apiBase();
  if (base) {
    try {
      const response = await fetch(`${base.replace(/\/$/, "")}/leaderboard`);
      if (response.ok) {
        const data = await response.json();
        entries = rollingLeaderboard(data.entries || []);
      }
    } catch {
      // Keep the local rolling board when the Worker is offline.
    }
  }
  els.boardEmpty.classList.toggle("hidden", entries.length > 0);
  els.boardList.innerHTML = entries
    .map((entry, index) => `<li><span>${index + 1}. ${escapeHtml(entry.username)}</span><span>${entry.score}</span></li>`)
    .join("");
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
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
  const response = await fetch(`${base.replace(/\/$/, "")}/match`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: state.username }),
  });
  if (!response.ok) {
    els.homeNote.textContent = t(state.lang, "full");
    return;
  }
  const data = await response.json();
  state.me = data.playerId;
  state.room = data.room;
  const wsUrl = `${base.replace(/^http/, "ws").replace(/\/$/, "")}${data.wsPath}`;
  const socket = new WebSocket(wsUrl);
  state.socket = socket;
  socket.onmessage = (event) => {
    const payload = JSON.parse(event.data);
    if (payload.room) {
      state.room = payload.room;
      const players = payload.room.players.map((player, index) => ({ ...player, color: COLORS[index % COLORS.length] }));
      if (state.mode === "wait" || payload.type === "room") startWaitingRoom(players);
      if (payload.type === "start") startMatch();
    }
  };
  startWaitingRoom((data.room.players || []).map((player, index) => ({ ...player, color: COLORS[index % COLORS.length] })));
}

async function showNearby() {
  if (!requireName()) return;
  show("nearby");
  els.nearbyWork.classList.add("hidden");
}

async function hostNearby() {
  if (!canUseNearbyWebrtc()) {
    els.btNote.textContent = t(state.lang, "flight");
    return;
  }
  els.nearbyWork.classList.remove("hidden");
  const peers = [];
  const pc = await createPeer((message) => handleNearbyMessage(message), () => {});
  const channel = pc.createDataChannel("carnival");
  channel.onopen = () => {
    state.nearby = { role: "host", pc, channel, peers };
    startWaitingRoom(localPlayers().concat(peers));
  };
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitIce(pc);
  const code = await packSignal({ kind: "offer", sdp: pc.localDescription, username: state.username });
  els.signalBox.value = code;
  drawQr(els.qrCanvas, code);
  state.nearby = { role: "host-wait", pc, channel, peers };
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
      if (status === "connected") startWaitingRoom(localPlayers());
    });
    await pc.setRemoteDescription(payload.sdp);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitIce(pc);
    const code = await packSignal({ kind: "answer", sdp: pc.localDescription, username: state.username });
    els.signalBox.value = code;
    drawQr(els.qrCanvas, code);
    pc.ondatachannel = (event) => {
      state.nearby = { role: "guest", pc, channel: event.channel, peers: [] };
      event.channel.onopen = () => sendJson(event.channel, { type: "hello", username: state.username });
    };
    return;
  }
  if (payload.kind === "answer" && state.nearby?.pc) {
    await state.nearby.pc.setRemoteDescription(payload.sdp);
  }
}

function handleNearbyMessage(message) {
  if (message.type === "hello" && state.nearby?.role.startsWith("host")) {
    state.nearby.peers.push({ id: message.username, username: message.username });
    startWaitingRoom(localPlayers().concat(state.nearby.peers));
  }
  if (message.type === "start") startMatch();
  if (message.type === "score") {
    const player = state.players.find((item) => item.username === message.username);
    if (player) player.score = (player.score || 0) + capScore(message.gameId, message.score);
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

async function tryBluetooth() {
  const status = bluetoothStatus();
  els.btNote.textContent = t(state.lang, status.supported ? "bluetoothYes" : "bluetoothNo");
  if (!status.supported) return;
  try {
    await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: ["battery_service"],
    });
  } catch {
    // User cancel or no phone-to-phone GATT server. Nearby QR remains the working path.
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
  document.getElementById("onlineBtn").onclick = () => startOnline().catch(() => {
    els.homeNote.textContent = t(state.lang, "onlineNeedWorker");
  });
  document.getElementById("nearbyBtn").onclick = showNearby;
  document.getElementById("boardBtn").onclick = openBoard;
  document.getElementById("startBtn").onclick = () => {
    if (state.socket) state.socket.send(JSON.stringify({ type: "start" }));
    else if (state.nearby?.channel) {
      sendJson(state.nearby.channel, { type: "start" });
      startMatch();
    } else startMatch();
  };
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
  document.getElementById("btBtn").onclick = tryBluetooth;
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
  tapStar() {},
  tapDrum() {},
};

audio.setMuted(localStorage.getItem(STORE_MUTE) === "1");
bind();
applyLang();
registerWorker();
show("home");
