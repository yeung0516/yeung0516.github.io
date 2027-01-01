import assert from "node:assert/strict";
import test from "node:test";
import { runCollection } from "../src/collect.js";
import { alreadyExpiredNew, applyDropped, expireNewMarkets, saveIdentities, saveTimes } from "../src/store.js";
import { createEnv } from "./helpers.js";

const NOW = Date.parse("2026-12-09T07:00:00.000Z");
const NOW_ISO = "2026-12-09T07:00:00.000Z";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function identityRow(id, extra = {}) {
  return {
    id,
    platform: extra.platform || "kalshi",
    nativeId: id.split(":")[1],
    title: extra.title || "Budget market",
    category: extra.category || "",
    status: extra.status || "pending",
    listedAt: extra.listedAt || NOW_ISO,
    openAt: extra.openAt || NOW_ISO,
    closeAt: extra.closeAt || "2026-12-20T00:00:00.000Z",
    url: "https://kalshi.com/markets/example",
    seriesKey: extra.seriesKey || "KXBUDGET",
    seriesFrequency: extra.seriesFrequency || "",
    recurringShort: Boolean(extra.recurringShort),
    upstreamStatus: extra.upstreamStatus || "unopened",
    seenOnEvents: extra.seenOnEvents ?? 1,
  };
}

test("a collection run looks up series tickers and does not scan series_meta", async () => {
  const env = createEnv();
  for (let i = 0; i < 30; i += 1) {
    await env.DB.prepare(`
      INSERT INTO series_meta (platform, ticker, category, frequency, title, fetched_at)
      VALUES ('kalshi', ?, 'Crypto', 'fifteen_min', 'Series', ?)
    `).bind(`KXOTHER${i}`, NOW_ISO).run();
  }
  await env.DB.prepare(`
    INSERT INTO series_meta (platform, ticker, category, frequency, title, fetched_at)
    VALUES ('kalshi', 'KXBTC15M', 'Crypto', 'fifteen_min', 'Bitcoin', ?)
  `).bind(NOW_ISO).run();

  const scans = [];
  const orig = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    if (/FROM series_meta/i.test(sql)) scans.push(sql.replace(/\s+/g, " ").trim());
    return orig(sql);
  };

  await runCollection(env, {
    nowMs: NOW,
    sleep: async () => {},
    fetchImpl: async (url) => {
      const href = String(url);
      if (href.includes("/markets") && href.includes("status=open")) {
        return jsonResponse({ markets: [], cursor: "" });
      }
      if (href.includes("/events?") && href.includes("kalshi")) {
        return jsonResponse({
          events: [{
            event_ticker: "KXBTC15M-26DEC09",
            series_ticker: "KXBTC15M",
            title: "Test bitcoin 15 minute",
            category: "",
          }],
          cursor: "",
        });
      }
      if (href.includes("/markets") && href.includes("status=unopened")) {
        return jsonResponse({ markets: [], cursor: "" });
      }
      if (href.includes("/series/")) {
        return jsonResponse({ series: { ticker: "KXBTC15M", title: "Bitcoin", category: "Crypto", frequency: "fifteen_min" } });
      }
      if (href.includes("gamma-api.polymarket.com")) return jsonResponse({ events: [] });
      return jsonResponse({ message: "unexpected" }, 404);
    },
  });

  assert.equal(scans.some((sql) => /WHERE platform = 'kalshi'\s*$/.test(sql) || sql === "SELECT ticker, category, frequency, title FROM series_meta WHERE platform = 'kalshi'"), false);
  assert.equal(scans.some((sql) => /ticker IN \(/.test(sql)), true);
  const stored = await env.DB.prepare(
    "SELECT category, series_frequency, recurring_short FROM markets WHERE id = 'kalshi:KXBTC15M-26DEC09'",
  ).bind().first();
  assert.equal(stored.category, "Crypto");
  assert.equal(stored.series_frequency, "fifteen_min");
  assert.equal(stored.recurring_short, 1);
});

test("a repeated series ticker is read once per run", async () => {
  const env = createEnv();
  await env.DB.prepare(`
    INSERT INTO series_meta (platform, ticker, category, frequency, title, fetched_at)
    VALUES ('kalshi', 'KXBTC15M', 'Crypto', 'fifteen_min', 'Bitcoin', ?)
  `).bind(NOW_ISO).run();
  let lookups = 0;
  const orig = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    if (/FROM series_meta/i.test(sql) && /ticker IN/.test(sql)) lookups += 1;
    return orig(sql);
  };
  const market = {
    ticker: "KXBTC15M-26DEC09-T1",
    event_ticker: "KXBTC15M-26DEC09",
    status: "initialized",
    title: "Test bitcoin above 100",
    created_time: "2026-12-09T06:00:00.000Z",
    open_time: "2026-12-09T08:00:00.000Z",
    close_time: "2026-12-09T08:15:00.000Z",
  };
  await runCollection(env, {
    nowMs: NOW,
    sleep: async () => {},
    fetchImpl: async (url) => {
      const href = String(url);
      if (href.includes("status=open")) return jsonResponse({ markets: [], cursor: "" });
      if (href.includes("/events?") && href.includes("kalshi")) {
        return jsonResponse({
          events: [{ event_ticker: "KXBTC15M-26DEC09", series_ticker: "KXBTC15M", title: "Test bitcoin 15 minute", category: "Crypto" }],
          cursor: "",
        });
      }
      if (href.includes("status=unopened")) return jsonResponse({ markets: [market], cursor: "" });
      if (href.includes("/series/")) {
        return jsonResponse({ series: { ticker: "KXBTC15M", category: "Crypto", frequency: "fifteen_min", title: "Bitcoin" } });
      }
      if (href.includes("polymarket")) return jsonResponse({ events: [] });
      return jsonResponse({}, 404);
    },
  });
  assert.equal(lookups, 1);
});

