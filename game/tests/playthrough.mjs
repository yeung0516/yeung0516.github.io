import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "../..");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

function startServer() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const path = url.pathname === "/" ? "/game.html" : url.pathname;
    try {
      const body = await readFile(join(root, path));
      res.writeHead(200, { "Content-Type": mime[extname(path)] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("missing");
    }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const server = await startServer();
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--ignore-gpu-blocklist", "--enable-webgl"],
});
const errors = [];
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("pageerror", (err) => errors.push(String(err)));
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});

await page.goto(`${baseUrl}/game.html?seed=7&quality=high`, { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__RELIC_RUSH__);
await page.click("#playBtn");
await page.waitForFunction(() => window.__RELIC_RUSH__.getState().mode === "playing");

const started = Date.now();
let turns = 0;
let jumps = 0;
let slides = 0;
let lastTurnIndex = -1;

while (Date.now() - started < 22000) {
  const action = await page.evaluate(() => {
    const api = window.__RELIC_RUSH__;
    const st = api.getState();
    if (st.mode !== "playing") return { done: true, st };
    const sim = api.sim;
    const world = api.world;
    const p = sim.player;
    const look = 12.5;
    let wantLane = p.lane;
    let jump = false;
    let slide = false;
    let turn = null;
    for (const seg of world.segments) {
      const len = seg.kind === "straight" ? seg.length : seg.radius * Math.PI * 0.5;
      if (seg.distanceStart + len < p.distance - 1) continue;
      if (seg.distanceStart > p.distance + look) continue;
      if (seg.kind !== "straight") {
        const remain = seg.distanceStart - p.distance;
        if (remain < 10 && remain > -2) turn = seg.kind;
      }
      for (const ob of seg.obstacles) {
        const oz = seg.distanceStart + ob.z;
        const dz = oz - p.distance;
        if (dz < -0.2 || dz > look) continue;
        if (ob.kind === "gap") {
          const start = oz - ob.depth * 0.5;
          if (start - p.distance < 3.4 && start - p.distance > -0.4) jump = true;
        }
        if (ob.kind === "hurdle" && dz < 4.2) jump = true;
        if (ob.kind === "beam" && dz < 5.5) slide = true;
        if (ob.kind === "barrier" || ob.kind === "pillar" || ob.kind === "hurdle") {
          if (!ob.allLanes && ob.lane === wantLane) {
            wantLane = ob.lane === 0 ? 1 : 0;
            if (ob.kind === "hurdle") jump = true;
          }
        }
      }
    }
    if (turn) return { turn, st };
    if (wantLane < p.lane) return { act: "left", st };
    if (wantLane > p.lane) return { act: "right", st };
    if (jump) return { act: "jump", st };
    if (slide) return { act: "slide", st };
    return { st };
  });
  if (action.done) break;
  if (action.turn) {
    await page.evaluate((dir) => window.__RELIC_RUSH__.action(dir), action.turn);
    if (action.st.segIndex !== lastTurnIndex) {
      turns += 1;
      lastTurnIndex = action.st.segIndex;
    }
  } else if (action.act) {
    await page.evaluate((act) => window.__RELIC_RUSH__.action(act), action.act);
    if (action.act === "jump") jumps += 1;
    if (action.act === "slide") slides += 1;
  }
  await page.waitForTimeout(40);
}

const end = await page.evaluate(() => window.__RELIC_RUSH__.getState());
await mkdir("/opt/cursor/artifacts", { recursive: true });
await page.screenshot({ path: "/opt/cursor/artifacts/neon-alley-playthrough.png" });
await browser.close();
server.close();

assert.deepEqual(errors, [], errors.join(" | "));
assert.ok(end.distance > 180, `distance ${end.distance} reason ${end.crashReason}`);
assert.ok(turns >= 1, `turns ${turns}`);
assert.ok(end.coins >= 1, `coins ${end.coins}`);
console.log(JSON.stringify({ end, turns, jumps, slides }, null, 2));
