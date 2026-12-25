import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_PLAYERS,
  canJoinRoom,
  capScore,
  drumHitQuality,
  lobbyShardFor,
  matchTotal,
  nearbyCapabilities,
  rollingLeaderboard,
  sanitizeUsername,
  scoreDrumDash,
  scoreStarPop,
} from "../rules.js";
import { languagePackComplete, otherLang, t } from "../i18n.js";
import { bluetoothStatus, packSignal, unpackSignal } from "../nearby.js";
import {
  addLeaderboardEntry,
  createRoom,
  joinRoom,
  startRoom,
  submitScore,
} from "../../pvp-worker/src/room-logic.js";

test("usernames are optional-unique and sanitized", () => {
  assert.equal(sanitizeUsername("  Mei  "), "Mei");
  assert.equal(sanitizeUsername("abcdefghijklmnop"), "abcdefghijkl");
  assert.equal(sanitizeUsername(""), "");
  assert.equal(sanitizeUsername("雲朵"), "雲朵");
});

test("a room accepts at most 5 players and then locks", () => {
  const room = createRoom("r1");
  for (let i = 0; i < MAX_PLAYERS; i += 1) {
    const result = joinRoom(room, { id: `p${i}`, username: "Same" });
    assert.equal(result.ok, true);
  }
  assert.equal(room.players.length, 5);
  assert.equal(joinRoom(room, { id: "p6", username: "Same" }).reason, "full");
  assert.equal(canJoinRoom(5, false).ok, false);
  startRoom(room);
  assert.equal(canJoinRoom(2, true).reason, "locked");
});

test("star pop and drum dash scoring stay inside caps", () => {
  assert.equal(scoreStarPop({ hits: 3, storms: 1, comboBonus: 8 }), 33);
  assert.equal(drumHitQuality(40), "perfect");
  assert.equal(drumHitQuality(120), "good");
  assert.equal(drumHitQuality(400), "mash");
  assert.equal(scoreDrumDash({ perfect: 2, good: 1, mash: 2 }), 44);
  assert.equal(capScore("star-pop", 9999), 1200);
  assert.equal(matchTotal({ "star-pop": 40, "drum-dash": 20 }), 60);
});

test("language packs cover English and Traditional Chinese", () => {
  assert.equal(languagePackComplete(), true);
  assert.equal(t("en", "title"), "Cloud Carnival");
  assert.equal(t("zh-Hant", "title"), "雲朵嘉年華");
  assert.equal(otherLang("en"), "zh-Hant");
  assert.equal(t("zh-Hant", "starHint").includes("星星"), true);
});

test("leaderboard keeps only the rolling 7-day window", () => {
  const now = Date.parse("2026-12-25T00:00:00Z");
  const day = 24 * 60 * 60 * 1000;
  const ranked = rollingLeaderboard(
    [
      { username: "A", score: 10, at: now - 8 * day },
      { username: "B", score: 50, at: now - 2 * day },
      { username: "C", score: 40, at: now - 1 * day },
      { username: "D", score: 90, at: now - 9 * day },
    ],
    now,
  );
  assert.deepEqual(ranked.map((entry) => entry.username), ["B", "C"]);
});

test("leaderboard helper drops stale scores when adding", () => {
  const now = Date.parse("2026-12-25T00:00:00Z");
  const next = addLeaderboardEntry(
    [{ username: "Old", score: 99, gameId: "match", at: now - 10 * 24 * 60 * 60 * 1000 }],
    { username: "New", score: 12, gameId: "match", at: now },
    now,
  );
  assert.equal(next.length, 1);
  assert.equal(next[0].username, "New");
});

test("room scores are capped before the match total", () => {
  const room = createRoom("r2");
  joinRoom(room, { id: "p1", username: "Bo" });
  const result = submitScore(room, "p1", "star-pop", 5000);
  assert.equal(result.score, 1200);
});

test("lobby shards stay inside the configured shard count", () => {
  const shard = lobbyShardFor("mei:1.1.1.1");
  assert.equal(shard >= 0 && shard < 8, true);
});

test("nearby helpers report iPhone Bluetooth as unavailable", async () => {
  const iphone = bluetoothStatus({ userAgent: "iPhone", bluetooth: undefined });
  assert.equal(iphone.supported, false);
  const chrome = bluetoothStatus({ bluetooth: { requestDevice() {} } });
  assert.equal(chrome.supported, true);
  assert.equal(chrome.phoneToPhone, false);
  const caps = nearbyCapabilities({
    navigator: { userAgent: "iPhone", mediaDevices: { getUserMedia() {} } },
    RTCPeerConnection: function RTCPeerConnection() {},
  });
  assert.equal(caps.webrtc, true);
  assert.equal(caps.bluetooth, false);
  const packed = await packSignal({ kind: "offer", sdp: { type: "offer", sdp: "v=0" } });
  const unpacked = await unpackSignal(packed);
  assert.equal(unpacked.kind, "offer");
});
