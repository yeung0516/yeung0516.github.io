import assert from "node:assert/strict";
import test from "node:test";
import { expireNewMarkets, saveSeries } from "../src/store.js";
import { createEnv } from "./helpers.js";

const NOW = "2026-12-11T12:00:00.000Z";

function insertMarket(db, row) {
  return db.prepare(`
    INSERT INTO markets (
      id, platform, native_id, title, category, status, listed_at, open_at, close_at, url,
      series_key, series_frequency, recurring_short, upstream_status, content_hash,
      catalog_generation, seen_on_events, active, first_seen_at, updated_at, recent_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'hash', 1, 0, ?, ?, ?, ?)
  `).bind(
    row.id,
    row.platform || "kalshi",
    row.id,
    row.title || "Title",
    row.category || "",
    row.status || "new",
    row.listedAt || null,
    row.openAt || null,
    row.closeAt || null,
    "https://example.com/m",
    row.seriesKey || "",
    row.seriesFrequency || "",
    row.recurringShort ? 1 : 0,
    row.active === 0 ? 0 : 1,
    row.updatedAt || NOW,
    row.updatedAt || NOW,
    row.recentAt || row.listedAt || NOW,
  ).run();
}

test("expiry still applies each retention rule in one update", async () => {
  const env = createEnv();
  await insertMarket(env.DB, {
    id: "kalshi:recur",
    status: "new",
    recurringShort: true,
    listedAt: "2026-12-10T00:00:00.000Z",
  });
  await insertMarket(env.DB, {
    id: "kalshi:fresh-recur",
    status: "new",
    recurringShort: true,
    listedAt: "2026-12-11T10:00:00.000Z",
  });
  await insertMarket(env.DB, {
    id: "kalshi:old-once",
    status: "new",
    recurringShort: false,
    listedAt: "2026-11-01T00:00:00.000Z",
  });
  await insertMarket(env.DB, {
    id: "kalshi:recent-once",
    status: "new",
    recurringShort: false,
    listedAt: "2026-12-10T00:00:00.000Z",
  });
  await insertMarket(env.DB, {
    id: "polymarket:stale",
    platform: "polymarket",
    status: "pending",
    updatedAt: "2026-12-01T00:00:00.000Z",
  });
  await insertMarket(env.DB, {
    id: "kalshi:pending",
    status: "pending",
    listedAt: "2026-11-01T00:00:00.000Z",
  });

  const bounds = {
    recurringBefore: "2026-12-10T12:00:00.000Z",
    otherBefore: "2026-11-27T12:00:00.000Z",
    pendingBefore: "2026-12-04T12:00:00.000Z",
  };
  await expireNewMarkets(env.DB, { ...bounds, expirePolymarketPending: false }, NOW);
  const keptPending = await env.DB.prepare("SELECT active FROM markets WHERE id = 'polymarket:stale'").bind().first();
  assert.equal(keptPending.active, 1);

  await expireNewMarkets(env.DB, { ...bounds, expirePolymarketPending: true }, NOW);
  const rows = await env.DB.prepare("SELECT id, active FROM markets ORDER BY id").bind().all();
  const active = Object.fromEntries(rows.results.map((row) => [row.id, row.active]));
  assert.equal(active["kalshi:recur"], 0);
  assert.equal(active["kalshi:fresh-recur"], 1);
  assert.equal(active["kalshi:old-once"], 0);
  assert.equal(active["kalshi:recent-once"], 1);
  assert.equal(active["polymarket:stale"], 0);
  assert.equal(active["kalshi:pending"], 1);
});

test("a repeat series fetch does not scan markets again", async () => {
  const env = createEnv();
  await insertMarket(env.DB, {
    id: "kalshi:KXTEST-1",
    seriesKey: "KXTEST",
    title: "Will a test happen",
    category: "",
    seriesFrequency: "",
    listedAt: NOW,
    openAt: NOW,
    closeAt: "2026-12-12T00:00:00.000Z",
  });
  const series = { ticker: "KXTEST", category: "Crypto", frequency: "fifteen_min", title: "Test" };
  await saveSeries(env.DB, series, NOW);
  const filled = await env.DB.prepare(
    "SELECT category, series_frequency, recurring_short, updated_at FROM markets WHERE id = 'kalshi:KXTEST-1'",
  ).bind().first();
  assert.equal(filled.category, "Crypto");
  assert.equal(filled.series_frequency, "fifteen_min");
  assert.equal(filled.recurring_short, 1);

  await env.DB.prepare("UPDATE markets SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = 'kalshi:KXTEST-1'").bind().run();
  const again = await saveSeries(env.DB, series, "2026-12-11T13:00:00.000Z");
  assert.equal(again, 0);
  const untouched = await env.DB.prepare("SELECT updated_at, recurring_short FROM markets WHERE id = 'kalshi:KXTEST-1'").bind().first();
  assert.equal(untouched.updated_at, "2000-01-01T00:00:00.000Z");
  assert.equal(untouched.recurring_short, 1);

  await saveSeries(env.DB, { ...series, frequency: "one_off" }, "2026-12-11T14:00:00.000Z");
  const changed = await env.DB.prepare(
    "SELECT series_frequency, recurring_short, updated_at FROM markets WHERE id = 'kalshi:KXTEST-1'",
  ).bind().first();
  assert.equal(changed.series_frequency, "one_off");
  assert.equal(changed.recurring_short, 0);
  assert.equal(changed.updated_at, "2026-12-11T14:00:00.000Z");
});
