import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runOne, runRefresh } from "../src/refresh.js";
import { writeDoc } from "../src/store.js";
import { createEnv } from "./helpers.js";

function fixture(name) {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
}

function jsonFixture(name) {
  return JSON.parse(fixture(name));
}

async function seedIdle(env, extra = {}) {
  await writeDoc(env.DB, "meta", {
    tasks: {},
    fredCursor: 0,
    history: { index: 0, done: true },
    dirtyChart: false,
    fairCursor: 0,
    notes: {},
    ...extra,
  }, "2026-12-31T00:00:00.000Z");
}

function response(body, status = 200, type = "application/json") {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": type },
  });
}

test("Yahoo market refresh stores IWM and SPY closes for the small-cap factor", async () => {
  const env = createEnv();
  await seedIdle(env);
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("/chart/IWM")) return response(jsonFixture("yahoo_iwm_chart.json"));
    if (href.includes("/chart/SPY")) return response(jsonFixture("yahoo_spy_chart.json"));
    if (href.includes("finance/spark")) {
      const spark = jsonFixture("yahoo_iwm_spy_spark.json");
      spark.spark.result.push(
        { symbol: "^GSPC", response: spark.spark.result[0].response },
        { symbol: "^VIX", response: spark.spark.result[0].response },
        { symbol: "TLT", response: spark.spark.result[1].response },
      );
      return response(spark);
    }
    return response("unavailable", 404, "text/plain");
  };
  try {
    const outcome = await runOne(env, { now: new Date("2027-01-01T00:17:00Z") });
    assert.equal(outcome.task, "yahoo-market");
    assert.equal(outcome.status, "ok");
    const iwm = JSON.parse((await env.DB.prepare("SELECT body FROM documents WHERE id = ?").bind("bars:IWM").first()).body);
    const spy = JSON.parse((await env.DB.prepare("SELECT body FROM documents WHERE id = ?").bind("bars:SPY").first()).body);
    assert.ok(iwm.length >= 64);
    assert.ok(spy.length >= 64);
    const snapshot = JSON.parse(await env.SNAPSHOT.get("snapshot"));
    const factor = snapshot.factors.find((row) => row.id === "smallCapWeakness");
    assert.equal(factor.status, "ok");
    assert.equal(factor.source, "Yahoo Finance IWM and SPY");
    assert.equal(factor.weight, 0.05);
  } finally {
    globalThis.fetch = original;
  }
});

