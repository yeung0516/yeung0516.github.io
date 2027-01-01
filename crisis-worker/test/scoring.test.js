import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  FACTOR_META,
  WEIGHTS,
  attributionFromReadings,
  capitalFlowZ,
  mergeSeries,
  composite,
  flowStress,
  historicalPercentile,
  scoreBreadth,
  scoreCapitalFlowZ,
  scorePlateBreadth,
  scoreCape,
  scoreClaimsRatio,
  scoreCorrelation,
  scoreCreditSpread,
  scoreDollarChange,
  scoreFearGreed,
  scoreFedChange,
  scoreFinancialStress,
  scoreFundingGap,
  scoreMarginGrowth,
  scoreMomentum,
  scorePutCall,
  scoreSmallCapWeakness,
  scoreVix,
  scoreYieldCurve,
  alignedRatioReturn,
  FITTED_WEIGHTS_2026_12_06,
  weightSum,
} from "../src/scoring.js";
import { assembleSnapshot, buildChart, deriveLatest, flowReading, socialReading } from "../src/publish.js";

test("weights are unique, positive, and sum to 1", () => {
  assert.equal(weightSum(), 1);
  assert.equal(Object.hasOwn(WEIGHTS, "capitalFlow"), false);
  assert.equal(Object.hasOwn(WEIGHTS, "shortInterest"), false);
  const artifact = JSON.parse(readFileSync(new URL("../research/weights.json", import.meta.url), "utf8"));
  assert.deepEqual(FITTED_WEIGHTS_2026_12_06, artifact.weights);
  assert.equal(WEIGHTS.smallCapWeakness, 0.05);
  for (const [id, fitted] of Object.entries(FITTED_WEIGHTS_2026_12_06)) {
    assert.equal(WEIGHTS[id], Math.round(fitted * 0.95 * 1e6) / 1e6);
  }
  assert.equal(FACTOR_META.length, Object.keys(WEIGHTS).length);
  for (const factor of FACTOR_META) {
    assert.equal(factor.weight, WEIGHTS[factor.id]);
    assert.ok(factor.weight > 0);
    assert.ok(factor.formula);
    assert.ok(factor.why);
    assert.ok(factor.citation);
  }
});

test("component scores follow the documented anchors", () => {
  assert.equal(scoreVix(15), 0);
  assert.equal(scoreVix(50), 100);
  assert.equal(scoreCreditSpread(3), 0);
  assert.equal(scoreCreditSpread(10), 100);
  assert.equal(scoreYieldCurve(0.4), 0);
  assert.equal(scoreYieldCurve(-2), 100);
  assert.equal(scoreFundingGap(5, 5, 5), 0);
  assert.equal(scoreFundingGap(5, 5.25, 5.25), 100);
  assert.equal(scoreMomentum(8), 0);
  assert.equal(scoreMomentum(-50), 100);
  assert.equal(scoreBreadth(50), 0);
  assert.equal(scoreBreadth(0), 100);
  assert.equal(scoreFearGreed(100), 0);
  assert.equal(scoreFearGreed(0), 100);
  assert.equal(scorePutCall(0.7), 0);
  assert.equal(scorePutCall(2), 100);
  assert.equal(scoreCape(20), 0);
  assert.equal(scoreCape(45), 100);
  assert.equal(scoreFinancialStress(-1), 0);
  assert.equal(scoreFinancialStress(2), 100);
  assert.equal(scoreCorrelation(0.3), 0);
  assert.equal(scoreCorrelation(0.9), 100);
  assert.equal(scoreFedChange(5), 100);
  assert.equal(scoreDollarChange(-3), 0);
  assert.equal(scoreDollarChange(8), 100);
  assert.equal(scoreSmallCapWeakness(4), 0);
  assert.equal(scoreSmallCapWeakness(-10), 100);
  assert.equal(scoreSmallCapWeakness(-3), 30);
  assert.equal(scoreClaimsRatio(150, 100), 100);
  assert.equal(scoreMarginGrowth(-10), 0);
  assert.equal(scoreMarginGrowth(40), 100);
});

test("composite drops missing factors instead of treating them as calm", () => {
  const partial = composite([
    { status: "ok", weight: 0.5, score: 80 },
    { status: "unavailable", weight: 0.5, score: 0 },
  ]);
  assert.equal(partial.score, 80);
  assert.equal(partial.coverage, 0.5);

  const empty = composite([{ status: "unavailable", weight: 1, score: 0 }]);
  assert.equal(empty.score, null);
});

