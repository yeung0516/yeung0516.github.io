import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { BlackjackTable } from "../../js/play.js";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "../../..");
const artifactDir = "/opt/cursor/artifacts";
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

function startServer() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const path = url.pathname === "/" ? "/blackjack.html" : url.pathname;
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

function findSeed(predicate) {
  for (let seed = 1; seed <= 400; seed += 1) {
    const table = new BlackjackTable({ decks: 6, seed });
    table.deal();
    if (predicate(table)) return seed;
  }
  throw new Error("No matching seed found");
}

async function shot(page, name) {
  await mkdir(artifactDir, { recursive: true });
  const path = join(artifactDir, name);
  await page.screenshot({ path, fullPage: true });
  return path;
}

async function waitForDecision(page) {
  await page.waitForFunction(() => {
    const hit = document.getElementById("hitBtn");
    return hit && !hit.disabled;
  }, null, { timeout: 10000 });
}

async function assertPanelHidden(page) {
  const hidden = await page.evaluate(() => {
    const panel = document.getElementById("analysisPanel");
    const style = getComputedStyle(panel);
    return panel.hidden || panel.dataset.visible !== "true" || style.opacity === "0" || style.display === "none";
  });
  assert.equal(hidden, true, "analysis panel must stay hidden before the player acts");
  const bodyText = await page.textContent("#analysisBody");
  assert.equal((bodyText || "").trim(), "");
}

