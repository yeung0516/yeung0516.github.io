import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COUNT_LEVELS,
  answerTeach,
  buildDeck,
  checkRunningCount,
  choiceSeed,
  countChoices,
  createLesson,
  currentCard,
  dealHand,
  displayedRunningCount,
  handTotal,
  hiLoValue,
  hitHand,
  levelById,
  levelComplete,
  nextLevelId,
  oddsHintReady,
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

test("the running count stays hidden while the player is asked for it", () => {
  const teach = createLesson(1, 21);
  const first = currentCard(teach);
  assert.equal(displayedRunningCount(teach), String(teach.count));
  answerTeach(teach, hiLoValue(first.rank));
  assert.equal(displayedRunningCount(teach), String(teach.count));
  assert.equal(teach.seen.includes(currentCard(teach)), false);

  const countLesson = createLesson(2, 21);
  const expected = countLesson.count + hiLoValue(currentCard(countLesson).rank);
  assert.equal(displayedRunningCount(countLesson), "?");
  assert.notEqual(displayedRunningCount(countLesson), String(expected));

  const hand = createLesson(3, 21);
  dealHand(hand);
  standHand(hand);
  assert.equal(hand.awaitingCount, true);
  assert.equal(displayedRunningCount(hand), "?");
  checkRunningCount(hand, hand.count);
  assert.equal(displayedRunningCount(hand), String(hand.count));
});

test("count choices are not locked to the middle button", () => {
  const positions = new Set();
  for (let expected = -6; expected <= 6; expected += 1) {
    for (let seed = 1; seed <= 24; seed += 1) {
      const options = countChoices(expected, seed);
      assert.deepEqual([...options].sort((a, b) => a - b), [expected - 1, expected, expected + 1]);
      positions.add(options.indexOf(expected));
    }
  }
  assert.equal(positions.has(0), true);
  assert.equal(positions.has(1), true);
  assert.equal(positions.has(2), true);

  const lesson = createLesson(2, 21);
  const expected = lesson.count + hiLoValue(currentCard(lesson).rank);
  const firstOrder = countChoices(expected, choiceSeed(lesson, expected));
  const later = countChoices(expected + 1, choiceSeed({ ...lesson, index: lesson.index + 3 }, expected + 1));
  assert.equal(firstOrder.includes(expected), true);
  assert.equal(later.includes(expected + 1), true);
});

test("a bust still reveals the hole card and asks for the count", () => {
  const lesson = createLesson(3, 21);
  dealHand(lesson);
  const hole = lesson.dealer[1];
  lesson.player = [{ rank: "K", suit: "♠" }, { rank: "Q", suit: "♥" }];
  lesson.dealer = [{ rank: "9", suit: "♦" }, hole];
  lesson.seen = [...lesson.player, lesson.dealer[0]];
  lesson.count = runningCount(lesson.seen);
  lesson.deck[lesson.index] = { rank: "8", suit: "♣" };

  hitHand(lesson);
  standHand(lesson);

  assert.equal(handTotal(lesson.player) > 21, true);
  assert.equal(lesson.seen.includes(hole), true);
  assert.equal(lesson.count, runningCount(lesson.seen));
  assert.equal(lesson.handOver, true);
  assert.equal(lesson.awaitingCount, true);
  assert.equal(levelComplete(lesson), false);
  assert.equal(displayedRunningCount(lesson), "?");

  const checked = checkRunningCount(lesson, lesson.count);
  assert.equal(checked.ok, true);
  assert.equal(levelComplete(lesson), true);
});

test("the odds hint stays hidden until the running count is answered correctly", () => {
  const lesson = createLesson(3, 21);
  dealHand(lesson);
  standHand(lesson);
  assert.equal(lesson.awaitingCount, true);
  assert.equal(oddsHintReady(lesson), false);

  const wrong = checkRunningCount(lesson, lesson.count + 4);
  assert.equal(wrong.ok, false);
  assert.equal(lesson.awaitingCount, true);
  assert.equal(oddsHintReady(lesson), false);

  const right = checkRunningCount(lesson, lesson.count);
  assert.equal(right.ok, true);
  assert.equal(lesson.awaitingCount, false);
  assert.equal(oddsHintReady(lesson), true);
});

test("language default stays Hong Kong Traditional Chinese", () => {
  assert.equal(DEFAULT_LANG, "zh-Hant");
  assert.equal(resolveLang(null), "zh-Hant");
  assert.equal(resolveLang("en"), "en");
});