test("plate breadth averages rising and moving-average parts and stays on 0-100", () => {
  assert.equal(scorePlateBreadth({ totalStock: 0, riseCount: 1, aboveMa200: 1 }), null);
  assert.equal(scorePlateBreadth({ riseCount: 100, totalStock: 500, aboveMa200: 200 }), 55);
  const recent = JSON.parse(readFileSync(new URL("./fixtures/recent_weeks.json", import.meta.url), "utf8"));
  for (const row of recent) {
    const score = scorePlateBreadth({
      riseCount: row.pct_rising,
      totalStock: 100,
      aboveMa200: row.pct_above_ma200,
    });
    assert.ok(score >= 0 && score <= 100);
    assert.ok(Math.abs(score - row.s_breadthAlt) < 1e-6);
  }
});

test("capital-flow z clamps outflow stress to 0-100", () => {
  assert.equal(scoreCapitalFlowZ(-4), 0);
  assert.equal(scoreCapitalFlowZ(0), 0);
  assert.equal(scoreCapitalFlowZ(2), 100);
  assert.equal(scoreCapitalFlowZ(50), 100);
  const z = capitalFlowZ(-1e9, [0, 0, 0, 0, 0, 0, 0, 1e8]);
  assert.ok(z > 0);
  assert.equal(scoreCapitalFlowZ(z), 100);
  assert.equal(scoreCapitalFlowZ(Number.NaN), null);
});

test("attribution shares of ok factors sum to 1", () => {
  const { attribution } = {
    attribution: attributionFromReadings([
      { id: "vix", status: "ok", score: 50, weight: WEIGHTS.vix },
      { id: "dollar", status: "ok", score: 20, weight: WEIGHTS.dollar },
      { id: "social", status: "unavailable", score: null, weight: WEIGHTS.social },
    ]),
  };
  assert.equal(attribution.length, 2);
  const share = attribution.reduce((sum, row) => sum + row.share, 0);
  assert.ok(Math.abs(share - 1) < 1e-9);
  assert.ok(Math.abs(attribution[0].contribution - attribution[0].score * attribution[0].weight) < 1e-9);
});

test("snapshot attribution matches the renormalized composite inputs", () => {
  const snapshot = assembleSnapshot({
    latest: {
      factors: {
        vix: { status: "ok", score: 40, asOf: "2026-12-05", source: "FRED VIXCLS", value: 29, valueLabel: "29" },
        dollar: { status: "ok", score: 10, asOf: "2026-12-05", source: "FRED DTWEXBGS", value: 1, valueLabel: "+1%" },
      },
    },
    chart: { daily: [], weekly: [] },
    meta: { tasks: {}, notes: {} },
    env: {},
    nowIso: "2026-12-05T00:00:00.000Z",
  });
  assert.deepEqual(snapshot.attribution.map((row) => row.id), ["vix", "dollar"]);
  const share = snapshot.attribution.reduce((sum, row) => sum + row.share, 0);
  assert.ok(Math.abs(share - 1) < 1e-9);
  assert.equal(snapshot.composite.score, composite(snapshot.attribution.map((row) => ({
    status: "ok",
    score: row.score,
    weight: row.weight,
  }))).score);
});

test("flow stress rises when the latest print is a deep outflow", () => {
  const history = Array.from({ length: 12 }, (_, index) => [`2020-${String(index + 1).padStart(2, "0")}-01`, 20 + (index % 3)]);
  const calm = history.map((point) => [...point]);
  calm[calm.length - 1] = ["2024-01-01", 21];
  assert.ok(flowStress(calm) < 40);

  const selling = history.map((point) => [...point]);
  selling[selling.length - 1] = ["2024-01-01", -80];
  assert.ok(flowStress(selling) > 80);
});

test("margin percentile uses the series itself", () => {
  const points = Array.from({ length: 10 }, (_, index) => [`201${index}-01-01`, index + 1]);
  assert.equal(historicalPercentile(points), 100);
});

test("chart score is higher in a selloff than in a calm market", () => {
  const calmBars = Array.from({ length: 160 }, (_, index) => bar(index, 4000));
  const crashBars = Array.from({ length: 160 }, (_, index) => bar(index, 5000 - index * 15));
  const calm = buildChart({
    bars: calmBars,
    vix: calmBars.map((point) => [point.date, 14]),
  });
  const crash = buildChart({
    bars: crashBars,
    vix: crashBars.map((point) => [point.date, 40]),
  });
  assert.ok(crash.daily.at(-1).score > calm.daily.at(-1).score);
  assert.ok(crash.daily.at(-1).score > 40);
});

test("current readings use the freshest VIX and exclude a fake CAPE", () => {
  const latest = deriveLatest({
    bars: [],
    tlt: [],
    series: {
      VIXCLS: [["2026-12-01", 18]],
      VIX_YAHOO: [["2026-12-04", 28]],
    },
    social: null,
    flows: {},
  }, "2026-12-05T00:00:00Z");
  assert.equal(latest.factors.vix.source, "Yahoo Finance ^VIX");
  assert.equal(latest.factors.vix.value, 28);
  assert.equal(latest.factors.cape, undefined);
});

