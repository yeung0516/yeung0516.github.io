export const MAX_PLAYERS = 5;
export const MIN_USERNAME = 1;
export const MAX_USERNAME = 12;
export const GAME_MS = 20000;
export const FAST_GAME_MS = 2500;
export const LEADERBOARD_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const LEADERBOARD_LIMIT = 10;
export const LOBBY_SHARDS = 8;
export const SCORE_BROADCAST_MS = 250;
export const MAX_NEARBY_PEERS = 4;

export const MINI_GAMES = [
  {
    id: "star-pop",
    kind: "reaction",
    icon: "⭐",
    scoreCap: 1200,
  },
  {
    id: "drum-dash",
    kind: "rhythm-mash",
    icon: "🥁",
    scoreCap: 2500,
  },
];

export const SCORE_CAPS = Object.fromEntries(MINI_GAMES.map((game) => [game.id, game.scoreCap]));

export function miniGameById(id) {
  return MINI_GAMES.find((game) => game.id === id) || null;
}

export function sanitizeUsername(raw) {
  const text = String(raw ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length < MIN_USERNAME) return "";
  return Array.from(text).slice(0, MAX_USERNAME).join("");
}

export function isValidUsername(raw) {
  return sanitizeUsername(raw).length >= MIN_USERNAME;
}

export function canJoinRoom(playerCount, locked) {
  if (locked) return { ok: false, reason: "locked" };
  if (playerCount >= MAX_PLAYERS) return { ok: false, reason: "full" };
  return { ok: true };
}

export function scoreStarPop({ hits = 0, storms = 0, comboBonus = 0 } = {}) {
  const safeHits = Math.max(0, Math.floor(hits));
  const safeStorms = Math.max(0, Math.floor(storms));
  const safeCombo = Math.max(0, Math.floor(comboBonus));
  return Math.max(0, safeHits * 10 - safeStorms * 5 + safeCombo);
}

export function drumHitQuality(deltaMs) {
  const delta = Math.abs(Number(deltaMs) || 0);
  if (delta <= 90) return "perfect";
  if (delta <= 180) return "good";
  return "mash";
}

export function scoreDrumDash({ perfect = 0, good = 0, mash = 0 } = {}) {
  return (
    Math.max(0, Math.floor(perfect)) * 15 +
    Math.max(0, Math.floor(good)) * 8 +
    Math.max(0, Math.floor(mash)) * 3
  );
}

export function capScore(gameId, score) {
  const cap = SCORE_CAPS[gameId];
  const value = Math.max(0, Math.floor(Number(score) || 0));
  if (!cap) return 0;
  return Math.min(cap, value);
}

export function matchTotal(scoresByGame) {
  return MINI_GAMES.reduce((sum, game) => sum + capScore(game.id, scoresByGame?.[game.id] || 0), 0);
}

export function rollingLeaderboard(entries, now = Date.now(), windowMs = LEADERBOARD_WINDOW_MS, limit = LEADERBOARD_LIMIT) {
  const cutoff = now - windowMs;
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => {
      const at = Number(entry?.at);
      const score = Number(entry?.score);
      return Number.isFinite(at) && Number.isFinite(score) && at >= cutoff && at <= now + 60_000;
    })
    .map((entry) => ({
      username: sanitizeUsername(entry.username) || "Player",
      score: Math.max(0, Math.floor(entry.score)),
      gameId: String(entry.gameId || "match"),
      at: Number(entry.at),
    }))
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, limit);
}

export function lobbyShardFor(key, shards = LOBBY_SHARDS) {
  const text = String(key || "lobby");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % shards;
}

export function mulberry32(seed) {
  let t = seed >>> 0;
  return function next() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function bluetoothSupport(nav = globalThis.navigator) {
  return Boolean(nav && nav.bluetooth && typeof nav.bluetooth.requestDevice === "function");
}

export function webrtcSupport(rtc = globalThis.RTCPeerConnection) {
  return typeof rtc === "function";
}

export function nearbyCapabilities(env = globalThis) {
  const nav = env.navigator || {};
  return {
    bluetooth: bluetoothSupport(nav),
    webrtc: webrtcSupport(env.RTCPeerConnection),
    camera: Boolean(nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === "function"),
    barcodeDetector: typeof env.BarcodeDetector === "function",
    serviceWorker: Boolean(nav.serviceWorker),
    iphoneLike: /iPhone|iPad|iPod/i.test(String(nav.userAgent || "")),
  };
}

export function nearbyPlayerLimitOk(count) {
  return count >= 1 && count <= MAX_PLAYERS;
}
