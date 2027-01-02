/**
 * hk-block-run Worker: matchmaking, room relay, daily leaderboard.
 * Sparse events only. WebSocket Hibernation API. SQLite Durable Objects.
 */
import { DurableObject } from "cloudflare:workers";

const MAX_ROOM = 100;
const AVATARS = new Set(["office", "student", "chef", "driver", "artist", "lion", "grandma", "hiker", "tea", "tramfan", "fisher", "builder"]);
const ACTIONS = new Set(["left", "right", "straight", "jump", "slide"]);
const ALLOWED_ORIGINS = new Set([
  "https://yeung0516.github.io",
  "http://127.0.0.1:4173",
  "http://localhost:4173",
  "http://127.0.0.1:8787",
]);

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const allow = ALLOWED_ORIGINS.has(origin) || origin.startsWith("http://127.0.0.1") || origin.startsWith("http://localhost");
  return {
    "Access-Control-Allow-Origin": allow ? origin : "https://yeung0516.github.io",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Vary": "Origin",
  };
}

function json(request, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...corsHeaders(request) },
  });
}

function sanitizeName(value) {
  const text = String(value || "").replace(/[^\u4e00-\u9fffA-Za-z0-9 _-]/g, "").trim();
  return text.slice(0, 12);
}

function dayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export class Matchmaker extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY,
        count INTEGER NOT NULL,
        seed INTEGER NOT NULL,
        updated INTEGER NOT NULL
      )`);
    });
  }

  async fetch() {
    return Response.json(this.assign());
  }

  note(roomId, count) {
    this.ctx.storage.sql.exec("UPDATE rooms SET count = ?, updated = ? WHERE id = ?", count, Date.now(), roomId);
  }

  assign() {
    const open = this.ctx.storage.sql.exec("SELECT id, count, seed FROM rooms WHERE count < ? ORDER BY updated DESC LIMIT 1", MAX_ROOM).toArray();
    let room = open[0];
    if (!room) {
      const id = `r${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
      const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
      this.ctx.storage.sql.exec("INSERT INTO rooms (id, count, seed, updated) VALUES (?, ?, ?, ?)", id, 1, seed, Date.now());
      return { roomId: id, seed, count: 1 };
    }
    const count = room.count + 1;
    this.ctx.storage.sql.exec("UPDATE rooms SET count = ?, updated = ? WHERE id = ?", count, Date.now(), room.id);
    return { roomId: room.id, seed: room.seed, count };
  }
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS meta (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL
      )`);
    });
  }

  seed() {
    const row = this.ctx.storage.sql.exec("SELECT v FROM meta WHERE k = 'seed'").toArray()[0];
    if (row) return Number(row.v);
    const seed = (Date.now() ^ 0x9e3779b9) >>> 0;
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO meta (k, v) VALUES ('seed', ?)", String(seed));
    return seed;
  }

  peers() {
    return this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment()).filter(Boolean);
  }

  broadcast(payload, except) {
    const text = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== except && ws.readyState === WebSocket.OPEN) ws.send(text);
    }
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }
    const sockets = this.ctx.getWebSockets();
    if (sockets.length >= MAX_ROOM) return new Response("room full", { status: 503 });
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: null, joined: false, windowStart: Date.now(), windowCount: 0 });
    return new Response(null, { status: 101, webSocket: client });
  }

  rateOk(ws, state) {
    const now = Date.now();
    if (now - state.windowStart > 1000) {
      state.windowStart = now;
      state.windowCount = 0;
    }
    state.windowCount += 1;
    ws.serializeAttachment(state);
    return state.windowCount <= 8;
  }

  async webSocketMessage(ws, message) {
    let data;
    try {
      data = JSON.parse(typeof message === "string" ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }
    const state = ws.deserializeAttachment() || { windowStart: Date.now(), windowCount: 0 };
    if (!this.rateOk(ws, state)) return;

    if (data.t === "join") {
      const id = crypto.randomUUID();
      const avatar = AVATARS.has(data.avatar) ? data.avatar : "office";
      const name = sanitizeName(data.name) || "跑手";
      const startNode = Math.abs(hash(id)) % 256;
      const next = { id, avatar, name, startNode, joined: true, windowStart: state.windowStart, windowCount: state.windowCount, score: 0 };
      ws.serializeAttachment(next);
      const seed = this.seed();
      ws.send(JSON.stringify({
        t: "welcome",
        id,
        roomId: this.ctx.id.name || "room",
        seed,
        startNode,
        count: this.peers().filter((p) => p.joined).length,
      }));
      for (const peer of this.peers()) {
        if (peer.joined && peer.id !== id) ws.send(JSON.stringify({ t: "peer", ...peer, bot: false }));
      }
      this.broadcast({ t: "peer", id, avatar, name, startNode, bot: false }, ws);
      return;
    }

    if (!state.joined) return;
    if (data.t === "hb") {
      ws.send(JSON.stringify({ t: "hb", at: Date.now() }));
      return;
    }
    if (data.t === "event" && ACTIONS.has(data.action)) {
      this.broadcast({ t: "event", id: state.id, action: data.action, at: Number(data.at) || 0 }, ws);
      return;
    }
    if (data.t === "finish") {
      const distance = Math.max(0, Math.min(4000, Number(data.distance) || 0));
      const score = Math.max(0, Math.min(Math.floor(distance * 1.4) + 50, Number(data.score) || 0));
      const board = this.env.LEADERBOARD.get(this.env.LEADERBOARD.idFromName(dayKey()));
      await board.fetch("https://leaderboard/submit", {
        method: "POST",
        body: JSON.stringify({ name: state.name, score, distance }),
      });
    }
  }

  async webSocketClose(ws, code, reason) {
    const state = ws.deserializeAttachment();
    if (state && state.id) this.broadcast({ t: "leave", id: state.id }, ws);
    try { ws.close(code, reason); } catch { /* already closed */ }
  }
}

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export class Leaderboard extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS scores (
        name TEXT NOT NULL,
        score INTEGER NOT NULL,
        distance INTEGER NOT NULL,
        at INTEGER NOT NULL
      )`);
    });
  }

  async fetch(request) {
    if (request.method === "POST") {
      const body = await request.json();
      const score = Math.max(0, Math.min(20000, Number(body.score) || 0));
      const distance = Math.max(0, Math.min(4000, Number(body.distance) || 0));
      const name = sanitizeName(body.name) || "跑手";
      this.ctx.storage.sql.exec("INSERT INTO scores (name, score, distance, at) VALUES (?, ?, ?, ?)", name, score, distance, Date.now());
      return Response.json({ ok: true });
    }
    const rows = this.ctx.storage.sql.exec("SELECT name, score, distance FROM scores ORDER BY score DESC LIMIT 20").toArray();
    return Response.json({ day: dayKey(), rows });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
    if (url.pathname === "/health") {
      return json(request, { ok: true, service: "hk-block-run", rooms: MAX_ROOM });
    }
    if (url.pathname === "/match" && request.method === "POST") {
      const stub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName("lobby"));
      const assigned = await stub.fetch("https://matchmaker/assign");
      const body = await assigned.json();
      return json(request, body);
    }
    if (url.pathname === "/leaderboard") {
      const stub = env.LEADERBOARD.get(env.LEADERBOARD.idFromName(dayKey()));
      const res = await stub.fetch("https://leaderboard/list");
      return json(request, await res.json());
    }
    const room = url.pathname.match(/^\/room\/([A-Za-z0-9_-]+)$/);
    if (room) {
      const stub = env.ROOMS.get(env.ROOMS.idFromName(room[1]));
      return stub.fetch(request);
    }
    return json(request, { ok: false, error: "not found" }, 404);
  },
};
