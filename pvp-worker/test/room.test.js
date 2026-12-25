import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedOrigin } from "../src/cors.js";
import { createRoom, joinRoom, publicRoom } from "../src/room-logic.js";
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
