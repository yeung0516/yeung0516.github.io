import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CRON } from "../src/config.js";

const page = readFileSync(new URL("../../prediction_market.html", import.meta.url), "utf8");
const migration = readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8");
const wrangler = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");

test("the cron in wrangler matches the collector budget", () => {
  assert.ok(wrangler.includes(`"${CRON}"`));
  assert.match(wrangler, /prediction-markets/);
  assert.doesNotMatch(wrangler, /REFRESH_TOKEN\s*=\s*"[^"]+"/);
});

test("the migration creates empty tables and does not seed markets", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS markets/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS visitor_weeks/);
  assert.doesNotMatch(migration, /INSERT INTO markets/i);
  assert.doesNotMatch(migration, /INSERT INTO visitor_weeks/i);
  const reduction = readFileSync(new URL("../migrations/0002_writes.sql", import.meta.url), "utf8");
  assert.match(reduction, /recent_at/);
  assert.match(reduction, /idx_markets_active_recent/);
  assert.doesNotMatch(reduction, /INSERT INTO markets/i);
  const reads = readFileSync(new URL("../migrations/0004_reads.sql", import.meta.url), "utf8");
  assert.match(reads, /idx_markets_active_new_listed/);
  assert.match(reads, /idx_markets_active_kalshi_series/);
  assert.match(reads, /idx_markets_active_pending/);
  assert.doesNotMatch(reads, /INSERT INTO markets/i);
});

test("the page has no embedded market rows, secrets, or direct upstream calls", () => {
  assert.match(page, /const WORKER_URL = "https:\/\/prediction-markets\.yeunghy0516\.workers\.dev";/);
  assert.match(page, /Asia\/Hong_Kong/);
  assert.match(page, /localStorage/);
  assert.match(page, /prediction-market-filters-v1/);
  assert.match(page, /prediction-market-visit-week/);
  assert.match(page, /lang="zh-HK"/);
  assert.match(page, /預測市場/);
  assert.match(page, /Hide recurring short-horizon series/);
  assert.match(page, /under_1d/);
  assert.match(page, /excludeSports/);
  assert.match(page, /titleZh/);
  assert.match(page, /\.tag \{ display: block;/);
  assert.match(page, /custom: "自訂"/);
  assert.doesNotMatch(page, /pendingDeployment/);
  assert.doesNotMatch(page, /Deploy notes/);
  assert.doesNotMatch(page, /api-free\.deepl\.com/);
  assert.doesNotMatch(page, /DEEPL_API_KEY/);
  assert.doesNotMatch(page, /api[_-]?key/i);
  assert.doesNotMatch(page, /REFRESH_TOKEN/);
  assert.doesNotMatch(page, /gamma-api\.polymarket\.com/);
  assert.doesNotMatch(page, /api\.elections\.kalshi\.com/);
  assert.doesNotMatch(page, /<tr>\s*<td>/i);
});
