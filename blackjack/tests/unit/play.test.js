import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateCards } from "../../js/engine.js";
import { BlackjackTable } from "../../js/play.js";

test("seeded table can reach a player decision and settle a stand", () => {
  const table = new BlackjackTable({ decks: 6, seed: 7 });
  let found = false;
  for (let seed = 1; seed <= 80; seed += 1) {
    table.seed = seed;
    table.shoe = new (table.shoe.constructor)({ decks: 6, seed });
    table.nextRound();
    table.deal();
    if (table.phase === "player") {
      found = true;
      const before = table.bankroll;
      const analysis = table.analyzeCurrentDecision();
      assert.ok(analysis.legal.includes("stand"));
      table.act("stand", analysis);
      assert.equal(table.phase, "review");
      assert.ok(table.roundReview);
      assert.equal(typeof table.roundPayout, "number");
      assert.equal(typeof table.bankroll, "number");
      assert.ok(table.bankroll >= 0);
      assert.equal(before + table.roundBet + table.roundPayout, table.bankroll);
      break;
    }
  }
  assert.equal(found, true);
});

test("hit either busts or continues the same hand", () => {
  const table = new BlackjackTable({ decks: 1, seed: 3 });
  for (let seed = 1; seed <= 120; seed += 1) {
    table.seed = seed;
    table.shoe = new (table.shoe.constructor)({ decks: 1, seed });
    table.nextRound();
    table.deal();
    if (table.phase !== "player") continue;
    const total = evaluateCards(table.currentHand().cards).total;
    if (total >= 21) continue;
    table.act("hit");
    if (table.phase === "player") {
      assert.ok(evaluateCards(table.currentHand().cards).total < 21);
    } else {
      assert.equal(table.phase, "review");
    }
    return;
  }
  assert.fail("no hittable seeded hand found");
});

test("double is legal on the opening two-card hand when chips allow", () => {
  const table = new BlackjackTable({ decks: 6, seed: 11 });
  for (let seed = 1; seed <= 150; seed += 1) {
    table.seed = seed;
    table.shoe = new (table.shoe.constructor)({ decks: 6, seed });
    table.nextRound();
    table.deal();
    if (table.phase === "player" && table.legalActions().includes("double")) {
      const bankroll = table.bankroll;
      table.act("double");
      assert.equal(table.phase, "review");
      assert.equal(table.playerHands[0].cards.length, 3);
      assert.equal(table.playerHands[0].doubled, true);
      assert.equal(typeof table.bankroll, "number");
      assert.ok(bankroll >= 0);
      return;
    }
  }
  assert.fail("no doubleable seeded hand found");
});