test("FRED CSV fills credit, claims, stress, funds, dollar, curve, and sentiment without a key", async () => {
  const cases = [
    ["BAMLH0A0HYM2", "fred_bamlh0a0hym2.csv", "creditSpread", "2026-12-30"],
    ["ICSA", "fred_icsa.csv", "initialClaims", "2026-12-26"],
    ["STLFSI4", "fred_stlfsi4.csv", "financialStress", "2026-12-25"],
    ["DFF", "fred_dff.csv", null, "2026-12-30"],
    ["DTWEXBGS", "fred_dtwexbgs.csv", null, "2026-12-24"],
    ["T10Y2Y", "fred_t10y2y.csv", "yieldCurve", "2026-12-31"],
    ["UMCSENT", "fred_umcsent.csv", "consumerSentiment", "2026-11-01"],
  ];
  for (const [seriesId, file, factorId, asOf] of cases) {
    const env = createEnv();
    const later = "2027-01-02T00:00:00.000Z";
    const tasks = {
      "yahoo-market": { nextDue: later },
      "yahoo-breadth": { nextDue: later },
      cnn: { nextDue: later },
      stocktwits: { nextDue: later },
      reddit: { nextDue: later },
      shiller: { nextDue: later },
    };
    for (const id of ["VIXCLS", "BAMLH0A0HYM2", "T10Y2Y", "DFF", "UMCSENT", "ICSA", "STLFSI4", "DTWEXBGS", "BOGZ1FL663067003Q", "BOGZ1FA653064100Q", "BOGZ1FU533064105Q"]) {
      if (id !== seriesId) tasks[`fred:${id}`] = { nextDue: later, lastSuccess: "2026-12-30T00:00:00.000Z" };
    }
    await seedIdle(env, { tasks });
    if (seriesId === "ICSA") {
      const weekly = [];
      for (let i = 0; i < 53; i += 1) {
        const date = new Date(Date.UTC(2025, 11, 6) + i * 7 * 86400000).toISOString().slice(0, 10);
        weekly.push([date, 200000]);
      }
      weekly.push(["2026-12-26", 188000]);
      await writeDoc(env.DB, "series:ICSA", weekly, "2026-12-31T00:00:00.000Z");
    }
    if (seriesId === "DFF") {
      await writeDoc(env.DB, "series:DFF", [["2026-06-01", 4.33], ["2026-12-30", 4.14]], "2026-12-31T00:00:00.000Z");
    }
    if (seriesId === "DTWEXBGS") {
      await writeDoc(env.DB, "series:DTWEXBGS", [["2026-09-20", 120], ["2026-12-24", 125.37]], "2026-12-31T00:00:00.000Z");
    }
    const original = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const href = String(url);
      if (href.includes("fredgraph.csv") && href.includes(seriesId)) return response(fixture(file), 200, "text/csv");
      if (href.includes("tbmics.csv")) return response(fixture("umich_tbmics.csv"), 200, "text/csv");
      return response("unavailable", 404, "text/plain");
    };
    try {
      const outcome = await runOne(env, { now: new Date("2027-01-01T00:17:00Z") });
      assert.equal(outcome.task, "fred", seriesId);
      assert.equal(outcome.status, "ok", `${seriesId} ${outcome.error || ""}`);
      const stored = JSON.parse((await env.DB.prepare("SELECT body FROM documents WHERE id = ?").bind(`series:${seriesId}`).first()).body);
      assert.equal(stored.at(-1)[0] >= asOf || stored.at(-1)[0] === asOf, true, seriesId);
      if (seriesId === "UMCSENT") assert.equal(stored.at(-1)[0], "2026-12-01");
      if (factorId) {
        const snapshot = JSON.parse(await env.SNAPSHOT.get("snapshot"));
        const factor = snapshot.factors.find((row) => row.id === factorId);
        assert.equal(factor.status, "ok", factorId);
        assert.equal(factor.asOf, seriesId === "UMCSENT" ? "2026-12-01" : asOf);
      }
    } finally {
      globalThis.fetch = original;
    }
  }
});

