import assert from "node:assert/strict";
import test from "node:test";
import { tokensMatch } from "../src/auth.js";
import { BUDGETS, tryConsume, windowStart } from "../src/budget.js";
import { createDb } from "./helpers.js";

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

test("refresh tokens are compared without accepting a missing secret", async () => {
  assert.equal(await tokensMatch("same-token", "same-token"), true);
  assert.equal(await tokensMatch("same-token", "other-token"), false);
  assert.equal(await tokensMatch("", "same-token"), false);
  assert.equal(await tokensMatch("same-token", ""), false);
});
