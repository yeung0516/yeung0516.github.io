import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "../..");
const artifactDir = "/opt/cursor/artifacts";
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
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
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function shot(page, name) {
  await mkdir(artifactDir, { recursive: true });
  const path = join(artifactDir, name);
  await page.screenshot({ path, fullPage: true });
  return path;
}

async function waitReady(page) {
  await page.waitForFunction(() => window.__RELIC_RUSH__ && window.__RELIC_RUSH__.getState, null, { timeout: 15000 });
}

async function playSession(browser, baseUrl, viewport, label, isMobile) {
  const errors = [];
  const page = await browser.newPage({
    viewport,
    isMobile,
    hasTouch: isMobile,
    locale: "en-US",
  });
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await page.goto(`${baseUrl}/game.html?seed=42`, { waitUntil: "networkidle" });
  await waitReady(page);
  assert.match(await page.textContent("h1"), /霓虹巷走/);
  assert.equal(await page.getAttribute("html", "lang"), "zh-HK");
  if (label === "desktop" || label === "iphone-portrait") await shot(page, label === "desktop" ? "neon-alley-start.png" : "neon-alley-start-phone.png");

  await page.click("#playBtn");
  await page.waitForFunction(() => window.__RELIC_RUSH__.getState().mode === "playing");
  await page.waitForTimeout(700);

  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(180);
  let state = await page.evaluate(() => window.__RELIC_RUSH__.getState());
  assert.equal(state.lane, -1, `${label} lane left`);

  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(180);
  await page.keyboard.press("Space");
  await page.waitForTimeout(120);
  state = await page.evaluate(() => window.__RELIC_RUSH__.getState());
  assert.ok(state.y > 0.05 || state.grounded === false, `${label} jump`);

  await page.waitForFunction(() => window.__RELIC_RUSH__.getState().grounded === true, null, { timeout: 3000 });
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(() => window.__RELIC_RUSH__.getState().sliding === true, null, { timeout: 1500 });
  state = await page.evaluate(() => window.__RELIC_RUSH__.getState());
  assert.equal(state.sliding, true, `${label} slide`);

  await page.evaluate(() => window.__RELIC_RUSH__.forceCoin());
  await page.evaluate(() => window.__RELIC_RUSH__.grant("magnet"));
  await page.evaluate(() => window.__RELIC_RUSH__.grant("shield"));
  state = await page.evaluate(() => window.__RELIC_RUSH__.getState());
  assert.ok(state.coins >= 1, `${label} coins`);
  assert.ok(state.magnetT > 0, `${label} magnet`);
  assert.ok(state.shieldT > 0, `${label} shield`);

  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__RELIC_RUSH__.getState().mode === "paused");
  await page.click("#resumeBtn");
  await page.waitForFunction(() => window.__RELIC_RUSH__.getState().mode === "playing");

  const before = await page.evaluate(() => window.__RELIC_RUSH__.getState().distance);
  await page.waitForTimeout(900);
  const after = await page.evaluate(() => window.__RELIC_RUSH__.getState());
  assert.ok(after.distance > before + 4, `${label} distance advanced`);
  assert.ok(after.fps === 0 || after.fps > 20, `${label} fps ${after.fps}`);

  if (label === "desktop") await shot(page, "neon-alley-gameplay-desktop.png");
  if (label === "iphone-portrait") await shot(page, "neon-alley-gameplay-phone-portrait.png");
  if (label === "iphone-portrait-393") await shot(page, "neon-alley-gameplay-phone-393.png");
  if (label === "ipad-landscape") await shot(page, "neon-alley-ipad-landscape.png");

  await page.evaluate(() => window.__RELIC_RUSH__.crash("test"));
  await page.waitForFunction(() => window.__RELIC_RUSH__.getState().mode === "over");
  assert.equal(await page.isVisible("#overPanel"), true);
  if (label === "desktop" || label === "iphone-portrait") await shot(page, label === "desktop" ? "neon-alley-game-over.png" : "neon-alley-game-over-phone.png");

  await page.click("#retryBtn");
  await page.waitForFunction(() => window.__RELIC_RUSH__.getState().mode === "playing");
  await page.evaluate(() => window.__RELIC_RUSH__.pause());

  assert.deepEqual(errors, [], `${label} console/page errors: ${errors.join(" | ")}`);
  const perf = await page.evaluate(() => window.__RELIC_RUSH__.getState());
  await page.close();
  return { label, fps: perf.fps, frameMs: perf.frameMs, quality: perf.quality, dpr: perf.dpr };
}

const server = await startServer();
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;
const results = [];

const chrome = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--ignore-gpu-blocklist", "--enable-webgl"],
});
try {
  results.push(await playSession(chrome, baseUrl, { width: 1280, height: 720 }, "desktop", false));
  results.push(await playSession(chrome, baseUrl, { width: 390, height: 844 }, "iphone-portrait", true));
  results.push(await playSession(chrome, baseUrl, { width: 393, height: 852 }, "iphone-portrait-393", true));
  results.push(await playSession(chrome, baseUrl, { width: 844, height: 390 }, "iphone-landscape", true));
  results.push(await playSession(chrome, baseUrl, { width: 820, height: 1180 }, "ipad-portrait", true));
  results.push(await playSession(chrome, baseUrl, { width: 1180, height: 820 }, "ipad-landscape", true));
} finally {
  await chrome.close();
}

try {
  const wk = await webkit.launch({ headless: true });
  try {
    results.push(await playSession(wk, baseUrl, { width: 393, height: 852 }, "webkit-iphone", true));
    results.push(await playSession(wk, baseUrl, { width: 1024, height: 1366 }, "webkit-ipad", true));
  } finally {
    await wk.close();
  }
} catch (err) {
  results.push({ label: "webkit", error: String(err) });
}

server.close();
console.log(JSON.stringify(results, null, 2));
if (results.some((r) => r.error)) process.exitCode = 1;
