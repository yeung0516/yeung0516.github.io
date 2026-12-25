import { DurableObject } from "cloudflare:workers";
import { LOBBY_SHARDS, SCORE_BROADCAST_MS, lobbyShardFor, rollingLeaderboard, sanitizeUsername } from "../../pvp/rules.js";
import {
  addLeaderboardEntry,
  createRoom,
  findOpenRoom,
  joinRoom,
  leaveRoom,
  markReady,
  publicRoom,
  startRoom,
  submitScore,
} from "./room-logic.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export class LobbyShard extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS rooms (
          id TEXT PRIMARY KEY,
          locked INTEGER NOT NULL,
          player_count INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);
    });
  }

  listRooms() {
    return this.ctx.storage.sql.exec("SELECT id, locked, player_count, updated_at FROM rooms").toArray();
  }

  remember(room) {
    if (!room?.id) return;
    this.ctx.storage.sql.exec(
      `INSERT INTO rooms (id, locked, player_count, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET locked = excluded.locked, player_count = excluded.player_count, updated_at = excluded.updated_at`,
      room.id,
      room.locked ? 1 : 0,
      room.playerCount,
      Date.now(),
    );
  }

  async assign(username) {
    const openRooms = findOpenRoom(
      this.listRooms().map((row) => ({
        id: row.id,
        locked: Boolean(row.locked),
        players: Array.from({ length: row.player_count }),
      })),
    );
    const candidates = [];
    if (openRooms) candidates.push(openRooms.id);
    for (const row of this.listRooms()) {
      if (!row.locked && !candidates.includes(row.id)) candidates.push(row.id);
    }
    for (const roomId of candidates) {
      const assigned = await this.env.GAME_ROOM.getByName(roomId).assignPlayer(username);
      if (assigned?.ok && assigned.room) {
        this.remember(assigned.room);
        return assigned;
      }
      this.remember({
        id: roomId,
        locked: true,
        playerCount: assigned?.room?.playerCount || 5,
      });
    }
    const roomId = crypto.randomUUID();
    const assigned = await this.env.GAME_ROOM.getByName(roomId).assignPlayer(username);
    if (!assigned?.ok || !assigned.room) return assigned || { ok: false, reason: "assign" };
    this.remember(assigned.room);
    return assigned;
  }
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = createRoom("pending");
    this.lastBroadcast = 0;
    this.ctx.blockConcurrencyWhile(async () => {
      const stored = await this.ctx.storage.get("room");
      if (stored) this.room = stored;
    });
  }

  async persist() {
    await this.ctx.storage.put("room", this.room);
  }

  sockets() {
    return this.ctx.getWebSockets();
  }

  broadcast(payload, throttle = false) {
    const now = Date.now();
    if (throttle && now - this.lastBroadcast < SCORE_BROADCAST_MS) return;
    if (throttle) this.lastBroadcast = now;
    const message = JSON.stringify(payload);
    for (const socket of this.sockets()) {
      try {
        socket.send(message);
      } catch {
        // Drop a dead socket; close handler will clean the roster.
      }
    }
  }

  async assignPlayer(username) {
    if (this.room.id === "pending") this.room.id = this.ctx.id.name || this.room.id;
    const player = { id: crypto.randomUUID(), username: sanitizeUsername(username), token: crypto.randomUUID() };
    const result = joinRoom(this.room, player);
    if (!result.ok) return result;
    this.room.players[this.room.players.length - 1].token = player.token;
    await this.persist();
    this.broadcast({ type: "room", room: publicRoom(this.room) });
    return { ok: true, playerId: player.id, token: player.token, room: publicRoom(this.room) };
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get("Upgrade") !== "websocket") {
      return json({ room: publicRoom(this.room) });
    }
    const playerId = url.searchParams.get("player") || "";
    const token = url.searchParams.get("token") || "";
    const player = this.room.players.find((item) => item.id === playerId && item.token === token);
    if (!player) return new Response("Unknown player", { status: 403 });

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId });
    server.send(JSON.stringify({ type: "room", room: publicRoom(this.room) }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    const attachment = ws.deserializeAttachment() || {};
    let payload;
    try {
      payload = JSON.parse(typeof message === "string" ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }
    if (payload.type === "start" && !this.room.locked) {
      startRoom(this.room);
      await this.persist();
      this.broadcast({ type: "start", room: publicRoom(this.room) });
      return;
    }
    if (payload.type === "score") {
      const result = submitScore(this.room, attachment.playerId, payload.gameId, payload.score);
      if (!result.ok) return;
      await this.persist();
      this.broadcast({ type: "room", room: publicRoom(this.room) }, true);
      return;
    }
    if (payload.type === "advance" || payload.type === "ready") {
      const result = markReady(this.room, attachment.playerId);
      if (!result.ok) return;
      await this.persist();
      if (!result.advanced) {
        this.broadcast({ type: "ready", room: publicRoom(this.room) });
        return;
      }
      this.broadcast({ type: "advance", room: publicRoom(this.room) });
      if (this.room.phase === "results") {
        await this.publishScores();
      }
    }
  }

  async webSocketClose(ws, code, reason) {
    const attachment = ws.deserializeAttachment() || {};
    if (attachment.playerId) {
      leaveRoom(this.room, attachment.playerId);
      await this.persist();
      this.broadcast({ type: "room", room: publicRoom(this.room) });
    }
    if (code === 1006) ws.close();
    else {
      try {
        ws.close(code, reason);
      } catch {
        ws.close();
      }
    }
  }

  async publishScores() {
    const board = this.env.LEADERBOARD.getByName("global");
    for (const player of this.room.players) {
      const total = publicRoom(this.room).players.find((item) => item.id === player.id)?.score || 0;
      await board.addScore({ username: player.username, score: total, gameId: "match", at: Date.now() });
    }
  }
}

export class Leaderboard extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS scores (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL,
          score INTEGER NOT NULL,
          game_id TEXT NOT NULL,
          at INTEGER NOT NULL
        )
      `);
      this.ctx.storage.sql.exec("CREATE INDEX IF NOT EXISTS scores_at ON scores(at)");
    });
  }

  prune(now = Date.now()) {
    this.ctx.storage.sql.exec("DELETE FROM scores WHERE at < ?", now - 7 * 24 * 60 * 60 * 1000);
  }

  async addScore(entry) {
    this.prune();
    this.ctx.storage.sql.exec(
      "INSERT INTO scores (username, score, game_id, at) VALUES (?, ?, ?, ?)",
      sanitizeUsername(entry.username) || "Player",
      Math.max(0, Math.floor(Number(entry.score) || 0)),
      String(entry.gameId || "match"),
      Number(entry.at) || Date.now(),
    );
    return this.top();
  }

  top(now = Date.now()) {
    this.prune(now);
    const rows = this.ctx.storage.sql
      .exec("SELECT username, score, game_id AS gameId, at FROM scores")
      .toArray();
    return rollingLeaderboard(rows, now);
  }
}

export function shardName(key) {
  return `lobby-${lobbyShardFor(key, LOBBY_SHARDS)}`;
}
