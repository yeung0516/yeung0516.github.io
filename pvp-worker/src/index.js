import { sanitizeUsername } from "../../pvp/rules.js";
import { allowedOrigin, corsHeaders, json } from "./cors.js";
import { shardName } from "./durable.js";

export { GameRoom, Leaderboard, LobbyShard } from "./durable.js";

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request, env);
    if (request.method === "OPTIONS") {
      return origin
        ? new Response(null, { status: 204, headers: corsHeaders(origin) })
        : json({ message: "Origin not allowed." }, 403, "");
    }
    if (!origin && request.headers.get("Origin")) {
      return json({ message: "Origin not allowed." }, 403, "");
    }

    const url = new URL(request.url);
    try {
      if (url.pathname === "/health") {
        return json({ ok: true, service: "cloud-carnival" }, 200, origin);
      }

      if (url.pathname === "/leaderboard" && request.method === "GET") {
        const board = env.LEADERBOARD.getByName("global");
        const entries = await board.top();
        return json({ entries, windowDays: 7 }, 200, origin);
      }

      if (url.pathname === "/match" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const username = sanitizeUsername(body.username);
        if (!username) return json({ message: "Name required." }, 400, origin);
        const ip = request.headers.get("CF-Connecting-IP") || "local";
        const lobby = env.LOBBY.getByName(shardName(`${username}:${ip}`));
        const assigned = await lobby.assign(username);
        if (!assigned.ok) return json({ message: assigned.reason || "full" }, 409, origin);
        return json(
          {
            roomId: assigned.room.id,
            playerId: assigned.playerId,
            token: assigned.token,
            room: assigned.room,
            wsPath: `/ws?room=${encodeURIComponent(assigned.room.id)}&player=${encodeURIComponent(assigned.playerId)}&token=${encodeURIComponent(assigned.token)}`,
          },
          200,
          origin,
        );
      }

      if (url.pathname === "/ws") {
        if (request.headers.get("Upgrade") !== "websocket") {
          return json({ message: "Expected websocket." }, 426, origin);
        }
        const roomId = url.searchParams.get("room") || "";
        if (!roomId) return json({ message: "Room required." }, 400, origin);
        const stub = env.GAME_ROOM.getByName(roomId);
        return stub.fetch(request);
      }

      return json({ message: "Not found." }, 404, origin);
    } catch (error) {
      return json({ message: "Server error." }, 500, origin);
    }
  },
};
