import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COUNT_LEVELS,
  answerTeach,
  buildDeck,
  checkRunningCount,
  createLesson,
  dealHand,
  handTotal,
  hiLoValue,
  levelById,
  nextLevelId,
  runningCount,
  standHand,
} from "../count21.js";
import { DEFAULT_LANG, resolveLang } from "../i18n.js";

test("Hi-Lo values match the simple counting system", () => {
  assert.equal(hiLoValue("2"), 1);
  assert.equal(hiLoValue("6"), 1);
  assert.equal(hiLoValue("7"), 0);
  assert.equal(hiLoValue("9"), 0);
  assert.equal(hiLoValue("10"), -1);
  assert.equal(hiLoValue("K"), -1);
  assert.equal(hiLoValue("A"), -1);
});

test("21 point totals treat aces as 11 or 1", () => {
  assert.equal(handTotal([{ rank: "A" }, { rank: "K" }]), 21);
  assert.equal(handTotal([{ rank: "A" }, { rank: "9" }, { rank: "5" }]), 15);
  assert.equal(handTotal([{ rank: "A" }, { rank: "A" }, { rank: "9" }]), 21);
  assert.equal(handTotal([{ rank: "Q" }, { rank: "8" }]), 18);
});

test("levels grow from a tiny set to a full deck", () => {
  assert.deepEqual(COUNT_LEVELS.map((level) => level.deckSize), [6, 12, 26, 52]);
  assert.equal(buildDeck(1, 21).length, 6);
  assert.equal(buildDeck(2, 21).length, 12);
  assert.equal(buildDeck(3, 21).length, 26);
  assert.equal(buildDeck(4, 21).length, 52);
  assert.equal(nextLevelId(1), 2);
  assert.equal(nextLevelId(4), null);
  assert.equal(levelById(3).kind, "hand");
});

test("early levels check the running count", () => {
  const lesson = createLesson(1, 21);
  const first = lesson.deck[0];
  const wrong = answerTeach(lesson, hiLoValue(first.rank) + 3);
  assert.equal(wrong.ok, false);
  const right = answerTeach(lesson, hiLoValue(first.rank));
  assert.equal(right.ok, true);
  assert.equal(lesson.count, hiLoValue(first.rank));
});

test("a 21 point hand can finish and then check the count", () => {
  const lesson = createLesson(3, 21);
  dealHand(lesson);
  assert.equal(lesson.player.length, 2);
  standHand(lesson);
  assert.equal(lesson.handOver, true);
  const checked = checkRunningCount(lesson, lesson.count);
  assert.equal(checked.ok, true);
  assert.equal(runningCount(lesson.seen), lesson.count);
});

test("language default stays Hong Kong Traditional Chinese", () => {
  assert.equal(DEFAULT_LANG, "zh-Hant");
  assert.equal(resolveLang(null), "zh-Hant");
  assert.equal(resolveLang("en"), "en");
});
