import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "../..");
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".glb": "model/gltf-binary", ".json": "application/json" };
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
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--ignore-gpu-blocklist", "--enable-webgl"] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await page.goto(`${base}/game.html?seed=7&start=120&safe=1`, { waitUntil: "networkidle" });
await page.click("#soloBtn");
await page.waitForFunction(() => window.__HK_BLOCK_RUN__.getState().mode === "playing");
await page.waitForTimeout(200);
await page.waitForFunction(() => window.__HK_BLOCK_RUN__.getState().remain > 14);

async function swipe(dir) {
  await page.evaluate((direction) => {
    const target = document.body;
    const x0 = innerWidth * 0.5;
    const y0 = innerHeight * 0.42;
    let x1 = x0;
    let y1 = y0;
    if (direction === "left") x1 -= 90;
    if (direction === "right") x1 += 90;
    if (direction === "up") y1 -= 90;
    if (direction === "down") y1 += 90;
    const fire = (type, x, y, ended) => {
      const touch = { identifier: 3, target, clientX: x, clientY: y, pageX: x, pageY: y };
      const event = new Event(type, { bubbles: true, cancelable: true });
      event.changedTouches = [touch];
      event.touches = ended ? [] : [touch];
      target.dispatchEvent(event);
    };
    fire("touchstart", x0, y0, false);
    fire("touchend", x1, y1, true);
  }, dir);
}

await page.waitForTimeout(700);
const before = await page.evaluate(() => window.__HK_BLOCK_RUN__.projectRunner());
await swipe("left");
await page.waitForTimeout(180);
const left = await page.evaluate(() => ({ st: window.__HK_BLOCK_RUN__.getState(), p: window.__HK_BLOCK_RUN__.projectRunner() }));
assert.equal(left.st.lane, -1);
assert.ok(left.p.screenX < before.screenX - 4, `left screen ${before.screenX} -> ${left.p.screenX} remain ${left.st.remain}`);
await swipe("right");
await page.waitForTimeout(180);
const right = await page.evaluate(() => window.__HK_BLOCK_RUN__.getState());
assert.equal(right.lane, 0);
await swipe("up");
await page.waitForTimeout(80);
const jumped = await page.evaluate(() => window.__HK_BLOCK_RUN__.getState());
assert.ok(jumped.y > 0.05 || jumped.grounded === false);
await browser.close();
server.close();
console.log("swipe ok", { before: before.screenX, left: left.p.screenX });