async function playViewport(browser, baseUrl, viewport, label) {
  const errors = [];
  const page = await browser.newPage({ viewport, locale: "en-US" });
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  const decisionSeed = findSeed((table) => {
    if (table.phase !== "player" || !table.legalActions().includes("hit")) return false;
    table.act("hit");
    return table.phase === "player";
  });
  await page.goto(`${baseUrl}/blackjack.html?seed=${decisionSeed}&fast=1`, { waitUntil: "networkidle" });
  assert.equal(await page.getAttribute("html", "lang"), "zh-HK");
  assert.match(await page.textContent("h1"), /二十一點機率教室/);
  await shot(page, `blackjack-${label}-load.png`);

  await page.click("#langBtn");
  assert.equal(await page.getAttribute("html", "lang"), "en");
  assert.match(await page.textContent("h1"), /Blackjack Probability Lab/);
  await page.click("#langBtn");
  assert.equal(await page.getAttribute("html", "lang"), "zh-HK");

  await page.click("#dealBtn");
  await waitForDecision(page);
  await page.waitForSelector("#dealerCards .card.is-in");
  await page.waitForFunction(() => [...document.querySelectorAll(".card")].every((node) => getComputedStyle(node).opacity === "1"));
  const cardTransition = await page.$eval("#dealerCards .card", (node) => getComputedStyle(node).transitionProperty);
  assert.match(cardTransition, /opacity/);
  await assertPanelHidden(page);
  await shot(page, `blackjack-${label}-before-move.png`);

  const legal = await page.evaluate(() => window.__BLACKJACK__.table.legalActions());
  assert.ok(legal.length >= 2);

  const beforeHitIds = await page.$$eval("#playerHands .card", (nodes) => nodes.map((node) => node.dataset.cardId));
  await page.evaluate(() => {
    document.querySelectorAll("#playerHands .card").forEach((node) => {
      node.dataset.stable = "1";
    });
  });
  const canContinueHit = await page.evaluate(() => {
    const table = window.__BLACKJACK__.table;
    if (!table.legalActions().includes("hit")) return false;
    return true;
  });
  if (canContinueHit) {
    await page.click("#hitBtn");
    await page.waitForSelector("#analysisPanel[data-visible='true']", { timeout: 15000 });
    const fadeState = await page.evaluate((ids) => {
      const kept = ids.map((id) => document.querySelector(`#playerHands .card[data-card-id="${id}"]`));
      return {
        preserved: kept.every((node) => node && node.dataset.stable === "1" && node.classList.contains("is-in")),
        opacities: kept.map((node) => (node ? getComputedStyle(node).opacity : "missing")),
        phase: window.__BLACKJACK__.table.phase,
      };
    }, beforeHitIds);
    assert.equal(fadeState.preserved, true, "existing player cards must not be recreated on hit");
    assert.deepEqual(fadeState.opacities, beforeHitIds.map(() => "1"));
    if (fadeState.phase === "player") {
      await shot(page, `blackjack-${label}-after-hit-continuing.png`);
    }
  }

  if (await page.$("#standBtn:not([disabled])")) {
    const holeBefore = await page.$eval("#dealerCards .card.hole", (node) => ({
      opacity: getComputedStyle(node).opacity,
      transition: getComputedStyle(node).transitionProperty,
    }));
    assert.match(holeBefore.transition, /opacity/);
    const standLegal = await page.evaluate(() => window.__BLACKJACK__.table.legalActions());
    legal.splice(0, legal.length, ...standLegal);
    const holeRevealWatch = page.evaluate(async () => {
      const start = performance.now();
      let node = null;
      while (performance.now() - start < 15000) {
        node = document.querySelector("#dealerCards .card[data-reveal='fade']");
        if (node) break;
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      if (!node) return { reveal: null, animation: "", samples: [], min: 1, last: 1 };
      const samples = [];
      const fadeStart = performance.now();
      while (performance.now() - fadeStart < 500) {
        samples.push(Number(getComputedStyle(node).opacity));
        if (samples.length > 3 && samples.at(-1) === 1 && Math.min(...samples) < 0.9) break;
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      return {
        reveal: node.dataset.reveal,
        animation: getComputedStyle(node).animationName,
        samples,
        min: Math.min(...samples),
        last: samples.at(-1),
      };
    });
    await page.click("#standBtn");
    const holeRevealSamples = await holeRevealWatch;
    assert.equal(holeRevealSamples.reveal, "fade");
    assert.match(holeRevealSamples.animation, /hole-reveal-fade/);
    assert.ok(holeRevealSamples.min < 0.9, `hole reveal opacity never dropped below 0.9: ${holeRevealSamples.samples.join(",")}`);
    await page.waitForFunction(() => {
      const node = document.querySelector("#dealerCards .card.hole.is-revealed");
      return node && getComputedStyle(node).opacity === "1";
    });
    const finalOpacity = await page.$eval("#dealerCards .card.hole.is-revealed", (node) => getComputedStyle(node).opacity);
    assert.equal(finalOpacity, "1");
  } else {
    await page.click("#standBtn").catch(() => {});
  }

  await page.waitForSelector("#analysisPanel[data-visible='true']", { timeout: 15000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".card")].every((node) => getComputedStyle(node).opacity === "1"));
  const panelState = await page.evaluate(() => {
    const panel = document.getElementById("analysisPanel");
    const style = getComputedStyle(panel);
    const rows = [...document.querySelectorAll("#analysisBody tr")].map((row) => row.dataset.action);
    const tags = [...document.querySelectorAll("#analysisPanel .tag")].map((tag) => {
      const rect = tag.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(tag).lineHeight) || 16;
      return { text: tag.textContent, height: rect.height, line, nowrap: getComputedStyle(tag).whiteSpace };
    });
    return {
      hidden: panel.hidden,
      opacity: style.opacity,
      transition: style.transitionProperty,
      transform: style.transform,
      rows,
      tags,
      text: panel.textContent,
    };
  });
  assert.equal(panelState.hidden, false);
  assert.equal(panelState.opacity, "1");
  assert.match(panelState.transition, /opacity/);
  for (const action of legal) {
    assert.ok(panelState.rows.includes(action), `missing analysis row for ${action}`);
  }
  assert.match(panelState.text, /期望值|EV|勝|Win/);
  if (label === "mobile") {
    assert.ok(panelState.tags.length >= 1);
    for (const tag of panelState.tags) {
      assert.equal(tag.nowrap, "nowrap");
      assert.ok(tag.height <= tag.line + 6, `badge wrapped: ${tag.text} height ${tag.height}`);
    }
  }
  await shot(page, `blackjack-${label}-after-move.png`);

  await page.waitForSelector("#roundReview:not([hidden])");
  await shot(page, `blackjack-${label}-end-hand.png`);

  const splitLabel = await page.evaluate(async () => {
    const { describeHandTotal } = await import("/blackjack/js/engine.js");
    return {
      natural: describeHandTotal([{ rankIndex: 0 }, { rankIndex: 9 }]).naturalBlackjack,
      split: describeHandTotal([{ rankIndex: 9 }, { rankIndex: 0 }], { fromSplit: true }).naturalBlackjack,
    };
  });
  assert.equal(splitLabel.natural, true);
  assert.equal(splitLabel.split, false);

  await page.click("#nextBtn");
  await page.click("#dealBtn");
  if (await page.$("#hitBtn:not([disabled])")) {
    await assertPanelHidden(page);
    await page.click("#hitBtn");
    await page.waitForSelector("#analysisPanel[data-visible='true']", { timeout: 15000 });
    if (await page.$("#standBtn:not([disabled])")) {
      await page.click("#standBtn");
      await page.waitForSelector("#analysisPanel[data-visible='true']", { timeout: 15000 });
    }
    await page.waitForSelector("#roundReview:not([hidden])", { timeout: 15000 });
  }

  const doubleSeed = findSeed((table) => table.phase === "player" && table.legalActions().includes("double"));
  await page.goto(`${baseUrl}/blackjack.html?seed=${doubleSeed}&fast=1`, { waitUntil: "networkidle" });
  await page.click("#dealBtn");
  await waitForDecision(page);
  await assertPanelHidden(page);
  await page.click("#doubleBtn");
  await page.waitForSelector("#analysisPanel[data-visible='true']", { timeout: 15000 });
  const doubleRows = await page.$$eval("#analysisBody tr", (rows) => rows.map((row) => row.dataset.action));
  assert.ok(doubleRows.includes("double"));
  assert.ok(doubleRows.includes("hit"));
  assert.ok(doubleRows.includes("stand"));
  await page.waitForSelector("#roundReview:not([hidden])");

  assert.deepEqual(errors, []);
  await page.close();
}

async function run() {
  const server = await startServer();
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    await playViewport(browser, baseUrl, { width: 390, height: 844 }, "mobile");
    await playViewport(browser, baseUrl, { width: 1280, height: 800 }, "desktop");
    console.log("acceptance tests passed");
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
