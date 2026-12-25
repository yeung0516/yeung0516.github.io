import { matchTotal } from "./rules.js";

export function rosterFromRoom(room, colors) {
  return (room?.players || []).map((player, index) => ({
    id: player.id,
    username: player.username,
    score: Number(player.score) || 0,
    color: colors[index % colors.length],
  }));
}

export function shouldShowWaitingRoom(phase, mode) {
  if (phase !== "waiting") return false;
  return mode === "home" || mode === "wait" || mode === "nearby";
}

export function scoreRows(players, me, myScores) {
  return (players || [])
    .map((player) => ({
      username: player.username,
      total: player.id === me ? matchTotal(myScores || {}) : Number(player.score) || 0,
    }))
    .sort((a, b) => b.total - a.total || a.username.localeCompare(b.username));
}

export function nextGameAction(room) {
  if (!room) return "stay";
  if (room.phase === "results") return "results";
  if (room.phase === "playing") return "play";
  return "stay";
}
