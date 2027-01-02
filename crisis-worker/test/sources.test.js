import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { scorePosts, scoreStocktwits, scoreText } from "../src/sentiment.js";
import {
  parseCnn,
  parseCapeCsv,
  parseFredCsv,
  parseOfrFsi,
  parseFredObservations,
  parseFunding,
  parseNyFedEffr,
  parseTreasuryYieldCsv,
  parseUmichCsv,
  parseInsiderTrades,
  parseMultplCape,
  parseStocktwits,
  parseTreasurySpreads,
  parseYahooChart,
  parseYahooSpark,
} from "../src/sources.js";

test("lexicon scores whole words and ignores unlabeled noise", () => {
  assert.deepEqual(scoreText("This is a market crash and a recession."), { bear: 2, bull: 0 });
  assert.deepEqual(scoreText("The strip mall saw a bullish breakout."), { bear: 0, bull: 2 });
  assert.equal(scoreStocktwits({ bull: 2, bear: 1 }), null);
  assert.equal(scoreStocktwits({ bull: 1, bear: 4 }), 80);
  assert.equal(scorePosts(["hello", "another note"]), null);
  assert.equal(scorePosts(["crash", "recession", "panic"]).score, 100);
});

test("parsers keep the fields the score needs", () => {
  const yahoo = parseYahooChart({
    chart: {
      result: [{
        meta: { symbol: "^GSPC" },
        timestamp: [1700000000, 1700086400],
        indicators: { quote: [{ open: [1, 2], high: [2, 3], low: [1, 1], close: [1.5, null] }] },
      }],
    },
  });
  assert.equal(yahoo.bars.length, 1);
  assert.equal(yahoo.bars[0].close, 1.5);

  const spark = parseYahooSpark({
    spark: { result: [{ symbol: "XLK", response: [{ timestamp: [1700000000], indicators: { quote: [{ close: [10], open: [9], high: [11], low: [8] }] } }] }] },
  });
  assert.equal(spark.XLK[0].close, 10);

  assert.deepEqual(parseFredObservations({
    observations: [{ date: "2026-01-02", value: "." }, { date: "2026-01-03", value: "12.5" }],
  }), [["2026-01-03", 12.5]]);

  const cnn = parseCnn({
    fear_and_greed: { score: 40, rating: "fear", timestamp: "2026-12-04T00:00:00+00:00" },
    fear_and_greed_historical: { data: [{ x: Date.parse("2026-12-04T00:00:00Z"), y: 40 }] },
    put_call_options: { data: [{ x: Date.parse("2026-12-04T00:00:00Z"), y: 0.9 }] },
    market_volatility_vix: { data: [{ x: Date.parse("2026-12-04T00:00:00Z"), y: 21 }] },
  });
  assert.equal(cnn.fearGreed, 40);
  assert.equal(cnn.putCall, 0.9);
  assert.equal(cnn.history.vix[0][1], 21);

  assert.deepEqual(parseStocktwits({
    messages: [
      { entities: { sentiment: { basic: "Bullish" } } },
      { entities: { sentiment: null } },
      { entities: { sentiment: { basic: "Bearish" } } },
    ],
  }), { bull: 1, bear: 1, unlabeled: 1, sampled: 3 });

  assert.deepEqual(parseFunding({
    results: [
      { date: "2026-12-04", effective_fed_funds_rate: 4, secured_overnight_financing_rate: 4.1, overnight_bank_funding_rate: 4.2 },
      { date: "2026-12-05", effective_fed_funds_rate: null, secured_overnight_financing_rate: "", overnight_bank_funding_rate: null },
    ],
  }).map((row) => row.date), ["2026-12-04"]);
  assert.equal(parseCnn({ fear_and_greed: { score: null } }).fearGreed, null);

  assert.deepEqual(parseTreasurySpreads([{ date: "2026-12-04", year10: 4.2, year2: 4.6 }]), [["2026-12-04", -0.4]]);
  assert.deepEqual(parseInsiderTrades([
    { transactionType: "P-Purchase" },
    { transactionType: "S-Sale" },
    { transactionType: "A-Award" },
  ]), { buys: 1, sells: 1, sampled: 3 });
  assert.equal(parseMultplCape('<td>Current</td><td>39.50</td>'), 39.5);

  const fredCsv = readFileSync(new URL("./fixtures/fred_t10y2y.csv", import.meta.url), "utf8");
  const curve = parseFredCsv(fredCsv);
  assert.equal(curve.at(-1)[0], "2026-12-31");
  assert.equal(curve.at(-1)[1], 0.23);
  assert.equal(curve.some((point) => point[0] === "2026-12-25"), false);

  const treasury = parseTreasuryYieldCsv(readFileSync(new URL("./fixtures/treasury_yield_2026.csv", import.meta.url), "utf8"));
  assert.equal(treasury.at(-1)[0], "2026-12-31");
  assert.equal(treasury.at(-1)[1], 0.23);

  const umich = parseUmichCsv(readFileSync(new URL("./fixtures/umich_tbmics.csv", import.meta.url), "utf8"));
  assert.deepEqual(umich.at(-1), ["2026-12-01", 56.4]);

  const cape = parseCapeCsv(readFileSync(new URL("./fixtures/cape_eco3min.csv", import.meta.url), "utf8"));
  assert.equal(cape.at(-1)[0], "2026-12-01");
  assert.ok(Math.abs(cape.at(-1)[1] - 38.33) < 0.01);

  const effr = parseNyFedEffr(JSON.parse(readFileSync(new URL("./fixtures/nyfed_effr.json", import.meta.url), "utf8")));
  assert.equal(effr.at(-1)[0], "2026-12-30");
  assert.equal(effr.at(-1)[1], 4.14);

  assert.deepEqual(parseOfrFsi("Date,OFR FSI\n2026-12-29,-2.377\n2026-12-30,-2.146\n").at(-1), ["2026-12-30", -2.146]);

  const iwm = parseYahooChart(JSON.parse(readFileSync(new URL("./fixtures/yahoo_iwm_chart.json", import.meta.url), "utf8")));
  assert.ok(iwm.bars.length >= 64);
  assert.ok(iwm.bars.at(-1).close > 0);
});
