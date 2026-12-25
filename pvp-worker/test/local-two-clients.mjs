import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const port = 8792;
const base = `http://127.0.0.1:${port}`;

function waitForHealth(timeoutMs = 25000) {
  const started = Date.now();
  return (async () => {
    while (Date.now() - started < timeoutMs) {
      try {
        const response = await fetch(`${base}/health`);
        if (response.ok) return;
      } catch {
        // Worker is still starting.
      }
      await delay(250);
    }
    throw new Error("wrangler dev did not become healthy");
  })();
}

async function match(username) {
  const response = await fetch(`${base}/match`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost:4173" },
    body: JSON.stringify({ username }),
  });
  assert.equal(response.status, 200);
  return response.json();
}

function openSocket(path) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    const messages = [];
    socket.addEventListener("message", (event) => messages.push(JSON.parse(event.data)));
    socket.addEventListener("open", () => resolve({ socket, messages }));
    socket.addEventListener("error", reject);
  });
}

async function waitFor(messages, predicate, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = [...messages].reverse().find(predicate);
    if (found) return found;
    await delay(50);
  }
  throw new Error(`timed out waiting for worker message: ${JSON.stringify(messages)}`);
}

const child = spawn("npx", ["wrangler", "dev", "--ip", "127.0.0.1", "--port", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});

let failed = false;
try {
  await waitForHealth();
  const first = await match("Mei");
  const second = await match("Bo");
  assert.equal(first.roomId, second.roomId);
  assert.equal(second.room.playerCount, 2);

  const a = await openSocket(first.wsPath);
  const b = await openSocket(second.wsPath);
  await waitFor(a.messages, (message) => message.type === "room");
  await waitFor(b.messages, (message) => message.type === "room");
  a.socket.send(JSON.stringify({ type: "start" }));
  await waitFor(a.messages, (message) => message.type === "start");
  await waitFor(b.messages, (message) => message.type === "start");

  a.socket.send(JSON.stringify({ type: "score", gameId: "star-pop", score: 40 }));
  await delay(300);
  b.socket.send(JSON.stringify({ type: "score", gameId: "star-pop", score: 70 }));
  const scored = await waitFor(a.messages, (message) => message.room?.players?.some((player) => player.score === 70));
  assert.equal(scored.room.players.find((player) => player.username === "Bo").score, 70);

  a.socket.send(JSON.stringify({ type: "ready" }));
  const waiting = await waitFor(b.messages, (message) => message.type === "ready");
  assert.equal(waiting.room.gameIndex, 0);
  b.socket.send(JSON.stringify({ type: "ready" }));
  const advanced = await waitFor(a.messages, (message) => message.type === "advance");
  assert.equal(advanced.room.gameIndex, 1);

  a.socket.close();
  b.socket.close();
  console.log("local two-client worker ok", { roomId: first.roomId });
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
  if (failed) process.exit(1);
}
