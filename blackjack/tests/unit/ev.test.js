import assert from "node:assert/strict";
import { test } from "node:test";
import { freshCounts } from "../../js/engine.js";
import { BlackjackAnalyzer } from "../../js/ev.js";

function countsAfter(decks, seen) {
  const counts = freshCounts(decks);
  for (const rank of seen) counts[rank] -= 1;
  return counts;
}

function assertProbabilities(outcome) {
  const sum = outcome.win + outcome.push + outcome.lose;
  assert.ok(Math.abs(sum - 1) < 1e-8, `probabilities sum to ${sum}`);
  assert.ok(outcome.win >= -1e-12 && outcome.push >= -1e-12 && outcome.lose >= -1e-12);
  assert.ok(outcome.bust >= -1e-12 && outcome.bust <= 1 + 1e-12);
}

const analyzer = new BlackjackAnalyzer();

test("probability sums equal 100% for every legal action", () => {
  const spots = [
    { ranks: [9, 9], upRank: 5, counts: countsAfter(6, [9, 9, 5]) },
    { ranks: [5, 4], upRank: 5, counts: countsAfter(6, [5, 4, 5]) },
    { ranks: [8, 2], upRank: 3, counts: countsAfter(6, [8, 2, 3]) },
    { ranks: [7, 7], upRank: 9, counts: countsAfter(6, [7, 7, 9]) },
  ];
  for (const spot of spots) {
    const report = analyzer.analyzeDecision(spot);
    for (const action of report.legal) {
      assertProbabilities(report.actions[action]);
    }
  }
});

test("hard 20 vs 6: stand beats hit, matching 6-deck S17 EV", () => {
  const report = analyzer.analyzeDecision({
    ranks: [9, 9],
    upRank: 5,
    counts: countsAfter(6, [9, 9, 5]),
  });
  assert.equal(report.optimal, "stand");
  assert.ok(report.actions.stand.ev > report.actions.hit.ev);
  assert.ok(Math.abs(report.actions.stand.ev - 0.702826) < 1e-5);
  assert.ok(Math.abs(report.actions.hit.ev - (-0.852263)) < 1e-5);
});

test("11 vs 6: double beats hit beats stand", () => {
  const report = analyzer.analyzeDecision({
    ranks: [5, 4],
    upRank: 5,
    counts: countsAfter(6, [5, 4, 5]),
  });
  assert.equal(report.optimal, "double");
  assert.ok(report.actions.double.ev > report.actions.hit.ev);
  assert.ok(report.actions.hit.ev > report.actions.stand.ev);
});

test("hard 12 vs 4: 9+3 stands, while 10+2 is the composition-dependent hit", () => {
  const nineThree = analyzer.analyzeDecision({
    ranks: [8, 2],
    upRank: 3,
    counts: countsAfter(6, [8, 2, 3]),
  });
  assert.equal(nineThree.optimal, "stand");
  assert.ok(nineThree.actions.stand.ev > nineThree.actions.hit.ev);
  assert.ok(Math.abs(nineThree.actions.stand.ev - (-0.208039)) < 1e-5);

  const tenTwo = analyzer.analyzeDecision({
    ranks: [9, 1],
    upRank: 3,
    counts: countsAfter(6, [9, 1, 3]),
  });
  assert.ok(tenTwo.actions.hit.ev > tenTwo.actions.stand.ev);
  assert.ok(Math.abs(tenTwo.actions.stand.ev - (-0.211115)) < 1e-5);
});

test("bust probability for hard 12 equals the chance of drawing a ten", () => {
  const counts = countsAfter(6, [9, 1, 3]);
  const report = analyzer.analyzeDecision({
    ranks: [9, 1],
    upRank: 3,
    counts,
  });
  const n = counts.reduce((sum, value) => sum + value, 0);
  const expected = counts[9] / n;
  assert.ok(Math.abs(report.actions.hit.bust - expected) < 1e-12);
  assert.equal(report.actions.stand.bust, 0);
});

test("worst-case 6-deck pair 2,2 vs 2 computes quickly and stays accurate", () => {
  const started = Date.now();
  const report = analyzer.analyzeDecision({
    ranks: [1, 1],
    upRank: 1,
    counts: countsAfter(6, [1, 1, 1]),
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 2500, `2,2 vs 2 took ${elapsed}ms`);
  assert.equal(report.optimal, "split");
  for (const action of report.legal) assertProbabilities(report.actions[action]);
  assert.ok(report.actions.split.ev > report.actions.hit.ev);
});

test("finite-shoe composition changes hit EV for the same hard total", () => {
  const richTens = countsAfter(6, [8, 2, 3]);
  const poorTens = richTens.slice();
  poorTens[9] -= 16;
  poorTens[4] += 16;
  const rich = analyzer.analyzeDecision({ ranks: [8, 2], upRank: 3, counts: richTens });
  const poor = analyzer.analyzeDecision({ ranks: [8, 2], upRank: 3, counts: poorTens });
  assert.notEqual(rich.actions.hit.ev.toFixed(4), poor.actions.hit.ev.toFixed(4));
  assert.ok(poor.actions.hit.bust < rich.actions.hit.bust);
});
