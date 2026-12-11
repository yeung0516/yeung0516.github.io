import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { classifyKalshiUnopenedEvent } from "../src/classify.js";
import worker from "../src/index.js";
import { resetReadBuckets } from "../src/http.js";
import { saveIdentities } from "../src/store.js";
import { createEnv } from "./helpers.js";

beforeEach(() => resetReadBuckets());

function request(path, init = {}) {
  return new Request(`https://worker.example${path}`, {
    ...init,
    headers: {
      Origin: "https://yeung0516.github.io",
      ...(init.headers || {}),
    },
  });
}

async function seed(env) {
  const row = classifyKalshiUnopenedEvent({
    event_ticker: "KXSPCXA-28FEBNPC",
    series_ticker: "KXSPCXA",
    title: "Test one-off question",
    sub_title: "fiscal year",
    category: "Financials",
  }, { frequency: "one_off", category: "Financials" });
  row.listedAt = "2026-12-09T01:03:44.000Z";
  row.openAt = "2026-12-09T15:00:00.000Z";
  row.closeAt = "2029-02-16T15:00:00.000Z";
  await saveIdentities(env.DB, [row], "2026-12-09T07:00:00.000Z", 1);
}

test("markets response uses the public shape and Hong Kong timezone label", async () => {
  const env = createEnv();
  await seed(env);
  const response = await worker.fetch(request("/v1/markets?limit=50&window=all"), env);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://yeung0516.github.io");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(body.timezone, "Asia/Hong_Kong");
  assert.equal(body.count, 1);
  assert.equal(body.nextCursor, null);
  assert.deepEqual(Object.keys(body.markets[0]).sort(), [
    "category",
    "closeAt",
    "id",
    "listedAt",
    "nativeId",
    "openAt",
    "platform",
    "recurringShort",
    "seriesFrequency",
    "seriesKey",
    "status",
    "title",
    "updatedAt",
    "upstreamStatus",
    "url",
  ]);
  assert.equal(body.markets[0].status, "pending");
  assert.equal(body.markets[0].recurringShort, false);
  assert.equal(body.markets[0].platform, "kalshi");
  assert.equal(JSON.stringify(body).includes("REFRESH_TOKEN"), false);
});

test("summary reports Polymarket pending as unavailable when none are stored", async () => {
  const env = createEnv();
  await seed(env);
  const response = await worker.fetch(request("/v1/summary"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.cadence, "*/15 * * * *");
  assert.equal(body.counts.pending, 1);
  assert.equal(body.counts.polymarketPending, 0);
  assert.equal(body.polymarketPending.available, false);
  assert.match(body.polymarketPending.note, /pendingDeployment/);
  assert.equal(body.visitors.timezone, "Asia/Hong_Kong");
  assert.equal(body.categories[0], "Financials");
});

test("rejects a foreign origin and allows localhost", async () => {
  const env = createEnv();
  const denied = await worker.fetch(new Request("https://worker.example/v1/health", {
    headers: { Origin: "https://example.com" },
  }), env);
  assert.equal(denied.status, 403);

  const local = await worker.fetch(new Request("https://worker.example/v1/health", {
    headers: { Origin: "http://localhost:8787" },
  }), env);
  assert.equal(local.status, 200);
  assert.equal(local.headers.get("access-control-allow-origin"), "http://localhost:8787");
});

test("preflight allows the GitHub Pages origin", async () => {
  const response = await worker.fetch(request("/v1/markets", { method: "OPTIONS" }), createEnv());
  assert.equal(response.status, 204);
  assert.match(response.headers.get("access-control-allow-methods"), /GET/);
  assert.match(response.headers.get("access-control-allow-methods"), /POST/);
});

test("invalid query parameters are rejected", async () => {
  const env = createEnv();
  const response = await worker.fetch(request("/v1/markets?limit=9999&sort=drop%20table"), env);
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.code, "invalid_query");
});

test("text search and category filters are parameterized", async () => {
  const env = createEnv();
  await seed(env);
  const found = await worker.fetch(request("/v1/markets?q=one-off&category=Financials&window=all"), env);
  assert.equal((await found.json()).count, 1);
  const missed = await worker.fetch(request("/v1/markets?q=%25&window=all"), env);
  assert.equal((await missed.json()).count, 0);
  const badCategory = await worker.fetch(request("/v1/markets?category=%3Cscript%3E"), env);
  assert.equal(badCategory.status, 400);
});

