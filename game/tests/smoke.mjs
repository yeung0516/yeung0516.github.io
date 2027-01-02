import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "../..");
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".glb": "model/gltf-binary", ".json": "application/json", ".png": "image/png" };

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

async function session(browser, base, viewport, label) {
  const errors = [];
  const page = await browser.newPage({ viewport, isMobile: viewport.width < 900, hasTouch: viewport.width < 900 });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${base}/game.html?seed=7&start=120&safe=1`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__HK_BLOCK_RUN__);
  assert.match(await page.textContent("h1"), /霓虹巷走/);
  assert.equal(await page.getAttribute("html", "lang"), "zh-HK");
  assert.equal(await page.locator("#avatarPicker button").count(), 12);
  if (label === "iphone") await page.screenshot({ path: "/opt/cursor/artifacts/hk-block-start.png" });
  await page.click("#soloBtn");
  await page.waitForFunction(() => window.__HK_BLOCK_RUN__.getState().mode === "playing");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(200);
  const left = await page.evaluate(() => window.__HK_BLOCK_RUN__.getState());
  assert.equal(left.lane, -1, `${label} lane`);
  await page.keyboard.press("Space");
  await page.waitForTimeout(80);
  if (label === "iphone") await page.screenshot({ path: "/opt/cursor/artifacts/hk-block-phone.png" });
  if (label === "ipad") await page.screenshot({ path: "/opt/cursor/artifacts/hk-block-ipad.png" });
  await page.waitForTimeout(400);
  assert.deepEqual(errors, [], `${label} ${errors.join(" | ")}`);
  await page.close();
  return label;
}

await mkdir("/opt/cursor/artifacts", { recursive: true });
const server = await startServer();
const base = `http://127.0.0.1:${server.address().port}`;
const chrome = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--ignore-gpu-blocklist", "--enable-webgl"] });
const results = [];
try {
  results.push(await session(chrome, base, { width: 390, height: 844 }, "iphone"));
  results.push(await session(chrome, base, { width: 393, height: 852 }, "iphone-393"));
  results.push(await session(chrome, base, { width: 1180, height: 820 }, "ipad"));
} finally {
  await chrome.close();
}
const wk = await webkit.launch({ headless: true });
try {
  results.push(await session(wk, base, { width: 390, height: 844 }, "webkit-iphone"));
  results.push(await session(wk, base, { width: 1024, height: 1366 }, "webkit-ipad"));
} finally {
  await wk.close();
}
server.close();
console.log(JSON.stringify(results));