test("curve, funds, dollar, and CAPE fall back when FRED and Multpl fail", async () => {
  const env = createEnv();
  await seedIdle(env, {
    fredCursor: 2,
    tasks: {
      "yahoo-market": { nextDue: "2027-01-02T00:00:00.000Z" },
      "yahoo-breadth": { nextDue: "2027-01-02T00:00:00.000Z" },
      cnn: { nextDue: "2027-01-02T00:00:00.000Z" },
      stocktwits: { nextDue: "2027-01-02T00:00:00.000Z" },
      reddit: { nextDue: "2027-01-02T00:00:00.000Z" },
      shiller: { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:VIXCLS": { nextDue: "2027-01-02T00:00:00.000Z", lastSuccess: "2026-12-30T00:00:00.000Z" },
      "fred:BAMLH0A0HYM2": { nextDue: "2027-01-02T00:00:00.000Z", lastSuccess: "2026-12-30T00:00:00.000Z" },
    },
  });
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("fredgraph.csv") || href.includes("api.stlouisfed.org")) return response("nope", 503, "text/plain");
    if (href.includes("daily-treasury-rates.csv/2026")) return response(fixture("treasury_yield_2026.csv"), 200, "text/csv");
    if (href.includes("daily-treasury-rates.csv/2025")) return response("Date,2 Yr,10 Yr\n", 200, "text/csv");
    return response("unavailable", 404, "text/plain");
  };
  try {
    const outcome = await runOne(env, { now: new Date("2027-01-01T00:17:00Z") });
    assert.equal(outcome.task, "fred");
    assert.equal(outcome.status, "ok", outcome.error || "");
    const snapshot = JSON.parse(await env.SNAPSHOT.get("snapshot"));
    const curve = snapshot.factors.find((row) => row.id === "yieldCurve");
    assert.equal(curve.status, "ok");
    assert.equal(curve.asOf, "2026-12-31");
    assert.equal(curve.source, "US Treasury yield curve");
  } finally {
    globalThis.fetch = original;
  }

  const capeEnv = createEnv();
  await seedIdle(capeEnv, {
    tasks: {
      "yahoo-market": { nextDue: "2027-01-02T00:00:00.000Z" },
      "yahoo-breadth": { nextDue: "2027-01-02T00:00:00.000Z" },
      cnn: { nextDue: "2027-01-02T00:00:00.000Z" },
      stocktwits: { nextDue: "2027-01-02T00:00:00.000Z" },
      reddit: { nextDue: "2027-01-02T00:00:00.000Z" },
      fred: { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:VIXCLS": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:BAMLH0A0HYM2": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:T10Y2Y": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:DFF": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:UMCSENT": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:ICSA": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:STLFSI4": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:DTWEXBGS": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:BOGZ1FL663067003Q": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:BOGZ1FA653064100Q": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:BOGZ1FU533064105Q": { nextDue: "2027-01-02T00:00:00.000Z" },
    },
  });
  const capeFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("multpl.com")) return response("down", 521, "text/plain");
    if (href.includes("sp500-cape-ratio.csv")) return response(fixture("cape_eco3min.csv"), 200, "text/csv");
    return response("unavailable", 404, "text/plain");
  };
  try {
    const outcome = await runOne(capeEnv, { now: new Date("2027-01-01T00:17:00Z") });
    assert.equal(outcome.task, "shiller");
    assert.equal(outcome.status, "ok", outcome.error || "");
    const snapshot = JSON.parse(await capeEnv.SNAPSHOT.get("snapshot"));
    const cape = snapshot.factors.find((row) => row.id === "cape");
    assert.equal(cape.status, "ok");
    assert.equal(cape.asOf, "2026-12-01");
    assert.match(cape.source, /CAPE CSV/);
  } finally {
    globalThis.fetch = capeFetch;
  }
});

test("NY Fed EFFR and Yahoo dollar fill funds and dollar when FRED is down", async () => {
  for (const [seriesId, cursor] of [["DFF", 3], ["DTWEXBGS", 7]]) {
    const env = createEnv();
    const later = "2027-01-02T00:00:00.000Z";
    const tasks = {
      "yahoo-market": { nextDue: later },
      "yahoo-breadth": { nextDue: later },
      cnn: { nextDue: later },
      stocktwits: { nextDue: later },
      reddit: { nextDue: later },
      shiller: { nextDue: later },
    };
    for (const id of ["VIXCLS", "BAMLH0A0HYM2", "T10Y2Y", "DFF", "UMCSENT", "ICSA", "STLFSI4", "DTWEXBGS", "BOGZ1FL663067003Q", "BOGZ1FA653064100Q", "BOGZ1FU533064105Q"]) {
      if (id !== seriesId) tasks[`fred:${id}`] = { nextDue: later, lastSuccess: "2026-12-30T00:00:00.000Z" };
    }
    await seedIdle(env, { tasks, fredCursor: cursor });
    if (seriesId === "DFF") {
      await writeDoc(env.DB, "series:DFF", [["2026-06-01", 3.89]], "2026-12-31T00:00:00.000Z");
    } else {
      await writeDoc(env.DB, "series:DTWEXBGS", [["2026-09-20", 104]], "2026-12-31T00:00:00.000Z");
    }
    const original = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const href = String(url);
      if (href.includes("fredgraph.csv") || href.includes("api.stlouisfed.org")) return response("nope", 503, "text/plain");
      if (href.includes("effr/search.json")) return response(jsonFixture("nyfed_effr.json"));
      if (href.includes("DX-Y.NYB")) return response(jsonFixture("yahoo_dxy_chart.json"));
      return response("unavailable", 404, "text/plain");
    };
    try {
      const outcome = await runOne(env, { now: new Date("2027-01-01T00:17:00Z") });
      assert.equal(outcome.task, "fred", seriesId);
      assert.equal(outcome.status, "ok", outcome.error || seriesId);
      const snapshot = JSON.parse(await env.SNAPSHOT.get("snapshot"));
      const factor = snapshot.factors.find((row) => row.id === (seriesId === "DFF" ? "fedFunds" : "dollar"));
      assert.equal(factor.status, "ok", seriesId);
      assert.match(factor.source, seriesId === "DFF" ? /NY Fed EFFR/ : /DX-Y.NYB/);
    } finally {
      globalThis.fetch = original;
    }
  }
});

