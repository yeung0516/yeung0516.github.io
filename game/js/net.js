/**
 * Sparse-event multiplayer client. Reconstructs other runners locally.
 * Solo mode is explicit and never labels bots as real players.
 */
import { HEARTBEAT_MS, serverBase, wsUrl } from "./config.js";

export function createNet(search) {
  const base = serverBase(search);
  let socket = null;
  let roomId = null;
  let playerId = null;
  let closed = false;
  let backoff = 600;
  let heartbeat = 0;
  const listeners = new Set();

  function emit(msg) {
    for (const fn of listeners) fn(msg);
  }

  async function match(profile) {
    const res = await fetch(`${base}/match`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    });
    if (!res.ok) throw new Error("配對失敗");
    return res.json();
  }

  function connect(id, hello) {
    roomId = id;
    closed = false;
    const ws = new WebSocket(wsUrl(base, id));
    socket = ws;
    ws.addEventListener("open", () => {
      backoff = 600;
      ws.send(JSON.stringify({ t: "join", ...hello }));
      heartbeat = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "hb", at: Date.now() }));
      }, HEARTBEAT_MS);
    });
    ws.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.t === "welcome") playerId = msg.id;
        emit(msg);
      } catch {
        /* ignore malformed frames */
      }
    });
    ws.addEventListener("close", () => {
      clearInterval(heartbeat);
      if (closed) return;
      emit({ t: "offline" });
      setTimeout(() => {
        if (!closed && roomId) connect(roomId, hello);
      }, backoff);
      backoff = Math.min(8000, backoff * 2);
    });
  }

  return {
    base,
    get playerId() { return playerId; },
    get roomId() { return roomId; },
    on(fn) { listeners.add(fn); },
    async enter(profile) {
      const assigned = await match(profile);
      connect(assigned.roomId, profile);
      return assigned;
    },
    send(msg) {
      if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
    },
    close() {
      closed = true;
      clearInterval(heartbeat);
      if (socket) socket.close();
    },
  };
}
