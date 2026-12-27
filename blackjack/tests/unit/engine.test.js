import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Shoe,
  dealerShouldHitS17,
  describeHandTotal,
  evaluateCards,
  evaluateRanks,
  freshCounts,
  playDealerS17,
  totalCards,
} from "../../js/engine.js";

test("blackjack hand valuation treats aces as 11 or 1", () => {
  assert.equal(evaluateRanks([0, 9]).total, 21);
  assert.equal(evaluateRanks([0, 9]).blackjack, true);
  assert.equal(evaluateRanks([0, 8, 4]).total, 15);
  assert.equal(evaluateRanks([0, 0, 7]).total, 20);
  assert.equal(evaluateRanks([9, 5, 9]).busted, true);
  assert.equal(evaluateCards([{ rankIndex: 0 }, { rankIndex: 6 }]).soft, true);
});

test("split 21 is not labelled as a natural blackjack", () => {
  const natural = describeHandTotal([{ rankIndex: 0 }, { rankIndex: 9 }]);
  const split = describeHandTotal([{ rankIndex: 9 }, { rankIndex: 0 }], { fromSplit: true });
  assert.equal(natural.naturalBlackjack, true);
  assert.equal(split.blackjack, true);
  assert.equal(split.naturalBlackjack, false);
  assert.equal(split.total, 21);
});

test("dealer S17 stands on hard and soft 17, hits 16", () => {
  assert.equal(dealerShouldHitS17([{ rankIndex: 9 }, { rankIndex: 6 }]), false); // hard 17
  assert.equal(dealerShouldHitS17([{ rankIndex: 0 }, { rankIndex: 5 }]), false); // soft 17
  assert.equal(dealerShouldHitS17([{ rankIndex: 9 }, { rankIndex: 5 }]), true); // hard 16
  const drawn = [];
  const cards = playDealerS17(
    [{ rankIndex: 0 }, { rankIndex: 5 }],
    () => {
      drawn.push(9);
      return { rankIndex: 9 };
    },
  );
  assert.equal(drawn.length, 0);
  assert.equal(evaluateCards(cards).total, 17);
});

test("shoe tracks remaining cards and rank counts", () => {
  const shoe = new Shoe({ decks: 1, seed: 42 });
  assert.equal(shoe.remaining, 52);
  assert.equal(totalCards(shoe.counts), 52);
  const first = shoe.draw();
  assert.equal(shoe.remaining, 51);
  assert.equal(shoe.counts[first.rankIndex], freshCounts(1)[first.rankIndex] - 1);
  const seen = new Set([first.id]);
  while (shoe.remaining) {
    const card = shoe.draw();
    assert.equal(seen.has(card.id), false);
    seen.add(card.id);
  }
  assert.equal(seen.size, 52);
  assert.equal(totalCards(shoe.counts), 0);
});

test("seeded shoes deal the same sequence", () => {
  const a = new Shoe({ decks: 2, seed: 99 });
  const b = new Shoe({ decks: 2, seed: 99 });
  for (let i = 0; i < 12; i += 1) {
    assert.equal(a.draw().id, b.draw().id);
  }
});