test("applyDropped writes nothing when the stored row already matches", async () => {
  const env = createEnv();
  const row = identityRow("kalshi:DROP-1", { status: "pending", upstreamStatus: "unopened" });
  await saveIdentities(env.DB, [row], NOW_ISO, 1);
  const dropped = { ...row, active: 0 };
  await applyDropped(env.DB, [dropped], NOW_ISO);
  const first = await env.DB.prepare("SELECT active, status, updated_at FROM markets WHERE id = 'kalshi:DROP-1'").bind().first();
  assert.equal(first.active, 0);
  await env.DB.prepare("UPDATE markets SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = 'kalshi:DROP-1'").bind().run();
  await applyDropped(env.DB, [dropped], "2026-12-09T08:00:00.000Z");
  const second = await env.DB.prepare("SELECT active, updated_at FROM markets WHERE id = 'kalshi:DROP-1'").bind().first();
  assert.equal(second.active, 0);
  assert.equal(second.updated_at, "2000-01-01T00:00:00.000Z");
});

test("a new row already past retention is not inserted, and a pending row still is", async () => {
  const env = createEnv();
  const expiredRecurring = identityRow("kalshi:OLD-RECUR", {
    status: "new",
    listedAt: "2026-12-07T07:00:00.000Z",
    recurringShort: true,
    seriesFrequency: "fifteen_min",
    category: "Crypto",
    seenOnEvents: 0,
    upstreamStatus: "active",
  });
  const expiredOnce = identityRow("kalshi:OLD-ONCE", {
    status: "new",
    listedAt: "2026-11-20T07:00:00.000Z",
    recurringShort: false,
    seriesFrequency: "one_off",
    category: "Financials",
    seenOnEvents: 0,
    upstreamStatus: "active",
  });
  const pendingOld = identityRow("kalshi:OLD-PENDING", {
    status: "pending",
    listedAt: "2026-11-01T07:00:00.000Z",
    recurringShort: true,
    seriesFrequency: "fifteen_min",
    category: "Crypto",
  });
  const fresh = identityRow("kalshi:FRESH-NEW", {
    status: "new",
    listedAt: "2026-12-09T06:00:00.000Z",
    recurringShort: true,
    seriesFrequency: "fifteen_min",
    category: "Crypto",
    seenOnEvents: 0,
    upstreamStatus: "active",
  });

  assert.equal(alreadyExpiredNew(expiredRecurring, NOW_ISO), true);
  assert.equal(alreadyExpiredNew(expiredOnce, NOW_ISO), true);
  assert.equal(alreadyExpiredNew(pendingOld, NOW_ISO), false);
  assert.equal(alreadyExpiredNew(fresh, NOW_ISO), false);

  await saveTimes(env.DB, [expiredRecurring, expiredOnce, fresh], NOW_ISO);
  await saveIdentities(env.DB, [pendingOld], NOW_ISO, 1);
  const rows = await env.DB.prepare("SELECT id FROM markets ORDER BY id").bind().all();
  assert.deepEqual(rows.results.map((row) => row.id), ["kalshi:FRESH-NEW", "kalshi:OLD-PENDING"]);
});

test("an existing active row that has crossed retention can still be expired", async () => {
  const env = createEnv();
  const fresh = identityRow("kalshi:AGING", {
    status: "new",
    listedAt: "2026-12-09T06:00:00.000Z",
    recurringShort: true,
    seriesFrequency: "fifteen_min",
    category: "Crypto",
    seenOnEvents: 0,
    upstreamStatus: "active",
  });
  await saveTimes(env.DB, [fresh], NOW_ISO);
  const later = identityRow("kalshi:AGING", {
    status: "new",
    listedAt: "2026-12-09T06:00:00.000Z",
    recurringShort: true,
    seriesFrequency: "fifteen_min",
    category: "Crypto",
    title: "Budget market renamed",
    seenOnEvents: 0,
    upstreamStatus: "active",
  });
  await saveTimes(env.DB, [later], "2026-12-11T07:00:00.000Z");
  await expireNewMarkets(env.DB, {
    recurringBefore: "2026-12-10T07:00:00.000Z",
    otherBefore: "2026-11-27T07:00:00.000Z",
    pendingBefore: "2026-12-04T07:00:00.000Z",
    expirePolymarketPending: false,
  }, "2026-12-11T07:00:00.000Z");
  const stored = await env.DB.prepare("SELECT title, active FROM markets WHERE id = 'kalshi:AGING'").bind().first();
  assert.equal(stored.title, "Budget market");
  assert.equal(stored.active, 0);
});
