import assert from "node:assert/strict";
import test from "node:test";
import { runCollection } from "../src/collect.js";
import { createEnv } from "./helpers.js";

const NOW = Date.parse("2026-12-09T07:00:00.000Z");

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function router(events) {
  return async (url) => {
    const href = String(url);
    if (href.includes("/markets") && href.includes("status=open")) {
      return jsonResponse({ markets: [], cursor: "" });
    }
    if (href.includes("/events?") && href.includes("kalshi")) {
      return jsonResponse({ events, cursor: "" });
    }
    if (href.includes("/markets") && href.includes("status=unopened")) {
      return jsonResponse({
        markets: events.length ? [{
          ticker: "KXBTC15M-26DEC09-T1",
          event_ticker: "KXBTC15M-26DEC09",
          status: "initialized",
          title: "Test bitcoin above 100",
          created_time: "2026-12-09T06:00:00.000Z",
          open_time: "2026-12-09T08:00:00.000Z",
          close_time: "2026-12-09T08:15:00.000Z",
        }] : [],
        cursor: "",
      });
    }
    if (href.includes("/series/")) {
      return jsonResponse({ series: { ticker: "KXBTC15M", title: "Bitcoin", category: "Crypto", frequency: "fifteen_min" } });
    }
    if (href.includes("gamma-api.polymarket.com")) return jsonResponse({ events: [] });
    return jsonResponse({ message: "unexpected" }, 404);
  };
}

const event = {
  event_ticker: "KXBTC15M-26DEC09",
  series_ticker: "KXBTC15M",
  title: "Test bitcoin 15 minute",
  category: "Crypto",
};

test("a second identical pass does not rewrite stored markets", async () => {
  const env = createEnv();
  await runCollection(env, { nowMs: NOW, fetchImpl: router([event]), sleep: async () => {} });
  await env.DB.prepare("UPDATE markets SET updated_at = '2000-01-01T00:00:00.000Z'").bind().run();
  await runCollection(env, { nowMs: NOW + 60 * 1000, fetchImpl: router([event]), sleep: async () => {} });
  const changed = await env.DB.prepare(
    "SELECT id, status, active FROM markets WHERE updated_at != '2000-01-01T00:00:00.000Z'",
  ).bind().all();
  assert.deepEqual(changed.results, []);
});

test("a finished catalog pass deactivates a pending event that disappeared", async () => {
  const env = createEnv();
  await runCollection(env, { nowMs: NOW, fetchImpl: router([event]), sleep: async () => {} });
  const stored = await env.DB.prepare("SELECT active FROM markets WHERE id = 'kalshi:KXBTC15M-26DEC09'").bind().first();
  assert.equal(stored.active, 1);
  await runCollection(env, { nowMs: NOW + 60 * 1000, fetchImpl: router([]), sleep: async () => {} });
  const after = await env.DB.prepare(
    "SELECT active, status FROM markets WHERE id = 'kalshi:KXBTC15M-26DEC09'",
  ).bind().first();
  assert.equal(after.active, 0);
  assert.equal(after.status, "pending");
});