test("breadth prefers plate constituents and keeps the sector fallback", () => {
  const plate = deriveLatest({
    bars: [],
    tlt: [],
    series: {},
    breadth: { percentUp: 0, asOf: "2026-12-05", up: 0, counted: 11 },
    plate: { asOf: "2026-12-05", totalStock: 500, riseCount: 100, aboveMa200: 200, pctRising: 20, pctAboveMa200: 40 },
  }, "2026-12-05T00:00:00.000Z");
  assert.equal(plate.factors.breadth.source, "market-data");
  assert.equal(plate.factors.breadth.score, 55);

  const sectors = deriveLatest({
    bars: [],
    tlt: [],
    series: {},
    breadth: { percentUp: 25, asOf: "2026-12-05", up: 3, counted: 11 },
  }, "2026-12-05T00:00:00.000Z");
  assert.equal(sectors.factors.breadth.source, "Yahoo Finance sector ETFs");
  assert.equal(sectors.factors.breadth.score, scoreBreadth(25));
});

test("capital flow joins fund flows and raises the score on an outflow", () => {
  const points = Array.from({ length: 12 }, (_, index) => [`2026-11-${String(index + 1).padStart(2, "0")}`, 20 + (index % 3)]);
  points[11] = ["2026-11-12", -80];
  const reading = flowReading({}, { CAPITAL_FLOW: points }, "2026-11-12T00:00:00.000Z");
  assert.ok(reading.score > 80);
  assert.equal(reading.source, "market-data");
  assert.equal(reading.score <= 100, true);
});

test("fund-flow score can stand on insider selling when FRED flows are absent", () => {
  const reading = flowReading({ insiderScore: 80, insiderAsOf: "2026-12-04" }, {}, "2026-12-05T00:00:00.000Z");
  assert.equal(reading.score, 80);
  assert.equal(reading.asOf, "2026-12-04");
  assert.match(reading.source, /FMP insider/);
});

test("expired social and flow components are left out before averaging", () => {
  const social = socialReading({
    stocktwitsScore: 10,
    stocktwitsAsOf: "2026-12-05",
    redditScore: 90,
    redditAsOf: "2026-11-01",
  }, "2026-12-05T00:00:00.000Z");
  assert.equal(social.score, 10);
  assert.equal(social.asOf, "2026-12-05");

  const margin = [
    ["2024-09-01", 80],
    ["2025-03-01", 90],
    ["2025-09-01", 100],
    ["2026-03-01", 120],
    ["2026-09-01", 180],
  ];
  const flows = flowReading({
    insiderScore: 90,
    insiderAsOf: "2026-01-01",
  }, { BOGZ1FL663067003Q: margin }, "2026-12-05T00:00:00.000Z");
  assert.equal(flows.asOf, margin.at(-1)[0]);
  assert.equal(flows.details.parts.some((part) => part.name.includes("insider")), false);
});

test("small-cap weakness uses the 63-session IWM/SPY ratio and omits a short history", () => {
  const spy = Array.from({ length: 70 }, (_, index) => bar(index, 100));
  const iwm = Array.from({ length: 70 }, (_, index) => bar(index, index < 10 ? 100 : 90));
  const relative = alignedRatioReturn(iwm, spy, 63);
  assert.ok(relative.percent < -9);
  const latest = deriveLatest({
    bars: [],
    tlt: [],
    iwm,
    spy,
    series: {},
  }, "2026-12-05T00:00:00Z");
  assert.equal(latest.factors.smallCapWeakness.source, "Yahoo Finance IWM and SPY");
  assert.ok(Math.abs(latest.factors.smallCapWeakness.score - 100) < 1e-9);

  const missing = deriveLatest({
    bars: [],
    tlt: [],
    iwm: iwm.slice(0, 10),
    spy,
    series: {},
  }, "2026-12-05T00:00:00Z");
  assert.equal(missing.factors.smallCapWeakness, undefined);
});

test("VIX history keeps a newer fallback after a longer FRED series", () => {
  const merged = mergeSeries([
    [["2026-12-01", 18], ["2026-12-02", 19]],
    [["2026-12-02", 30], ["2026-12-04", 28]],
    [["2026-12-03", 40]],
  ]);
  assert.deepEqual(merged.map((point) => point[1]), [18, 19, 40, 28]);
});

function iso(index) {
  const date = new Date(Date.UTC(2025, 0, 1) + index * 86400000);
  return date.toISOString().slice(0, 10);
}

function bar(index, close) {
  return { date: iso(index), open: close, high: close + 1, low: close - 1, close };
}
