import { MAX_PLAYERS, capScore, matchTotal, sanitizeUsername } from "./rules.js";

export const HOST_ID = "host";

export function createHostSession(username) {
  return {
    role: "host",
    me: HOST_ID,
    hostUsername: sanitizeUsername(username) || "Player",
    guests: [],
    pendingId: null,
    ready: [],
    gameScores: { [HOST_ID]: {} },
  };
}

export function createGuestSession(username) {
  return {
    role: "guest",
    me: null,
    username: sanitizeUsername(username) || "Player",
    players: [],
    gameScores: {},
  };
}

export function nextGuestId(session) {
  return `guest-${session.guests.length + 1}`;
}

export function nearbyRoster(session) {
  if (session.role === "guest") return session.players.slice();
  return [
    {
      id: HOST_ID,
      username: session.hostUsername,
      score: matchTotal(session.gameScores[HOST_ID] || {}),
    },
    ...session.guests.map((guest) => ({
      id: guest.id,
      username: guest.username,
      score: matchTotal(session.gameScores[guest.id] || {}),
    })),
  ];
}

export function rosterMessage(session) {
  return { type: "roster", players: nearbyRoster(session) };
}

export function hostAcceptHello(session, username, pendingId) {
  if (session.guests.length >= MAX_PLAYERS - 1) return { ok: false, reason: "full" };
  const id = pendingId || nextGuestId(session);
  if (session.guests.some((guest) => guest.id === id)) return { ok: false, reason: "duplicate" };
  const guest = {
    id,
    username: sanitizeUsername(username) || "Player",
    score: 0,
  };
  session.guests.push(guest);
  session.gameScores[id] = {};
  session.pendingId = null;
  return {
    ok: true,
    guest,
    welcome: { type: "welcome", id, username: guest.username },
    roster: rosterMessage(session),
  };
}

export function guestApplyWelcome(session, message) {
  if (!message?.id) return session;
  session.me = message.id;
  session.gameScores[session.me] = session.gameScores[session.me] || {};
  return session;
}

export function guestApplyRoster(session, message) {
  session.players = Array.isArray(message?.players) ? message.players.map((player) => ({
    id: player.id,
    username: player.username,
    score: Number(player.score) || 0,
  })) : [];
  return session;
}

export function applyNearbyScore(session, message) {
  const id = message?.id;
  if (!id || !message.gameId) return { ok: false, reason: "id" };
  const known = session.role === "host"
    ? id === HOST_ID || session.guests.some((guest) => guest.id === id)
    : session.players.some((player) => player.id === id);
  if (!known) return { ok: false, reason: "unknown" };
  session.gameScores[id] = session.gameScores[id] || {};
  session.gameScores[id][message.gameId] = capScore(message.gameId, message.score);
  const total = matchTotal(session.gameScores[id]);
  if (session.role === "host") {
    const guest = session.guests.find((item) => item.id === id);
    if (guest) guest.score = total;
  } else {
    const player = session.players.find((item) => item.id === id);
    if (player) player.score = total;
  }
  return { ok: true, id, total, roster: session.role === "host" ? rosterMessage(session) : null };
}

export function relayGuestIds(session, senderId) {
  return session.guests.filter((guest) => guest.id !== senderId).map((guest) => guest.id);
}

export function markNearbyReady(session, playerId) {
  if (session.role !== "host") return { ok: false, advanced: false };
  const ids = [HOST_ID, ...session.guests.map((guest) => guest.id)];
  if (!ids.includes(playerId)) return { ok: false, advanced: false, reason: "unknown" };
  if (!session.ready.includes(playerId)) session.ready.push(playerId);
  const advanced = ids.every((id) => session.ready.includes(id));
  if (advanced) session.ready = [];
  return { ok: true, advanced, ready: session.ready.slice(), needed: ids.length };
}

export function scoreMessage(session, gameId, score) {
  return {
    type: "score",
    id: session.me,
    gameId,
    score: capScore(gameId, score),
  };
}

export function readyMessage(session) {
  return { type: "ready", id: session.me };
}
