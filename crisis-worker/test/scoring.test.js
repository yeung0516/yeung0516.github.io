import assert from "node:assert/strict";
import test from "node:test";
import {
  FACTOR_META,
  WEIGHTS,
  mergeSeries,
  composite,
  flowStress,
  historicalPercentile,
  scoreBreadth,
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
  scoreVix,
  scoreYieldCurve,
  weightSum,
} from "../src/scoring.js";
import { buildChart, deriveLatest, flowReading, socialReading } from "../src/publish.js";

test("weights are unique, positive, and sum to 1", () => {
  assert.equal(weightSum(), 1);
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