test("one refresh fills the missing and stale crisis factors", async () => {
  const env = createEnv();
  await seedIdle(env);
  await writeDoc(env.DB, "latest", {
    factors: {
      creditSpread: { status: "unavailable" },
      yieldCurve: { status: "ok", asOf: "2016-03-31" },
      initialClaims: { status: "unavailable" },
      cape: { status: "unavailable" },
      consumerSentiment: { status: "ok", asOf: "2015-01-01" },
      financialStress: { status: "unavailable" },
      social: { status: "unavailable" },
      fedFunds: { status: "unavailable" },
      dollar: { status: "unavailable" },
      vix: { status: "ok", asOf: "2027-01-01" },
      fundingStress: { status: "ok", asOf: "2027-01-01" },
      momentum: { status: "ok", asOf: "2027-01-01" },
      breadth: { status: "ok", asOf: "2027-01-01" },
      fearGreed: { status: "ok", asOf: "2027-01-01" },
      putCall: { status: "ok", asOf: "2027-01-01" },
      correlation: { status: "ok", asOf: "2027-01-01" },
      fundFlows: { status: "ok", asOf: "2027-01-01" },
      searchTrends: { status: "ok", asOf: "2027-01-01" },
      smallCapWeakness: { status: "ok", asOf: "2027-01-01" },
    },
  }, "2027-01-02T00:00:00.000Z");
  await writeDoc(env.DB, "series:T10Y2Y", [["2016-03-31", 1.05]], "2026-12-31T00:00:00.000Z");
  await writeDoc(env.DB, "series:UMCSENT", [["2015-01-01", 98.1]], "2026-12-31T00:00:00.000Z");
  const claims = [];
  for (let i = 0; i < 53; i += 1) {
    const date = new Date(Date.UTC(2025, 11, 6) + i * 7 * 86400000).toISOString().slice(0, 10);
    claims.push([date, 200000]);
  }
  await writeDoc(env.DB, "series:ICSA", claims, "2026-12-31T00:00:00.000Z");
  await writeDoc(env.DB, "series:DFF", [["2026-06-01", 4.33]], "2026-12-31T00:00:00.000Z");
  await writeDoc(env.DB, "series:DTWEXBGS", [["2026-09-20", 120]], "2026-12-31T00:00:00.000Z");

  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("BAMLH0A0HYM2")) return response(fixture("fred_bamlh0a0hym2.csv"), 200, "text/csv");
    if (href.includes("id=ICSA") || href.includes("ICSA")) return response(fixture("fred_icsa.csv"), 200, "text/csv");
    if (href.includes("STLFSI4")) return response(fixture("fred_stlfsi4.csv"), 200, "text/csv");
    if (href.includes("id=DFF") || href.includes("DFF")) return response(fixture("fred_dff.csv"), 200, "text/csv");
    if (href.includes("DTWEXBGS")) return response(fixture("fred_dtwexbgs.csv"), 200, "text/csv");
    if (href.includes("T10Y2Y")) return response(fixture("fred_t10y2y.csv"), 200, "text/csv");
    if (href.includes("UMCSENT")) return response(fixture("fred_umcsent.csv"), 200, "text/csv");
    if (href.includes("tbmics.csv")) return response(fixture("umich_tbmics.csv"), 200, "text/csv");
    if (href.includes("multpl.com")) return response("down", 521, "text/plain");
    if (href.includes("sp500-cape-ratio.csv")) return response(fixture("cape_eco3min.csv"), 200, "text/csv");
    if (href.includes("stocktwits.com")) {
      return response({
        messages: [
          { entities: { sentiment: { basic: "Bearish" } } },
          { entities: { sentiment: { basic: "Bearish" } } },
          { entities: { sentiment: { basic: "Bearish" } } },
          { entities: { sentiment: { basic: "Bullish" } } },
          { entities: { sentiment: { basic: "Bullish" } } },
        ],
      });
    }
    return response("unavailable", 404, "text/plain");
  };
  try {
    const steps = await runRefresh(env, { now: new Date("2027-01-02T00:17:00Z") });
    assert.ok(steps.length > 1);
    const snapshot = JSON.parse(await env.SNAPSHOT.get("snapshot"));
    for (const id of ["creditSpread", "yieldCurve", "initialClaims", "cape", "consumerSentiment", "financialStress", "social", "fedFunds", "dollar"]) {
      const factor = snapshot.factors.find((row) => row.id === id);
      assert.equal(factor.status, "ok", `${id} ${factor.status} ${factor.asOf || ""} ${factor.reason || ""}`);
    }
    assert.ok(snapshot.composite.coverage >= 0.48);
  } finally {
    globalThis.fetch = original;
  }
});

