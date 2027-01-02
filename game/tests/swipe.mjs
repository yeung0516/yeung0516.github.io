import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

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

async function swipe(page, dir) {
  await page.evaluate((direction) => {
    const target = document.body;
    const x0 = window.innerWidth * 0.5;
    const y0 = window.innerHeight * 0.55;
    let x1 = x0;
    let y1 = y0;
    if (direction === "left") x1 -= 96;
    if (direction === "right") x1 += 96;
    if (direction === "up") y1 -= 96;
    if (direction === "down") y1 += 96;
    const mk = (x, y) => ({
      identifier: 7,
      target,
      clientX: x,
      clientY: y,
      pageX: x,
      pageY: y,
    });
    const fire = (type, x, y, ended) => {
      const touch = mk(x, y);
      const event = new Event(type, { bubbles: true, cancelable: true });
      event.changedTouches = [touch];
      event.touches = ended ? [] : [touch];
      event.targetTouches = ended ? [] : [touch];
      target.dispatchEvent(event);
    };
    fire("touchstart", x0, y0, false);
    fire("touchend", x1, y1, true);
  }, dir);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const api = window.__RELIC_RUSH__;
    return { state: api.getState(), screen: api.projectRunner() };
  });
}

async function waitLaneSettled(page) {
  await page.waitForTimeout(150);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function assertHorizontal(page, label, dir) {
  const before = await snapshot(page);
  await swipe(page, dir);
  await waitLaneSettled(page);
  const after = await snapshot(page);
  const ctx = await page.evaluate(() => {
    const api = window.__RELIC_RUSH__;
    const p = api.sim.player;
    const here = api.world.segmentByIndex(p.segIndex);
    const next = api.world.segmentByIndex(p.segIndex + 1);
    return {
      mode: api.getState().mode,
      kind: here && here.kind,
      next: next && next.kind,
      remain: next ? next.distanceStart - p.distance : null,
      turnArmed: p.turnArmed,
      z: p.z,
      crashed: api.getState().crashed,
      reason: api.getState().crashReason,
    };
  });
  if (dir === "left") {
    assert.ok(after.state.lane < before.state.lane, `${label} swipe left lane ${before.state.lane} -> ${after.state.lane} ${JSON.stringify(ctx)}`);
    assert.ok(after.screen.screenX < before.screen.screenX - 8, `${label} swipe left screenX ${before.screen.screenX.toFixed(1)} -> ${after.screen.screenX.toFixed(1)} yaw ${after.state.yaw}`);
  } else {
    assert.ok(after.state.lane > before.state.lane, `${label} swipe right lane ${before.state.lane} -> ${after.state.lane} ${JSON.stringify(ctx)}`);
    assert.ok(after.screen.screenX > before.screen.screenX + 8, `${label} swipe right screenX ${before.screen.screenX.toFixed(1)} -> ${after.screen.screenX.toFixed(1)} yaw ${after.state.yaw}`);
  }
}

async function centerLane(page) {
  const lane = await page.evaluate(() => window.__RELIC_RUSH__.getState().lane);
  if (lane < 0) await page.evaluate(() => window.__RELIC_RUSH__.action("right"));
  if (lane > 0) await page.evaluate(() => window.__RELIC_RUSH__.action("left"));
  await waitLaneSettled(page);
}

function headingDelta(after, before) {
  let d = after - before;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

async function safeStretch(page) {
  const started = Date.now();
  while (Date.now() - started < 25000) {
    const safe = await page.evaluate(() => {
      const api = window.__RELIC_RUSH__;
      const st = api.getState();
      if (st.mode !== "playing") return false;
      api.grant("shield");
      const p = api.sim.player;
      const here = api.world.segmentByIndex(p.segIndex);
      if (!here || here.kind !== "straight") return false;
      for (const seg of api.world.segments) {
        if (seg.kind !== "straight" && seg.distanceStart - p.distance < 18 && seg.distanceStart + 16 > p.distance) return false;
        for (const ob of seg.obstacles) {
          const dz = seg.distanceStart + ob.z - p.distance;
          if (dz > -1 && dz < 22) return false;
        }
      }
      return true;
    });
    if (safe) return;
    await dodgeFor(page, 160);
  }
  throw new Error("timed out waiting for a safe stretch");
}

async function clearOfTurns(page) {
  const started = Date.now();
  while (Date.now() - started < 20000) {
    const clear = await page.evaluate(() => {
      const api = window.__RELIC_RUSH__;
      const st = api.getState();
      if (st.mode !== "playing") return false;
      api.grant("shield");
      const p = api.sim.player;
      const here = api.world.segmentByIndex(p.segIndex);
      if (!here || here.kind !== "straight") return false;
      const next = api.world.segmentByIndex(p.segIndex + 1);
      if (next && next.kind !== "straight" && next.distanceStart - p.distance < 16) return false;
      return true;
    });
    if (clear) return;
    await dodgeFor(page, 160);
  }
  throw new Error("timed out waiting for a straight clear of turns");
}

async function dodgeFor(page, durationMs) {
  const started = Date.now();
  while (Date.now() - started < durationMs) {
    const result = await page.evaluate(() => {
      const api = window.__RELIC_RUSH__;
      const st = api.getState();
      if (st.mode !== "playing") return { done: true, st };
      api.grant("shield");
      const p = api.sim.player;
      const look = 12;
      let wantLane = p.lane;
      let jump = false;
      let slide = false;
      let turn = null;
      for (const seg of api.world.segments) {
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
            if (start - p.distance < 3.6 && start - p.distance > -0.4) jump = true;
          }
          if (ob.kind === "hurdle" && dz < 4.2) jump = true;
          if (ob.kind === "beam" && dz < 5.5) slide = true;
          if ((ob.kind === "barrier" || ob.kind === "pillar" || ob.kind === "hurdle") && !ob.allLanes && ob.lane === wantLane) {
            wantLane = ob.lane === 0 ? 1 : 0;
            if (ob.kind === "hurdle") jump = true;
          }
        }
      }
      if (turn) return { act: turn, st };
      if (wantLane < p.lane) return { act: "left", st };
      if (wantLane > p.lane) return { act: "right", st };
      if (jump) return { act: "jump", st };
      if (slide) return { act: "slide", st };
      return { st };
    });
    if (result.done) throw new Error(`run ended while dodging: ${result.st.crashReason}`);
    if (result.act) await page.evaluate((act) => window.__RELIC_RUSH__.action(act), result.act);
    await page.waitForTimeout(30);
  }
}

