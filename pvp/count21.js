import { mulberry32 } from "./rules.js";

export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
export const SUITS = ["♠", "♥", "♦", "♣"];

export const COUNT_LEVELS = [
  { id: 1, kind: "teach", deckSize: 6, ranks: ["2", "5", "7", "9", "K", "A"] },
  { id: 2, kind: "count", deckSize: 12, ranks: ["2", "3", "4", "6", "7", "8", "9", "10", "J", "Q", "K", "A"] },
  { id: 3, kind: "hand", deckSize: 26 },
  { id: 4, kind: "hand", deckSize: 52 },
];

export function hiLoValue(rank) {
  const value = String(rank);
  if (["2", "3", "4", "5", "6"].includes(value)) return 1;
  if (["7", "8", "9"].includes(value)) return 0;
  if (["10", "J", "Q", "K", "A"].includes(value)) return -1;
  return 0;
}

export function cardPoints(rank) {
  if (rank === "A") return 11;
  if (["10", "J", "Q", "K"].includes(rank)) return 10;
  return Number(rank) || 0;
}

export function handTotal(cards) {
  let total = 0;
  let aces = 0;
  for (const card of cards || []) {
    if (card.rank === "A") {
      aces += 1;
      total += 11;
    } else {
      total += cardPoints(card.rank);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

export function levelById(id) {
  return COUNT_LEVELS.find((level) => level.id === Number(id)) || COUNT_LEVELS[0];
}

export function nextLevelId(id) {
  const next = COUNT_LEVELS.find((level) => level.id === Number(id) + 1);
  return next ? next.id : null;
}

export function buildDeck(levelId, seed = 21) {
  const level = levelById(levelId);
  const cards = [];
  if (level.ranks) {
    level.ranks.forEach((rank, index) => {
      cards.push({ rank, suit: SUITS[index % SUITS.length] });
    });
  } else {
    const copies = Math.max(1, Math.round(level.deckSize / 52));
    for (let copy = 0; copy < copies; copy += 1) {
      for (const suit of SUITS) {
        for (const rank of RANKS) cards.push({ rank, suit });
      }
    }
    while (cards.length > level.deckSize) cards.pop();
    while (cards.length < level.deckSize) {
      const rank = RANKS[cards.length % RANKS.length];
      cards.push({ rank, suit: SUITS[cards.length % SUITS.length] });
    }
  }
  const rng = mulberry32(seed + level.id * 97);
  for (let i = cards.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards.slice(0, level.deckSize);
}

export function runningCount(cards) {
  return (cards || []).reduce((sum, card) => sum + hiLoValue(card.rank), 0);
}

export function countHint(count) {
  if (count > 0) return "plus";
  if (count < 0) return "minus";
  return "even";
}

export function askingForRunningCount(lesson) {
  if (!lesson) return false;
  if (lesson.kind === "count") return lesson.index < lesson.deck.length;
  if (lesson.kind === "hand") return Boolean(lesson.handOver && lesson.awaitingCount);
  return false;
}

export function displayedRunningCount(lesson) {
  if (askingForRunningCount(lesson)) return "?";
  return String(lesson.count);
}

export function oddsHintReady(lesson) {
  return Boolean(lesson && lesson.kind === "hand" && lesson.handOver && !lesson.awaitingCount);
}

export function countChoices(expected, seed = 21) {
  const values = [expected - 1, expected, expected + 1];
  const rng = mulberry32((Number(seed) || 21) + 17);
  for (let i = values.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

export function choiceSeed(lesson, expected) {
  return (lesson.levelId * 1009) + (lesson.index * 97) + ((Number(expected) + 40) * 13);
}

export function createLesson(levelId = 1, seed = 21) {
  const level = levelById(levelId);
  const deck = buildDeck(level.id, seed);
  return {
    levelId: level.id,
    kind: level.kind,
    deckSize: deck.length,
    deck,
    index: 0,
    seen: [],
    count: 0,
    asked: 0,
    correct: 0,
    feedback: "",
    player: [],
    dealer: [],
    handOver: false,
    awaitingCount: level.kind !== "hand",
  };
}

export function currentCard(lesson) {
  return lesson.deck[lesson.index] || null;
}

export function answerTeach(lesson, guess) {
  const card = currentCard(lesson);
  if (!card) return { ok: false, lesson };
  const expected = hiLoValue(card.rank);
  const ok = Number(guess) === expected;
  lesson.asked += 1;
  if (ok) {
    lesson.correct += 1;
    lesson.seen.push(card);
    lesson.count += expected;
    lesson.index += 1;
    lesson.feedback = "good";
  } else {
    lesson.feedback = "retry";
  }
  lesson.awaitingCount = lesson.index < lesson.deck.length;
  return { ok, expected, lesson };
}

export function dealHand(lesson) {
  if (lesson.kind !== "hand") return lesson;
  lesson.player = [lesson.deck[0], lesson.deck[2]];
  lesson.dealer = [lesson.deck[1], lesson.deck[3]];
  lesson.seen = [...lesson.player, lesson.dealer[0]];
  lesson.count = runningCount(lesson.seen);
  lesson.index = 4;
  lesson.handOver = false;
  lesson.awaitingCount = false;
  return lesson;
}

function playerBusted(lesson) {
  return handTotal(lesson.player) > 21;
}

function revealDealerHole(lesson) {
  const hole = lesson.dealer[1];
  if (!hole || lesson.seen.includes(hole)) return;
  lesson.seen.push(hole);
  lesson.count += hiLoValue(hole.rank);
}

function finishBust(lesson) {
  revealDealerHole(lesson);
  lesson.handOver = true;
  lesson.awaitingCount = true;
}

export function hitHand(lesson) {
  if (lesson.handOver || lesson.kind !== "hand") return lesson;
  const card = lesson.deck[lesson.index];
  if (!card) return lesson;
  lesson.player.push(card);
  lesson.seen.push(card);
  lesson.count += hiLoValue(card.rank);
  lesson.index += 1;
  if (playerBusted(lesson)) finishBust(lesson);
  return lesson;
}

export function standHand(lesson) {
  if (lesson.kind !== "hand") return lesson;
  if (playerBusted(lesson)) {
    const answered = lesson.handOver && !lesson.awaitingCount && lesson.feedback === "good";
    if (!answered) finishBust(lesson);
    else revealDealerHole(lesson);
    return lesson;
  }
  if (lesson.handOver) return lesson;
  revealDealerHole(lesson);
  while (handTotal(lesson.dealer) < 17) {
    const card = lesson.deck[lesson.index];
    if (!card) break;
    lesson.dealer.push(card);
    lesson.seen.push(card);
    lesson.count += hiLoValue(card.rank);
    lesson.index += 1;
  }
  lesson.handOver = true;
  lesson.awaitingCount = true;
  return lesson;
}

export function checkRunningCount(lesson, guess) {
  const ok = Number(guess) === lesson.count;
  lesson.asked += 1;
  if (ok) lesson.correct += 1;
  lesson.feedback = ok ? "good" : "retry";
  if (ok) lesson.awaitingCount = false;
  return { ok, expected: lesson.count, lesson };
}

export function levelComplete(lesson) {
  if (lesson.kind === "hand") return lesson.handOver && !lesson.awaitingCount;
  return lesson.index >= lesson.deck.length;
}
