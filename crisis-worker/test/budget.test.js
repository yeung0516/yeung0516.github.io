import assert from "node:assert/strict";
import test from "node:test";
import { tokensMatch } from "../src/auth.js";
import { BUDGETS, tryConsume, windowStart } from "../src/budget.js";
import { runOne } from "../src/refresh.js";
import { acquireLease, writeDoc } from "../src/store.js";
import { createDb, createEnv } from "./helpers.js";

test("budget windows are UTC buckets", () => {
  const now = new Date("2026-12-05T15:17:40Z");
  assert.equal(windowStart(now, "minute"), "2026-12-05T15:17");
  assert.equal(windowStart(now, "hour"), "2026-12-05T15");
  assert.equal(windowStart(now, "day"), "2026-12-05");
  assert.equal(windowStart(now, "month"), "2026-12");
});

test("a provider is refused on the shared counter before another upstream call", async () => {
  const db = createDb();
  const now = new Date("2026-12-05T15:17:00Z");
  const limit = BUDGETS.yahoo.find((rule) => rule.kind === "hour").limit;
  for (let i = 0; i < limit; i += 1) {
    assert.equal((await tryConsume(db, "yahoo", now)).ok, true);
  }
  const blocked = await tryConsume(db, "yahoo", now);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.kind, "hour");
  assert.equal((await tryConsume(db, "cnn", now)).ok, true);
  assert.equal((await tryConsume(db, "yahoo", new Date("2026-12-05T16:00:00Z"))).ok, true);
});

test("a live refresh lease blocks a second refresh", async () => {
  const db = createDb();
  const now = "2026-12-05T15:00:00.000Z";
  const first = await acquireLease(db, now);
  assert.ok(first);
  assert.equal(await acquireLease(db, "2026-12-05T15:00:10.000Z"), null);
  assert.ok(await acquireLease(db, "2026-12-05T15:02:00.000Z"));
});

test("a dirty chart is rebuilt in the same run as the next data task", async () => {
  const env = createEnv({ FRED_API_KEY: "fred-test-key" });
  await writeDoc(env.DB, "meta", {
    tasks: {},
    fredCursor: 0,
    history: { index: 0, done: true },
    dirtyChart: true,
    fairCursor: 0,
    notes: {},
  }, "2026-12-05T15:00:00.000Z");
  await writeDoc(env.DB, "bars:GSPC", [
    { date: "2026-12-04", open: 100, high: 101, low: 99, close: 100 },
  ], "2026-12-05T15:00:00.000Z");
  let called = false;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    called = true;
    throw new Error("upstream should wait");
  };
  try {
    const outcome = await runOne(env, { now: new Date("2026-12-05T15:00:00.000Z") });
    assert.equal(outcome.task, "yahoo-market");
    assert.equal(called, true);
    const chart = JSON.parse((await env.DB.prepare("SELECT body FROM documents WHERE id = ?").bind("chart").first()).body);
    assert.equal(chart.daily.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("refresh tokens are compared without accepting a missing secret", async () => {
  assert.equal(await tokensMatch("same-token", "same-token"), true);
  assert.equal(await tokensMatch("same-token", "other-token"), false);
  assert.equal(await tokensMatch("", "same-token"), false);
  assert.equal(await tokensMatch("same-token", ""), false);
});