async function surviveUntil(page, predicate, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const result = await page.evaluate((check) => {
      const api = window.__RELIC_RUSH__;
      const st = api.getState();
      if (st.mode !== "playing") return { done: true, st };
      api.grant("shield");
      const sim = api.sim;
      const world = api.world;
      const p = sim.player;
      const look = 12;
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
          if ((ob.kind === "barrier" || ob.kind === "pillar" || ob.kind === "hurdle") && !ob.allLanes && ob.lane === wantLane) {
            wantLane = ob.lane === 0 ? 1 : 0;
            if (ob.kind === "hurdle") jump = true;
          }
        }
      }
      if (check === "tick") {
        if (turn) return { act: turn, st };
        if (wantLane < p.lane) return { act: "left", st };
        if (wantLane > p.lane) return { act: "right", st };
        if (jump) return { act: "jump", st };
        if (slide) return { act: "slide", st };
        return { st };
      }
      if (check === "left-ready" || check === "right-ready") {
        const want = check === "left-ready" ? "left" : "right";
        const here = world.segmentByIndex(p.segIndex);
        if (here && here.kind === want && p.z > 4) return { ready: true, st };
      }
      if (turn) return { act: turn, st };
      if (wantLane < p.lane) return { act: "left", st };
      if (wantLane > p.lane) return { act: "right", st };
      if (jump) return { act: "jump", st };
      if (slide) return { act: "slide", st };
      return { st };
    }, predicate);
    if (result.done) throw new Error(`run ended before ${predicate}: ${result.st.crashReason}`);
    if (result.ready) return result.st;
    if (result.act) await page.evaluate((act) => window.__RELIC_RUSH__.action(act), result.act);
    await page.waitForTimeout(30);
  }
  throw new Error(`timed out waiting for ${predicate}`);
}

