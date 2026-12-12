import assert from "node:assert/strict";
import test from "node:test";
import { applyTranslation, billedSourceLength, chineseDate, skeletonize } from "../src/skeleton.js";

function texts(skeleton) {
  return skeleton.slots.map((slot) => slot.text);
}

test("a repeated price shares one sentence and the number is not sent", () => {
  const over = skeletonize("Full Game: Over 105.5 points scored");
  const other = skeletonize("Full Game: Over 159.5 points scored");
  assert.equal(over.template, other.template);
  assert.deepEqual(over.slots, [{ text: "105.5", translate: false }]);
  assert.equal(over.template.includes("105.5"), false);
  assert.equal(billedSourceLength(over.template) < "Full Game: Over 105.5 points scored".length, true);

  const spurs = skeletonize("Spurs (Trinity) wins");
  const philadelphia = skeletonize("Philadelphia (Marlon) wins");
  assert.equal(spurs.template, philadelphia.template);
  assert.equal(spurs.template.includes("Spurs"), false);
  assert.equal(spurs.slots.every((slot) => slot.translate), true);
  assert.deepEqual(texts(spurs), ["Spurs", "Trinity"]);
});

test("codes and names stay whole", () => {
  const tour = skeletonize("Bangladesh Tour of South Africa T20s: South Africa vs Bangladesh");
  assert.deepEqual(texts(tour), [
    "Bangladesh Tour of South Africa T20s",
    "South Africa",
    "Bangladesh",
  ]);
  assert.equal(tour.slots[0].translate, true);
  assert.equal(tour.template.includes("T20"), false);

  const credit = skeletonize("Will the 45Z clean fuel credit be extended before Jul 1, 2030?");
  assert.deepEqual(credit.slots, [
    { text: "45Z", translate: false },
    { text: "Jul 1, 2030", translate: false },
  ]);
  assert.match(credit.template, /clean fuel credit/);

  const rocket = skeletonize("Rocket League: Gentle Mates vs PWR (BO5) - RLCS Club Championship Kick-Off Playoffs");
  assert.deepEqual(rocket.slots[0], { text: "Rocket League", translate: true });
  assert.equal(rocket.slots.some((slot) => slot.text === "BO5" && slot.translate === false), true);
  assert.equal(rocket.slots.some((slot) => slot.text.includes("Kick-Off")), true);
  assert.equal(rocket.template.includes("League"), false);

  const pioneers = skeletonize("Will Pioneers win the Pioneers vs. Team Falcons Rocket League match?");
  assert.match(pioneers.template, /^Will <v0\/> win the <v1\/> vs\. <v2\/> match\?$/);
  assert.equal(pioneers.slots[2].text, "Team Falcons Rocket League");
  assert.equal(pioneers.template.includes("Team"), false);

  const doubles = skeletonize("Monastir 3 (Doubles): Alexandar Vasilev vs Yannik Kelm");
  assert.match(doubles.template, /\(Doubles\)/);
  assert.equal(doubles.slots.some((slot) => slot.text === "Doubles"), false);

  const warriors = skeletonize("Golden State Warriors (Donovan) wins");
  assert.deepEqual(texts(warriors), ["Golden State Warriors", "Donovan"]);
  assert.equal(warriors.template.includes("State"), false);
  assert.equal(warriors.slots.every((slot) => slot.translate), true);

  const kk = skeletonize("KK Vojvodina mts wins");
  assert.deepEqual(kk.slots, [{ text: "KK Vojvodina mts", translate: true }]);

  const club = skeletonize("Ferencvarosi Budapest vs. Puskas Akademia FC Felcsut");
  assert.deepEqual(texts(club), ["Ferencvarosi Budapest", "Puskas Akademia FC Felcsut"]);
  assert.equal(club.slots.some((slot) => slot.text === "FC"), false);
});

test("dates and country names stay in the sentence around them", () => {
  const fx = skeletonize("Will USD/TWD be above 33.150 at 10:00 AM ET on December 10, 2026?");
  assert.deepEqual(texts(fx), ["USD/TWD", "33.150", "10:00 AM ET", "December 10, 2026"]);
  assert.equal(fx.slots.every((slot) => slot.translate === false), true);
  assert.match(fx.template, /^Will <v0\/> be above <v1\/> at <v2\/> on <v3\/>\?$/);

  const gates = skeletonize("Will Bill Gates announce a run for President of the United States in 2028?");
  assert.deepEqual(gates.slots, [
    { text: "Bill Gates", translate: true },
    { text: "President of the United States", translate: true },
    { text: "2028", translate: false },
  ]);
  assert.match(gates.template, /^Will <v0\/> announce a run for <v1\/> in <v2\/>\?$/);

  const month = skeletonize("Core CPI YoY - December 2026");
  assert.deepEqual(month.slots, [{ text: "December 2026", translate: false }]);
  assert.match(month.template, /CPI/);

  const quarter = skeletonize("South Carolina St. wins 1Q by over 7.5 points");
  assert.deepEqual(texts(quarter), ["South Carolina St.", "1Q", "7.5"]);
  assert.equal(quarter.slots[0].translate, true);
  assert.equal(quarter.slots[1].translate, false);
  assert.equal(applyTranslation(quarter.template, texts(quarter)), "South Carolina St. wins 1Q by over 7.5 points");
});

test("ordinary sentences stay together and stat lines share a frame", () => {
  const tie = skeletonize("Game ends in a tie");
  assert.equal(tie.template, "Game ends in a tie");
  assert.deepEqual(tie.slots, []);

  const both = skeletonize("Both Teams To Score");
  assert.equal(both.template, "Both Teams To Score");
  assert.deepEqual(both.slots, []);

  const props = skeletonize("New Orleans vs Brooklyn: Pts + Reb + Ast — NOP vs BKN (Dec 10)");
  assert.match(props.template, /Pts \+ Reb \+ Ast/);
  assert.equal(props.template.includes("New Orleans"), false);
  const houston = skeletonize("Houston vs Los Angeles C: Pts + Reb + Ast — HOU vs LAC (Dec 10)");
  assert.equal(props.template, houston.template);
  assert.equal(houston.slots[1].text, "Los Angeles C");
});

test("dates are written in Chinese and a parenthetical nickname is a name", () => {
  assert.equal(chineseDate("Jul 1, 2030"), "2030年7月1日");
  assert.equal(chineseDate("December 2026"), "2026年12月");
  assert.equal(chineseDate("Dec 10, 2026"), "2026年12月10日");
  assert.equal(chineseDate("Dec 10"), "12月10日");
  assert.equal(chineseDate("3.80M"), "");
  assert.equal(chineseDate("45Z"), "");

  const speed = skeletonize("Dallas (Speed) wins");
  const chicago = skeletonize("Chicago (Speed) wins");
  assert.equal(speed.template, chicago.template);
  assert.equal(speed.template.includes("Speed"), false);
  assert.deepEqual(speed.slots[1], { text: "Speed", translate: true });

  const credit = skeletonize("Will the 45Z clean fuel credit be extended before Jul 1, 2030?");
  assert.equal(credit.slots.some((slot) => slot.text === "Jul 1, 2030" && slot.translate === false), true);
  const sales = skeletonize("Will US existing home sales for December 2026 be above 3.80M?");
  assert.equal(sales.slots.some((slot) => slot.text === "December 2026" && slot.translate === false), true);
  assert.equal(sales.template.includes("December"), false);
});
