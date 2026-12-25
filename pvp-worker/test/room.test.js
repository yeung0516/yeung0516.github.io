import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedOrigin } from "../src/cors.js";
import { assignToSharedRooms, createRoom, joinRoom, markReady, matchLobbyName, publicRoom, startRoom } from "../src/room-logic.js";
import { sanitizeUsername } from "../../pvp/rules.js";

test("origin checks allow the GitHub Pages site and localhost", () => {
  const env = { ALLOWED_ORIGIN: "https://yeung0516.github.io" };
  assert.equal(
    allowedOrigin(new Request("https://worker.example/health", { headers: { Origin: "https://yeung0516.github.io" } }), env),
    "https://yeung0516.github.io",
  );
  assert.equal(
    allowedOrigin(new Request("https://worker.example/health", { headers: { Origin: "http://localhost:4173" } }), env),
    "http://localhost:4173",
  );
  assert.equal(
    allowedOrigin(new Request("https://worker.example/health", { headers: { Origin: "https://evil.example" } }), env),
    "",
  );
});

test("match rejects an empty username", () => {
  assert.equal(sanitizeUsername("   "), "");
});

test("public room reports player count and max 5", () => {
  const room = createRoom("demo");
  joinRoom(room, { id: "a", username: "A" });
  joinRoom(room, { id: "b", username: "A" });
  const view = publicRoom(room);
  assert.equal(view.playerCount, 2);
  assert.equal(view.maxPlayers, 5);
});

test("shared match lobby is independent of username", () => {
  assert.equal(matchLobbyName(), "open");
  const rooms = [];
  assignToSharedRooms(rooms, { id: "1", username: "Mei" });
  assignToSharedRooms(rooms, { id: "2", username: "Kai" });
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].players.length, 2);
});

test("one ready signal does not advance a two-player room", () => {
  const room = createRoom("adv");
  joinRoom(room, { id: "a", username: "A" });
  joinRoom(room, { id: "b", username: "B" });
  startRoom(room);
  assert.equal(markReady(room, "a").advanced, false);
  assert.equal(room.gameIndex, 0);
});
