import assert from "node:assert/strict";
import test from "node:test";
import { runOne } from "../src/refresh.js";
import { createEnv } from "./helpers.js";

test("one Yahoo refresh publishes the same snapshot every reader will see", async () => {
  const env = createEnv();
  const original = globalThis.fetch;
  const closes = Array.from({ length: 140 }, (_, index) => 5200 - index * 8);
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("symbols=XLK")) {
      return new Response(JSON.stringify({
        spark: { result: ["XLK", "XLF"].map((symbol, index) => series(symbol, closes.map((close) => close / 50 + index))) },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (href.includes("query1.finance.yahoo.com")) {
      return new Response(JSON.stringify({
        spark: {
          result: [
            series("^GSPC", closes),
            series("^VIX", closes.map(() => 32)),
            series("TLT", closes.map((_, index) => 90 - index * 0.05)),
          ],
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("unavailable", { status: 404 });
  };

  try {
    const now = new Date("2026-12-05T18:00:00Z");
    const first = await runOne(env, { now });
    assert.equal(first.task, "yahoo-market");
    assert.equal(first.status, "ok");
    let snapshot = JSON.parse(await env.SNAPSHOT.get("snapshot"));
    const vix = snapshot.factors.find((factor) => factor.id === "vix");
    assert.equal(vix.status, "ok");
    assert.equal(vix.source, "Yahoo Finance ^VIX");
    assert.ok(snapshot.composite.score > 20);
    assert.equal(snapshot.factors.find((factor) => factor.id === "cape").status, "unavailable");

    for (let step = 0; step < 8 && !(snapshot.chart.daily || []).length; step += 1) {
      await runOne(env, { now: new Date(now.getTime() + (step + 1) * 60000) });
      snapshot = JSON.parse(await env.SNAPSHOT.get("snapshot"));
    }
    assert.ok(snapshot.chart.daily.length > 100);
  } finally {
    globalThis.fetch = original;
  }
});

function series(symbol, closes) {
  const start = Date.parse("2026-12-04T21:00:00Z") / 1000 - (closes.length - 1) * 86400;
  return {
    symbol,
    response: [{
      timestamp: closes.map((_, index) => start + index * 86400),
      indicators: {
        quote: [{
          open: closes,
          high: closes.map((close) => close + 1),
          low: closes.map((close) => close - 1),
          close: closes,
        }],
      },
    }],
  };
}
