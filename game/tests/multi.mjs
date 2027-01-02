import assert from "node:assert/strict";
import { chromium } from "playwright";

const game = process.env.GAME || "http://127.0.0.1:4173";
const server = process.env.WORKER || "http://127.0.0.1:8787";
const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--ignore-gpu-blocklist", "--enable-webgl"] });

async function open() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${game}/game.html?server=${encodeURIComponent(server)}&seed=7&safe=1`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__HK_BLOCK_RUN__);
  await page.click("#playBtn");
  await page.waitForFunction(() => window.__HK_BLOCK_RUN__.getState().mode === "playing" && window.__HK_BLOCK_RUN__.getState().solo === false, null, { timeout: 15000 });
  return page;
}

const a = await open();
const b = await open();
await a.waitForFunction(() => window.__HK_BLOCK_RUN__.getState().others.length >= 1, null, { timeout: 10000 });
await b.waitForFunction(() => window.__HK_BLOCK_RUN__.getState().others.length >= 1, null, { timeout: 10000 });
const before = await b.evaluate(() => window.__HK_BLOCK_RUN__.getState().others[0]);
await a.evaluate(() => window.__HK_BLOCK_RUN__.choose("left"));
await b.waitForTimeout(800);
const afterA = await a.evaluate(() => window.__HK_BLOCK_RUN__.getState());
const afterB = await b.evaluate(() => window.__HK_BLOCK_RUN__.getState());
assert.ok(afterA.others.length >= 1);
assert.ok(afterB.others.length >= 1);
assert.equal(afterA.solo, false);
console.log(JSON.stringify({ a: afterA.others, b: afterB.others, before }, null, 2));
await a.screenshot({ path: "/opt/cursor/artifacts/hk-block-multi.png" });
await browser.close();
