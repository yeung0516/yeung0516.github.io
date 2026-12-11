import assert from "node:assert/strict";
import test from "node:test";
import { applyTranslation, billedSourceLength, skeletonize } from "../src/skeleton.js";

test("a repeated price or name shares one sentence pattern", () => {
  const over = skeletonize("Full Game: Over 105.5 points scored");
  const other = skeletonize("Full Game: Over 159.5 points scored");
  assert.equal(over.template, other.template);
  assert.deepEqual(over.slots, ["105.5"]);
  assert.equal(over.template.includes("105.5"), false);
  assert.equal(billedSourceLength(over.template) < "Full Game: Over 105.5 points scored".length, true);

  const spurs = skeletonize("Spurs (Trinity) wins");
  const philadelphia = skeletonize("Philadelphia (Marlon) wins");
  assert.equal(spurs.template, philadelphia.template);
  assert.equal(spurs.template.includes("Spurs"), false);
  assert.deepEqual(spurs.slots, ["Spurs", "Trinity"]);
});

test("dates, tickers, and country names stay in the right place", () => {
  const fx = skeletonize("Will USD/TWD be above 33.150 at 10:00 AM ET on December 10, 2026?");
  assert.deepEqual(fx.slots, ["USD/TWD", "33.150", "10:00 AM ET", "December 10, 2026"]);
  assert.match(fx.template, /^Will <v0\/> be above <v1\/> at <v2\/> on <v3\/>\?$/);

  const gates = skeletonize("Will Bill Gates announce a run for President of the United States in 2028?");
  assert.deepEqual(gates.slots, ["Bill Gates", "2028"]);
  assert.match(gates.template, /United States/);
  assert.equal(gates.template.includes("Bill"), false);

  const month = skeletonize("Core CPI YoY - December 2026");
  assert.deepEqual(month.slots, ["December 2026"]);
  assert.match(month.template, /CPI/);

  const quarter = skeletonize("South Carolina St. wins 1Q by over 7.5 points");
  assert.deepEqual(quarter.slots, ["South Carolina St", "1Q", "7.5"]);
  assert.equal(applyTranslation(quarter.template, quarter.slots), "South Carolina St. wins 1Q by over 7.5 points");
});

test("a plain sentence and a stat line keep the words a reader needs", () => {
  const tie = skeletonize("Game ends in a tie");
  assert.equal(tie.template, "Game ends in a tie");
  assert.deepEqual(tie.slots, []);

  const both = skeletonize("Both Teams To Score");
  assert.equal(both.template, "Both Teams To Score");

  const props = skeletonize("New Orleans vs Brooklyn: Pts + Reb + Ast — NOP vs BKN (Dec 10)");
  assert.match(props.template, /Pts \+ Reb \+ Ast/);
  assert.equal(props.template.includes("NOP"), false);
  assert.equal(props.template.includes("New Orleans"), false);
  const houston = skeletonize("Houston vs Los Angeles C: Pts + Reb + Ast — HOU vs LAC (Dec 10)");
  assert.equal(props.template, houston.template);
});
