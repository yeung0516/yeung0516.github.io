import assert from "node:assert/strict";
import test from "node:test";
import { polymarketListedSlot, runCollection } from "../src/collect.js";
import { createEnv } from "./helpers.js";

const NOW = Date.parse("2026-12-09T07:00:00.000Z");

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function router(urls) {
  return async (url) => {
    const href = String(url);
    urls.push(href);
    if (href.includes("/markets") && href.includes("status=open")) {
      return jsonResponse({
        markets: [
          {
            ticker: "KXSPCXA-28FEBNPC-3",
            event_ticker: "KXSPCXA-28FEBNPC",
            status: "active",
            title: "Test open contract",
            created_time: "2026-12-09T01:00:00.000Z",
            open_time: "2026-12-09T15:00:00.000Z",
            close_time: "2029-02-16T15:00:00.000Z",
          },
          {
            ticker: "KXMVECROSS-1-A",
            event_ticker: "KXMVECROSS-1",
            status: "active",
            title: "Test combo",
            created_time: "2026-12-09T01:00:00.000Z",
          },
          {
            ticker: "KXOLD-1-A",
            event_ticker: "KXOLD-1",
            status: "active",
            title: "Test old contract",
            created_time: "2020-01-01T00:00:00.000Z",
            open_time: "2020-01-02T00:00:00.000Z",
          },
        ],
        cursor: "",
      });
    }
    if (href.includes("/events?") && href.includes("kalshi")) {
      return jsonResponse({
        events: [{
          event_ticker: "KXBTC15M-26DEC09",
          series_ticker: "KXBTC15M",
          title: "Test bitcoin 15 minute",
          sub_title: "above strike",
          category: "Crypto",
        }],
        cursor: "",
      });
    }
    if (href.includes("/markets") && href.includes("status=unopened")) {
      const call = urls.filter((item) => item.includes("/markets") && item.includes("status=unopened")).length;
      if (call === 1) {
        return jsonResponse({
          markets: [{
            ticker: "KXBTC15M-26DEC09-T1",
            event_ticker: "KXBTC15M-26DEC09",
            status: "initialized",
            title: "Test bitcoin above 100",
            created_time: "2026-12-09T06:00:00.000Z",
            open_time: "2026-12-09T08:00:00.000Z",
            close_time: "2026-12-09T08:15:00.000Z",
          }],
          cursor: "next-market-page",
        });
      }
      return jsonResponse({ markets: [], cursor: "" });
    }
    if (href.includes("/series/")) {
      const ticker = decodeURIComponent(href.split("/series/")[1]);
      const frequency = ticker.endsWith("15M") ? "fifteen_min" : "one_off";
      return jsonResponse({
        series: { ticker, title: "Test series", category: ticker.endsWith("15M") ? "Crypto" : "Financials", frequency },
      });
    }
    if (href.includes("gamma-api.polymarket.com/events/keyset")) {
      return jsonResponse({
        events: [{
          id: "9001",
          title: "Test up or down",
          slug: "test-up-or-down",
          createdAt: "2026-12-09T06:50:00.000Z",
          startDate: "2026-12-10T00:00:00.000Z",
          endDate: "2026-12-10T00:05:00.000Z",
          closed: false,
          active: true,
          pendingDeployment: false,
          deploying: false,
          acceptingOrders: true,
          tags: [{ slug: "recurring", label: "Recurring" }, { slug: "crypto", label: "Crypto" }],
          series: [{ slug: "test-5m", recurrence: "5m" }],
          markets: [{ pendingDeployment: false, deploying: false, acceptingOrders: true }],
        }],
        next_cursor: "ignored",
      });
    }
    if (href.includes("gamma-api.polymarket.com/events")) {
      return jsonResponse([{
        id: "9002",
        title: "Test awaiting deployment",
        slug: "test-awaiting",
        createdAt: "2026-12-08T00:00:00.000Z",
        closed: false,
        active: false,
        pendingDeployment: true,
        deploying: false,
        tags: [{ slug: "politics", label: "Politics" }],
        markets: [{ pendingDeployment: true, deploying: false }],
      }]);
    }
    return jsonResponse({ message: "unexpected" }, 404);
  };
}

