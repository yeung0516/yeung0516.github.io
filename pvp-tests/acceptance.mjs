import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

function startServer() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const path = url.pathname === "/" ? "/pvp.html" : url.pathname;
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

async function run() {
  const server = await startServer();
  const { port } = server.address();
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const url = `http://127.0.0.1:${port}/pvp.html?fast=1`;
  await page.goto(url, { waitUntil: "networkidle" });

  await page.fill("#username", "Mei");
  await page.click("#langBtn");
  await page.waitForFunction(() => document.documentElement.lang === "zh-Hant");
  assert.match(await page.textContent("[data-i18n=title]"), /雲朵嘉年華/);
  await page.click("#langBtn");
  await page.waitForFunction(() => document.documentElement.lang === "en");

  await page.click("#practiceBtn");
  await page.waitForSelector("#screenWait:not(.hidden)");
  assert.equal(await page.textContent("#playerCount"), "1");
  const waitingShot = join(root, "pvp-tests/waiting-mobile.png");
  await page.screenshot({ path: waitingShot, fullPage: true });

  await page.click("#startBtn");
  await page.waitForSelector("#screenGame:not(.hidden)");
  await page.waitForFunction(() => document.getElementById("gameTitle").textContent.includes("Star"));
  for (let i = 0; i < 6; i += 1) {
    await page.evaluate(() => window.__pvpTest.tapStar());
    await page.waitForTimeout(80);
  }
  const starShot = join(root, "pvp-tests/star-pop-mobile.png");
  await page.screenshot({ path: starShot, fullPage: true });
  await page.waitForSelector("#screenScore:not(.hidden)", { timeout: 8000 });
  const starScore = Number(await page.textContent("#scoreList span:last-child"));
  assert.equal(starScore > 0, true);

  await page.click("#nextBtn");
  await page.waitForSelector("#drumPad:not(.hidden)");
  for (let i = 0; i < 8; i += 1) {
    await page.click("#drumPad");
    await page.waitForTimeout(70);
  }
  const drumShot = join(root, "pvp-tests/drum-dash-mobile.png");
  await page.screenshot({ path: drumShot, fullPage: true });
  await page.waitForSelector("#screenScore:not(.hidden)", { timeout: 8000 });
  await page.click("#nextBtn");
  await page.waitForSelector("#screenBoard:not(.hidden)");
  assert.match(await page.textContent("#boardList"), /Mei/);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.fill("#username", "Mei");
  await page.click("#boardBtn");
  await page.waitForSelector("#screenBoard:not(.hidden)");

  await browser.close();
  server.close();
  console.log("acceptance ok", { waitingShot, starShot, drumShot });
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