async function runBrowser(browser, baseUrl, label) {
  const errors = [];
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.goto(`${baseUrl}/game.html?seed=19`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__RELIC_RUSH__ && window.__RELIC_RUSH__.projectRunner);
  await page.click("#playBtn");
  await page.waitForFunction(() => window.__RELIC_RUSH__.getState().mode === "playing");
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__RELIC_RUSH__.grant("shield"));

  await safeStretch(page);
  await centerLane(page);
  await assertHorizontal(page, `${label} start`, "left");
  await assertHorizontal(page, `${label} start`, "right");
  await centerLane(page);

  const beforeJump = await snapshot(page);
  await swipe(page, "up");
  await page.waitForTimeout(120);
  const jumped = await page.evaluate(() => window.__RELIC_RUSH__.getState());
  assert.ok(jumped.y > 0.05 || jumped.grounded === false, `${label} swipe up jump`);
  await page.waitForFunction(() => window.__RELIC_RUSH__.getState().grounded === true, null, { timeout: 3000 });
  await swipe(page, "down");
  await page.waitForFunction(() => window.__RELIC_RUSH__.getState().sliding === true, null, { timeout: 1500 });

  const seen = { left: false, right: false };
  let leftYaw = 0;
  let rightYaw = 0;
  const turnDeadline = Date.now() + 90000;
  while ((!seen.left || !seen.right) && Date.now() < turnDeadline) {
    const nextKind = await page.evaluate(() => {
      const api = window.__RELIC_RUSH__;
      const p = api.sim.player;
      const here = api.world.segmentByIndex(p.segIndex);
      if (here && here.kind !== "straight") return here.kind;
      const next = api.world.segmentByIndex(p.segIndex + 1);
      return next && next.kind !== "straight" ? next.kind : "";
    });
    if (nextKind === "left" && !seen.left) {
      const beforeYaw = (await snapshot(page)).state.yaw;
      await surviveUntil(page, "left-ready", 20000);
      await clearOfTurns(page);
      await safeStretch(page);
      await centerLane(page);
      leftYaw = (await snapshot(page)).state.yaw;
      const delta = headingDelta(leftYaw, beforeYaw);
      assert.ok(delta < -1.0, `${label} left turn heading delta ${delta}`);
      await assertHorizontal(page, `${label} after left turn`, "left");
      await assertHorizontal(page, `${label} after left turn`, "right");
      seen.left = true;
    } else if (nextKind === "right" && !seen.right) {
      const beforeYaw = (await snapshot(page)).state.yaw;
      await surviveUntil(page, "right-ready", 20000);
      await clearOfTurns(page);
      await safeStretch(page);
      await centerLane(page);
      rightYaw = (await snapshot(page)).state.yaw;
      const delta = headingDelta(rightYaw, beforeYaw);
      assert.ok(delta > 1.0, `${label} right turn heading delta ${delta}`);
      await assertHorizontal(page, `${label} after right turn`, "left");
      await assertHorizontal(page, `${label} after right turn`, "right");
      seen.right = true;
    } else {
      await dodgeFor(page, 180);
    }
  }
  assert.ok(seen.left && seen.right, `${label} saw left=${seen.left} right=${seen.right}`);

  assert.deepEqual(errors, [], `${label} console errors: ${errors.join(" | ")}`);
  await page.close();
  return { label, leftYaw, rightYaw, jumpedFrom: beforeJump.state.y };
}

const server = await startServer();
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const results = [];

const chrome = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--ignore-gpu-blocklist", "--enable-webgl"],
});
try {
  results.push(await runBrowser(chrome, baseUrl, "chromium"));
} finally {
  await chrome.close();
}

const wk = await webkit.launch({ headless: true });
try {
  results.push(await runBrowser(wk, baseUrl, "webkit"));
} finally {
  await wk.close();
}

server.close();
console.log(JSON.stringify(results, null, 2));