test("collector stores real API shapes and does not invent Polymarket pending rows", async () => {
  const env = createEnv();
  const urls = [];
  const sleeps = [];
  const result = await runCollection(env, {
    nowMs: NOW,
    fetchImpl: router(urls),
    sleep: async (ms) => sleeps.push(ms),
  });

  assert.equal(result.ok, true);
  assert.equal(result.rateLimited, false);
  assert.equal(sleeps.length, 0);
  assert.equal(urls.some((url) => url.includes("gamma-api.polymarket.com")), true);
  assert.equal(urls.some((url) => url.includes("api.elections.kalshi.com")), true);

  const rows = (await env.DB.prepare(
    "SELECT id, status, recurring_short, open_at, category, series_frequency, active FROM markets ORDER BY id",
  ).bind().all()).results;
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

  assert.equal(byId["kalshi:KXBTC15M-26DEC09"].status, "pending");
  assert.equal(byId["kalshi:KXBTC15M-26DEC09"].recurring_short, 1);
  assert.equal(byId["kalshi:KXBTC15M-26DEC09"].series_frequency, "fifteen_min");
  assert.equal(byId["kalshi:KXBTC15M-26DEC09"].open_at, "2026-12-09T08:00:00.000Z");
  assert.equal(byId["kalshi:KXBTC15M-26DEC09"].category, "Crypto");
  assert.equal(byId["kalshi:KXSPCXA-28FEBNPC"].status, "new");
  assert.equal(byId["kalshi:KXSPCXA-28FEBNPC"].recurring_short, 0);
  assert.equal(byId["kalshi:KXSPCXA-28FEBNPC"].series_frequency, "one_off");
  assert.equal(byId["polymarket:9001"].status, "new");
  assert.equal(byId["polymarket:9001"].recurring_short, 1);
  assert.equal(rows.some((row) => row.id.includes("KXMVE") || row.id.includes("KXOLD")), false);

  const pendingPoly = rows.filter((row) => row.id.startsWith("polymarket:") && row.status === "pending");
  assert.equal(pendingPoly.length, 0);
});

test("a Polymarket event with pendingDeployment true is stored as pending", async () => {
  const env = createEnv();
  const listedNow = NOW + 15 * 60 * 1000;
  assert.equal(polymarketListedSlot(listedNow), true);
  const urls = [];
  await runCollection(env, { nowMs: listedNow, fetchImpl: router(urls), sleep: async () => {} });
  const flip = await env.DB.prepare("SELECT value FROM meta WHERE key = 'polymarket_flip'").bind().first();
  assert.equal(flip, null);
  const row = await env.DB.prepare(
    "SELECT status, upstream_status FROM markets WHERE id = 'polymarket:9002'",
  ).bind().first();
  assert.equal(row.status, "pending");
  assert.equal(row.upstream_status, "pendingDeployment");
  assert.equal(urls.some((url) => url.includes("exclude_tag_id=101757")), true);
});

test("a 429 stops the rest of the run after one retry", async () => {
  const env = createEnv();
  const urls = [];
  const result = await runCollection(env, {
    nowMs: NOW,
    sleep: async () => {},
    fetchImpl: async (url) => {
      urls.push(String(url));
      return jsonResponse({ error: "too_many_requests" }, 429);
    },
  });
  assert.equal(result.rateLimited, true);
  assert.equal(urls.length, 2);
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM markets").bind().first();
  assert.equal(count.n, 0);
});

test("a second overlapping run is skipped by the lease", async () => {
  const env = createEnv();
  const expiry = NOW + 60000;
  const taken = await env.DB.prepare(`
    INSERT INTO meta (key, value) VALUES ('collect_lease', ?)
  `).bind(String(expiry)).run();
  assert.equal(taken.changes, 1);
  let calls = 0;
  const result = await runCollection(env, {
    nowMs: NOW,
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({});
    },
    sleep: async () => {},
  });
  assert.equal(result.skipped, true);
  assert.equal(calls, 0);
});
