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
  const url = `http://127.0.0.1:${port}/pvp.html?fast=1`;
  const fresh = await browser.newPage({
    viewport: { width: 390, height: 844 },
    locale: "en-US",
  });
  await fresh.goto(url, { waitUntil: "networkidle" });
  assert.equal(await fresh.getAttribute("html", "lang"), "zh-HK");
  assert.match(await fresh.textContent("[data-i18n=title]"), /雲朵嘉年華/);
  assert.match(await fresh.textContent("#langBtn"), /EN/);
  const homeShot = join(root, "pvp-tests/home-mobile.png");
  await fresh.screenshot({ path: homeShot, fullPage: true });
  await fresh.close();

  const savedEnglish = await browser.newPage({
    viewport: { width: 390, height: 844 },
    locale: "en-US",
  });
  await savedEnglish.addInitScript(() => localStorage.setItem("pvp-lang", "en"));
  await savedEnglish.goto(url, { waitUntil: "networkidle" });
  assert.equal(await savedEnglish.getAttribute("html", "lang"), "en");
  assert.match(await savedEnglish.textContent("[data-i18n=title]"), /Cloud Carnival/);
  await savedEnglish.close();

  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    locale: "en-US",
  });
  await page.goto(url, { waitUntil: "networkidle" });

  assert.equal(await page.getAttribute("html", "data-api-base"), "https://cloud-carnival-pvp.yeunghy0516.workers.dev");
  assert.equal(await page.getAttribute("html", "lang"), "zh-HK");
  assert.equal(await page.$("#btBtn"), null);
  assert.equal(await page.$("#btNote"), null);
  const homeHtml = await page.content();
  assert.doesNotMatch(homeHtml, /Bluetooth|藍牙/);
  assert.match(homeHtml, /網絡/);
  assert.doesNotMatch(homeHtml, /網路/);

  await page.click("#practiceBtn");
  assert.match(await page.textContent("#homeNote"), /name|名字/i);
  await page.fill("#username", "Mei");
  await page.click("#langBtn");
  await page.waitForFunction(() => document.documentElement.lang === "en");
  assert.match(await page.textContent("[data-i18n=title]"), /Cloud Carnival/);
  await page.click("#langBtn");
  await page.waitForFunction(() => document.documentElement.lang === "zh-HK");
  await page.click("#langBtn");
  await page.waitForFunction(() => document.documentElement.lang === "en");
  await page.click("#muteBtn");
  assert.match(await page.textContent("#muteBtn"), /off|關/);
  await page.click("#muteBtn");

  await page.click("#practiceBtn");
  await page.waitForSelector("#screenWait:not(.hidden)");
  assert.equal(await page.textContent("#playerCount"), "1");
  const waitingShot = join(root, "pvp-tests/waiting-mobile.png");
  await page.screenshot({ path: waitingShot, fullPage: true });

  await page.click("#startBtn");
  await page.waitForSelector("#screenGame:not(.hidden)");
  await page.waitForFunction(() => document.getElementById("gameTitle").textContent.includes("Star"));
  const spread = await page.evaluate(() => window.__pvpTest.starSpread());
  assert.equal(spread.count >= 6, true);
  assert.equal(spread.maxY - spread.minY > 80, true);
  assert.equal(spread.maxY > spread.height * 0.45, true);
  const starShot = join(root, "pvp-tests/star-pop-mobile.png");
  await page.screenshot({ path: starShot, fullPage: true });
  for (let i = 0; i < 6; i += 1) {
    await page.evaluate(() => window.__pvpTest.tapStar());
    await page.waitForTimeout(80);
  }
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

  const offlineOnline = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await offlineOnline.goto(url, { waitUntil: "networkidle" });
  await offlineOnline.fill("#username", "Mei");
  await offlineOnline.click("#onlineBtn");
  await offlineOnline.waitForFunction(() => {
    const waitVisible = !document.getElementById("screenWait").classList.contains("hidden");
    const note = document.getElementById("homeNote").textContent || "";
    return waitVisible || /Practice and nearby still work|練習和附近/.test(note);
  });
  if (await offlineOnline.isVisible("#screenWait")) {
    await offlineOnline.click("#waitBackBtn");
  }
  await offlineOnline.click("#nearbyBtn");
  await offlineOnline.waitForSelector("#screenNearby:not(.hidden)");
  assert.equal(await offlineOnline.$("#btBtn"), null);
  assert.match(await offlineOnline.textContent("#screenNearby"), /Wi-Fi|熱點|hotspot/);

  const online = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await online.goto(url, { waitUntil: "networkidle" });
  await online.fill("#username", "Mei");
  await online.evaluate(() => {
    window.__pvpTest.state.me = "p1";
    window.__pvpTest.state.username = "Mei";
    window.__pvpTest.state.socket = { send() {} };
    window.__pvpTest.handleSocketPayload({
      type: "room",
      room: {
        phase: "waiting",
        gameIndex: 0,
        players: [
          { id: "p1", username: "Mei", score: 0 },
          { id: "p2", username: "Bo", score: 0 },
        ],
      },
    });
  });
  await online.waitForSelector("#screenWait:not(.hidden)");
  assert.equal(await online.textContent("#playerCount"), "2");

  await online.evaluate(() => {
    window.__pvpTest.handleSocketPayload({
      type: "start",
      room: {
        phase: "playing",
        gameIndex: 0,
        players: [
          { id: "p1", username: "Mei", score: 0 },
          { id: "p2", username: "Bo", score: 0 },
        ],
      },
    });
  });
  await online.waitForSelector("#screenGame:not(.hidden)");
  await online.evaluate(() => {
    window.__pvpTest.handleSocketPayload({
      type: "room",
      room: {
        phase: "playing",
        gameIndex: 0,
        readyCount: 0,
        players: [
          { id: "p1", username: "Mei", score: 40 },
          { id: "p2", username: "Bo", score: 70 },
        ],
      },
    });
  });
  assert.equal(await online.isVisible("#screenGame"), true);
  assert.equal(await online.isVisible("#screenWait"), false);

  await online.evaluate(() => window.__pvpTest.state.scores = { p1: { "star-pop": 40 } });
  await online.evaluate(() => {
    window.__pvpTest.handleSocketPayload({
      type: "room",
      room: {
        phase: "playing",
        gameIndex: 0,
        players: [
          { id: "p1", username: "Mei", score: 40 },
          { id: "p2", username: "Bo", score: 70 },
        ],
      },
    });
    document.getElementById("screenGame").classList.add("hidden");
    document.getElementById("screenScore").classList.remove("hidden");
    window.__pvpTest.state.mode = "score";
    window.__pvpTest.handleSocketPayload({
      type: "room",
      room: {
        phase: "playing",
        gameIndex: 0,
        players: [
          { id: "p1", username: "Mei", score: 40 },
          { id: "p2", username: "Bo", score: 70 },
        ],
      },
    });
  });
  const scoreText = await online.textContent("#scoreList");
  assert.match(scoreText, /Bo/);
  assert.match(scoreText, /70/);

  await online.click("#nextBtn");
  await online.evaluate(() => {
    window.__pvpTest.handleSocketPayload({
      type: "ready",
      room: {
        phase: "playing",
        gameIndex: 0,
        readyCount: 1,
        players: [
          { id: "p1", username: "Mei", score: 40 },
          { id: "p2", username: "Bo", score: 70 },
        ],
      },
    });
  });
  assert.equal(await online.isVisible("#screenScore"), true);
  await online.evaluate(() => {
    window.__pvpTest.handleSocketPayload({
      type: "advance",
      room: {
        phase: "playing",
        gameIndex: 1,
        players: [
          { id: "p1", username: "Mei", score: 40 },
          { id: "p2", username: "Bo", score: 70 },
        ],
      },
    });
  });
  await online.waitForSelector("#drumPad:not(.hidden)");

  const lesson = await browser.newPage({
    viewport: { width: 390, height: 844 },
    locale: "en-US",
  });
  await lesson.goto(`${url}&seed=21`, { waitUntil: "networkidle" });
  await lesson.fill("#username", "Mei");
  await lesson.click("#learnCountBtn");
  await lesson.waitForSelector("#screenCount:not(.hidden)");
  assert.equal(await lesson.textContent("#countLevel"), "1");
  assert.equal(await lesson.textContent("#countDeck"), "6");
  const firstShot = join(root, "pvp-tests/count21-level1-mobile.png");
  await lesson.screenshot({ path: firstShot, fullPage: true });

  for (let i = 0; i < 6; i += 1) {
    await lesson.evaluate(() => {
      const card = window.__pvpTest.countState().deck[window.__pvpTest.countState().index];
      const rank = card.rank;
      const value = ["2", "3", "4", "5", "6"].includes(rank) ? 1 : ["7", "8", "9"].includes(rank) ? 0 : -1;
      window.__pvpTest.answerCount(value);
    });
  }
  await lesson.click("#countNextBtn");
  await lesson.waitForFunction(() => document.getElementById("countLevel").textContent === "2");
  assert.equal(await lesson.textContent("#countDeck"), "12");
  assert.equal(await lesson.textContent("#countRunning"), "?");

  const answerSlots = [];
  for (let i = 0; i < 12; i += 1) {
    assert.equal(await lesson.textContent("#countRunning"), "?");
    const slot = await lesson.evaluate(() => {
      const state = window.__pvpTest.countState();
      const card = state.deck[state.index];
      const add = ["2", "3", "4", "5", "6"].includes(card.rank) ? 1 : ["7", "8", "9"].includes(card.rank) ? 0 : -1;
      const expected = state.count + add;
      const buttons = [...document.querySelectorAll("#countChoices [data-run]")].map((button) => Number(button.dataset.run));
      window.__pvpTest.answerCount(expected);
      return buttons.indexOf(expected);
    });
    answerSlots.push(slot);
  }
  assert.equal(answerSlots.every((slot) => slot === 1), false);
  assert.equal(answerSlots.every((slot) => slot >= 0), true);
  await lesson.click("#countNextBtn");
  await lesson.waitForFunction(() => document.getElementById("countLevel").textContent === "3");
  await lesson.click("#standBtn");
  await lesson.waitForSelector("#countChoices:not(.hidden)");
  assert.equal(await lesson.textContent("#countRunning"), "?");
  const oddsLeak = /正數|負數|個數係0|Plus count|Minus count|Count is even/;
  assert.equal(oddsLeak.test(await lesson.textContent("#countFeedback")), false);
  assert.equal(await lesson.locator("#countCards .dealer-hand").count(), 1);
  assert.equal(await lesson.locator("#countCards .player-hand").count(), 1);
  const handSlots = await lesson.evaluate(() => {
    const expected = window.__pvpTest.countState().count;
    return [...document.querySelectorAll("#countChoices [data-run]")].map((button) => Number(button.dataset.run)).indexOf(expected);
  });
  assert.equal(handSlots >= 0, true);
  const handShot = join(root, "pvp-tests/count21-level3-mobile.png");
  await lesson.screenshot({ path: handShot, fullPage: true });
  await lesson.evaluate(() => {
    window.__pvpTest.answerCount(window.__pvpTest.countState().count + 5);
  });
  assert.equal(await lesson.textContent("#countRunning"), "?");
  assert.equal(oddsLeak.test(await lesson.textContent("#countFeedback")), false);
  assert.equal(await lesson.isVisible("#countNextBtn"), false);
  await lesson.evaluate(() => {
    window.__pvpTest.answerCount(window.__pvpTest.countState().count);
  });
  assert.equal(await lesson.isVisible("#countNextBtn"), true);
  assert.notEqual(await lesson.textContent("#countRunning"), "?");
  assert.equal(oddsLeak.test(await lesson.textContent("#countFeedback")), true);

  await lesson.evaluate(() => window.__pvpTest.startCountLesson(3));
  await lesson.waitForFunction(() => document.getElementById("countLevel").textContent === "3");
  for (let i = 0; i < 8; i += 1) {
    if (await lesson.locator("#countChoices:not(.hidden)").count()) break;
    await lesson.click("#hitBtn");
  }
  await lesson.waitForSelector("#countChoices:not(.hidden)");
  const bust = await lesson.evaluate(() => {
    const state = window.__pvpTest.countState();
    const hole = state.dealer[1];
    const holeVisible = [...document.querySelectorAll("#countCards .dealer-hand .play-card")].some((card) => card.textContent !== "?");
    let total = 0;
    let aces = 0;
    for (const card of state.player) {
      if (card.rank === "A") {
        aces += 1;
        total += 11;
      } else {
        total += ["10", "J", "Q", "K"].includes(card.rank) ? 10 : Number(card.rank);
      }
    }
    while (total > 21 && aces > 0) {
      total -= 10;
      aces -= 1;
    }
    return {
      playerTotal: total,
      holeSeen: state.seen.includes(hole),
      awaitingCount: state.awaitingCount,
      nextHidden: document.getElementById("countNextBtn").classList.contains("hidden"),
      running: document.getElementById("countRunning").textContent,
      holeVisible,
      feedback: document.getElementById("countFeedback").textContent,
    };
  });
  assert.equal(bust.playerTotal > 21, true);
  assert.equal(bust.holeSeen, true);
  assert.equal(bust.awaitingCount, true);
  assert.equal(bust.nextHidden, true);
  assert.equal(bust.running, "?");
  assert.equal(bust.holeVisible, true);
  assert.equal(oddsLeak.test(bust.feedback), false);
  await lesson.evaluate(() => {
    window.__pvpTest.answerCount(window.__pvpTest.countState().count);
  });
  assert.equal(await lesson.isVisible("#countNextBtn"), true);

  const nearby = await online.evaluate(async () => {
    const session = await import("/pvp/nearby-session.js");
    const host = session.createHostSession("Mei");
    const guests = [session.createGuestSession("Mei"), session.createGuestSession("Mei"), session.createGuestSession("Mei")];
    guests.forEach((guest, index) => {
      const accepted = session.hostAcceptHello(host, guest.username, `guest-${index + 1}`);
      session.guestApplyWelcome(guest, accepted.welcome);
      guests.forEach((item) => session.guestApplyRoster(item, accepted.roster));
    });
    session.applyNearbyScore(host, { type: "score", id: "guest-1", gameId: "star-pop", score: 40 });
    session.applyNearbyScore(host, { type: "score", id: "guest-1", gameId: "star-pop", score: 40 });
    session.applyNearbyScore(host, { type: "score", id: "guest-2", gameId: "star-pop", score: 70 });
    const ready = ["host", "guest-1", "guest-2", "guest-3"].map((id) => session.markNearbyReady(host, id));
    return {
      ids: guests.map((guest) => guest.me),
      guestRoster: guests[0].players.length,
      guest1: session.nearbyRoster(host).find((player) => player.id === "guest-1").score,
      guest2: session.nearbyRoster(host).find((player) => player.id === "guest-2").score,
      advancedEarly: ready[2].advanced,
      advancedLast: ready[3].advanced,
    };
  });
  assert.deepEqual(nearby.ids, ["guest-1", "guest-2", "guest-3"]);
  assert.equal(nearby.guestRoster, 4);
  assert.equal(nearby.guest1, 40);
  assert.equal(nearby.guest2, 70);
  assert.equal(nearby.advancedEarly, false);
  assert.equal(nearby.advancedLast, true);

  await browser.close();
  server.close();
  console.log("acceptance ok", { homeShot, waitingShot, starShot, drumShot, firstShot, handShot });
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
