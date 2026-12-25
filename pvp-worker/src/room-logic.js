import {
  MAX_PLAYERS,
  MINI_GAMES,
  canJoinRoom,
  capScore,
  matchTotal,
  rollingLeaderboard,
  sanitizeUsername,
} from "../../pvp/rules.js";

export const MATCH_LOBBY = "open";

export function matchLobbyName() {
  return MATCH_LOBBY;
}

export function createRoom(id) {
  return {
    id,
    locked: false,
    phase: "waiting",
    gameIndex: 0,
    players: [],
    scores: {},
    ready: [],
  };
}

export function publicRoom(room) {
  return {
    id: room.id,
    locked: room.locked,
    phase: room.phase,
    gameIndex: room.gameIndex,
    gameId: MINI_GAMES[room.gameIndex]?.id || null,
    playerCount: room.players.length,
    maxPlayers: MAX_PLAYERS,
    readyCount: (room.ready || []).length,
    players: room.players.map((player) => ({
      id: player.id,
      username: player.username,
      score: matchTotal(room.scores[player.id] || {}),
    })),
  };
}

export function joinRoom(room, player) {
  const username = sanitizeUsername(player.username);
  if (!username) return { ok: false, reason: "username" };
  const gate = canJoinRoom(room.players.length, room.locked);
  if (!gate.ok) return gate;
  if (room.players.some((item) => item.id === player.id)) return { ok: true, room };
  room.players.push({ id: player.id, username });
  room.scores[player.id] = room.scores[player.id] || {};
  return { ok: true, room };
}

export function leaveRoom(room, playerId) {
  room.players = room.players.filter((player) => player.id !== playerId);
  delete room.scores[playerId];
  room.ready = (room.ready || []).filter((id) => id !== playerId);
  if (room.players.length === 0) {
    room.locked = false;
    room.phase = "waiting";
    room.gameIndex = 0;
    room.ready = [];
  }
  return room;
}

export function startRoom(room) {
  if (room.players.length < 1) return { ok: false, reason: "empty" };
  room.locked = true;
  room.phase = "playing";
  room.gameIndex = 0;
  room.ready = [];
  return { ok: true, room };
}

export function submitScore(room, playerId, gameId, score) {
  if (!room.players.some((player) => player.id === playerId)) {
    return { ok: false, reason: "missing" };
  }
  if (!MINI_GAMES.some((game) => game.id === gameId)) {
    return { ok: false, reason: "game" };
  }
  room.scores[playerId] = room.scores[playerId] || {};
  room.scores[playerId][gameId] = capScore(gameId, score);
  return { ok: true, score: room.scores[playerId][gameId], total: matchTotal(room.scores[playerId]) };
}

export function advanceRoom(room) {
  room.ready = [];
  if (room.gameIndex < MINI_GAMES.length - 1) {
    room.gameIndex += 1;
    room.phase = "playing";
    return room;
  }
  room.phase = "results";
  return room;
}

export function markReady(room, playerId) {
  if (!room.players.some((player) => player.id === playerId)) {
    return { ok: false, reason: "missing", advanced: false, room };
  }
  room.ready = room.ready || [];
  if (!room.ready.includes(playerId)) room.ready.push(playerId);
  const waiting = room.players.filter((player) => !room.ready.includes(player.id)).map((player) => player.id);
  if (waiting.length > 0) {
    return { ok: true, advanced: false, waiting, room };
  }
  advanceRoom(room);
  return { ok: true, advanced: true, waiting: [], room };
}

export function assignToSharedRooms(rooms, player) {
  let room = findOpenRoom(rooms);
  if (!room) {
    room = createRoom(`room-${rooms.length + 1}`);
    rooms.push(room);
  }
  const joined = joinRoom(room, player);
  return { ...joined, room };
}

export function addLeaderboardEntry(entries, entry, now = Date.now()) {
  const next = Array.isArray(entries) ? entries.slice() : [];
  next.push({
    username: sanitizeUsername(entry.username) || "Player",
    score: Math.max(0, Math.floor(Number(entry.score) || 0)),
    gameId: String(entry.gameId || "match"),
    at: Number(entry.at) || now,
  });
  return rollingLeaderboard(next, now, undefined, 200);
}

export function findOpenRoom(rooms) {
  return (rooms || []).find((room) => !room.locked && room.players.length < MAX_PLAYERS) || null;
}