test("a visit increments the weekly aggregate once per network per hour", async () => {
  const env = createEnv();
  const headers = {
    Origin: "https://yeung0516.github.io",
    "CF-Connecting-IP": "203.0.113.10",
  };
  const first = await worker.fetch(new Request("https://worker.example/v1/visit", { method: "POST", headers }), env);
  const firstBody = await first.json();
  assert.equal(first.status, 200);
  assert.equal(firstBody.counted, true);
  assert.equal(firstBody.count, 1);
  assert.match(firstBody.weekStart, /^\d{4}-\d{2}-\d{2}$/);

  const second = await worker.fetch(new Request("https://worker.example/v1/visit", { method: "POST", headers }), env);
  const secondBody = await second.json();
  assert.equal(second.status, 429);
  assert.equal(secondBody.counted, false);
  assert.equal(secondBody.count, 1);

  const other = await worker.fetch(new Request("https://worker.example/v1/visit", {
    method: "POST",
    headers: { ...headers, "CF-Connecting-IP": "203.0.113.11" },
  }), env);
  assert.equal((await other.json()).count, 2);

  const stored = await env.DB.prepare("SELECT week_start, count FROM visitor_weeks").bind().all();
  assert.equal(stored.results.length, 1);
  const abuse = await env.DB.prepare("SELECT bucket FROM abuse_windows").bind().all();
  assert.equal(abuse.results.every((row) => !row.bucket.includes("203.0.113")), true);
});

test("the default window keeps the last two Hong Kong days", async () => {
  const env = createEnv();
  const recent = new Date().toISOString();
  const stale = new Date(Date.now() - 10 * 86400000).toISOString();
  const far = new Date(Date.now() + 200 * 86400000).toISOString();
  const insert = `
    INSERT INTO markets (
      id, platform, native_id, title, category, status, url,
      series_key, series_frequency, recurring_short, upstream_status, content_hash,
      catalog_generation, seen_on_events, active, first_seen_at, updated_at, recent_at,
      listed_at, open_at, close_at
    ) VALUES (?, 'kalshi', ?, ?, ?, 'new', 'https://kalshi.com/markets/a/b',
      '', '', 0, '', 'abc', 0, 1, 1, ?, ?, ?, ?, ?, ?)
  `;
  await env.DB.prepare(insert).bind("kalshi:FRESH", "FRESH", "Fresh market", "Crypto", recent, recent, recent, recent, recent, far).run();
  await env.DB.prepare(insert).bind("kalshi:STALE", "STALE", "Old market", "Sports", stale, stale, stale, stale, null, null).run();
  const body = await (await worker.fetch(request("/v1/markets"), env)).json();
  assert.equal(body.filtered, true);
  assert.equal(body.window, "2");
  assert.deepEqual(body.markets.map((row) => row.id), ["kalshi:FRESH"]);

  const hiddenSports = await (await worker.fetch(request("/v1/markets?window=all&sports=exclude"), env)).json();
  assert.deepEqual(hiddenSports.markets.map((row) => row.id), ["kalshi:FRESH"]);

  const both = await (await worker.fetch(request("/v1/markets?window=all&platform=kalshi,polymarket"), env)).json();
  assert.equal(both.count, 2);

  const shortOnly = await (await worker.fetch(request("/v1/markets?window=all&duration=under_1d"), env)).json();
  assert.equal(shortOnly.count, 0);
  const longOnly = await (await worker.fetch(request("/v1/markets?window=all&duration=over_90d,unknown"), env)).json();
  assert.equal(longOnly.count, 2);
});

test("one client cannot keep reading past the per-minute cap", async () => {
  const env = createEnv();
  for (let i = 0; i < 20; i += 1) {
    const response = await worker.fetch(request("/v1/health"), env);
    assert.equal(response.status, 200);
  }
  const blocked = await worker.fetch(request("/v1/health"), env);
  assert.equal(blocked.status, 429);
});

test("visit posts without the site origin are rejected", async () => {
  const response = await worker.fetch(new Request("https://worker.example/v1/visit", { method: "POST" }), createEnv());
  assert.equal(response.status, 403);
});

test("manual refresh requires the bearer token and does not echo it", async () => {
  const missing = await worker.fetch(new Request("https://worker.example/admin/refresh", { method: "POST" }), createEnv());
  assert.equal(missing.status, 503);

  const denied = await worker.fetch(new Request("https://worker.example/admin/refresh", {
    method: "POST",
    headers: { Authorization: "Bearer wrong-token" },
  }), createEnv({ REFRESH_TOKEN: "correct-token" }));
  assert.equal(denied.status, 401);

  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ events: [], markets: [], cursor: "" }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
  try {
    const allowed = await worker.fetch(new Request("https://worker.example/admin/refresh", {
      method: "POST",
      headers: { Authorization: "Bearer correct-token" },
    }), createEnv({ REFRESH_TOKEN: "correct-token" }));
    const body = await allowed.json();
    assert.equal(allowed.status, 200);
    assert.equal(body.ok, true);
    assert.equal(JSON.stringify(body).includes("correct-token"), false);
  } finally {
    globalThis.fetch = original;
  }
});