test("stale FMP pages are not written over a missing official series", async () => {
  const env = createEnv({ FMP_API_KEY: "fmp-test-key" });
  await seedIdle(env, {
    tasks: {
      "yahoo-market": { nextDue: "2027-01-02T00:00:00.000Z" },
      "yahoo-breadth": { nextDue: "2027-01-02T00:00:00.000Z" },
      cnn: { nextDue: "2027-01-02T00:00:00.000Z" },
      stocktwits: { nextDue: "2027-01-02T00:00:00.000Z" },
      reddit: { nextDue: "2027-01-02T00:00:00.000Z" },
      shiller: { nextDue: "2027-01-02T00:00:00.000Z" },
      fred: { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:VIXCLS": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:BAMLH0A0HYM2": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:T10Y2Y": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:DFF": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:UMCSENT": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:ICSA": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:STLFSI4": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:DTWEXBGS": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:BOGZ1FL663067003Q": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:BOGZ1FA653064100Q": { nextDue: "2027-01-02T00:00:00.000Z" },
      "fred:BOGZ1FU533064105Q": { nextDue: "2027-01-02T00:00:00.000Z" },
    },
  });
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("insider-trading")) return response([]);
    if (href.includes("treasury-rates")) return response(jsonFixture("fmp_treasury_truncated.json"));
    if (href.includes("economic-indicators")) return response(jsonFixture("fmp_umcsent_truncated.json"));
    return response("unavailable", 404, "text/plain");
  };
  try {
    const outcome = await runOne(env, { now: new Date("2027-01-01T00:17:00Z") });
    assert.equal(outcome.task, "fmp");
    const curve = await env.DB.prepare("SELECT body FROM documents WHERE id = ?").bind("series:T10Y2Y").first();
    const sentiment = await env.DB.prepare("SELECT body FROM documents WHERE id = ?").bind("series:UMCSENT").first();
    assert.equal(curve, null);
    assert.equal(sentiment, null);
  } finally {
    globalThis.fetch = original;
  }
});
