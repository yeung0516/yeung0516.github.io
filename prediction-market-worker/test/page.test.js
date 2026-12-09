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
});

test("the page has no embedded market rows, secrets, or direct upstream calls", () => {
  assert.match(page, /const WORKER_URL = "https:\/\/prediction-markets\.yeunghy0516\.workers\.dev";/);
  assert.match(page, /Asia\/Hong_Kong/);
  assert.match(page, /localStorage/);
  assert.match(page, /prediction-market-filters-v1/);
  assert.match(page, /prediction-market-visit-week/);
  assert.match(page, /pendingDeployment/);
  assert.match(page, /Hide recurring short-horizon series/);
  assert.doesNotMatch(page, /api[_-]?key/i);
  assert.doesNotMatch(page, /REFRESH_TOKEN/);
  assert.doesNotMatch(page, /gamma-api\.polymarket\.com/);
  assert.doesNotMatch(page, /api\.elections\.kalshi\.com/);
  assert.doesNotMatch(page, /<tr>\s*<td>/i);
});
