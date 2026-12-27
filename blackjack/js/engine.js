/** Core blackjack rules: cards, shoe, valuation, dealer S17. Rank index 0–9 = A,2–9,T. */

export const RANK_LABELS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10"];
export const FACE_RANKS = ["10", "J", "Q", "K"];
export const SUITS = ["♠", "♥", "♦", "♣"];
export const SUIT_COLORS = { "♠": "black", "♣": "black", "♥": "red", "♦": "red" };

export const ACTION = {
  HIT: "hit",
  STAND: "stand",
  DOUBLE: "double",
  SPLIT: "split",
};

export function mulberry32(seed) {
  let t = seed >>> 0;
  return function rng() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function parseSeed(raw) {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (Number.isFinite(n)) return n >>> 0;
  let h = 2166136261;
  const s = String(raw);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rankIndexFromLabel(label) {
  if (label === "A") return 0;
  if (label === "10" || label === "J" || label === "Q" || label === "K") return 9;
  const n = Number(label);
  if (n >= 2 && n <= 9) return n - 1;
  throw new Error(`Unknown rank: ${label}`);
}

export function rankValue(rankIndex) {
  if (rankIndex === 0) return 11;
  if (rankIndex === 9) return 10;
  return rankIndex + 1;
}

export function isTenValue(rankIndex) {
  return rankIndex === 9;
}

export function freshCounts(decks) {
  const n = Math.max(1, decks | 0);
  return [4 * n, 4 * n, 4 * n, 4 * n, 4 * n, 4 * n, 4 * n, 4 * n, 4 * n, 16 * n];
}

export function cloneCounts(counts) {
  return counts.slice();
}

export function totalCards(counts) {
  let n = 0;
  for (let i = 0; i < 10; i += 1) n += counts[i];
  return n;
}

export function countsKey(counts) {
  return String.fromCharCode(
    counts[0] + 40,
    counts[1] + 40,
    counts[2] + 40,
    counts[3] + 40,
    counts[4] + 40,
    counts[5] + 40,
    counts[6] + 40,
    counts[7] + 40,
    counts[8] + 40,
    counts[9] + 40,
  );
}

export function removeVisible(counts, rankIndex) {
  if (counts[rankIndex] <= 0) {
    throw new Error(`Rank ${rankIndex} is not available`);
  }
  counts[rankIndex] -= 1;
}

/** Best blackjack total and whether an ace is still counted as 11. */
export function evaluateRanks(rankIndexes) {
  let hard = 0;
  let aces = 0;
  for (const rank of rankIndexes) {
    if (rank === 0) {
      aces += 1;
      hard += 1;
    } else {
      hard += rankValue(rank);
    }
  }
  let total = hard;
  let soft = false;
  if (aces > 0 && hard + 10 <= 21) {
    total = hard + 10;
    soft = true;
  }
  return {
    total,
    soft,
    hard,
    aces,
    busted: total > 21,
    blackjack: rankIndexes.length === 2 && total === 21,
  };
}

export function evaluateCards(cards) {
  return evaluateRanks(cards.map((card) => card.rankIndex));
}

export function describeHandTotal(cards, { fromSplit = false } = {}) {
  const info = evaluateCards(cards);
  return {
    ...info,
    naturalBlackjack: Boolean(info.blackjack && !fromSplit),
  };
}

export function isPair(cards) {
  return cards.length === 2 && cards[0].rankIndex === cards[1].rankIndex;
}

export function dealerShouldHit(total, soft) {
  if (total > 21) return false;
  if (total > 17) return false;
  if (total < 17) return true;
  // S17: stand on all 17s, including soft 17.
  return false && soft;
}

export function dealerShouldHitS17(cards) {
  const { total } = evaluateCards(cards);
  return total < 17;
}

export function isDealerBlackjack(upRank, holeRank) {
  return (upRank === 0 && holeRank === 9) || (upRank === 9 && holeRank === 0);
}

export function peekApplies(upRank) {
  return upRank === 0 || upRank === 9;
}

export function createCard(rankIndex, suit, faceLabel, id) {
  return {
    id,
    rankIndex,
    rank: faceLabel,
    suit,
    color: SUIT_COLORS[suit],
  };
}

export function buildShoeCards(decks) {
  const cards = [];
  let id = 0;
  for (let d = 0; d < decks; d += 1) {
    for (const suit of SUITS) {
      cards.push(createCard(0, suit, "A", id++));
      for (let n = 2; n <= 9; n += 1) {
        cards.push(createCard(n - 1, suit, String(n), id++));
      }
      for (const face of FACE_RANKS) {
        cards.push(createCard(9, suit, face, id++));
      }
    }
  }
  return cards;
}

export function shuffleInPlace(cards, rng) {
  for (let i = cards.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

export class Shoe {
  constructor({ decks = 6, seed = null } = {}) {
    this.decks = decks;
    this.seed = seed;
    this.shuffleCount = 0;
    this.cards = [];
    this.dealt = [];
    this.counts = freshCounts(decks);
    this.reshuffle();
  }

  get size() {
    return this.decks * 52;
  }

  get remaining() {
    return this.cards.length;
  }

  remainingRatio() {
    return this.remaining / this.size;
  }

  needsReshuffle() {
    return this.remaining < Math.max(15, Math.floor(this.size * 0.25));
  }

  rngForShuffle() {
    if (this.seed == null) {
      return Math.random;
    }
    return mulberry32((this.seed + this.shuffleCount * 0x9e3779b9) >>> 0);
  }

  reshuffle() {
    this.shuffleCount += 1;
    this.cards = shuffleInPlace(buildShoeCards(this.decks), this.rngForShuffle());
    this.dealt = [];
    this.counts = freshCounts(this.decks);
  }

  draw() {
    if (this.cards.length === 0) this.reshuffle();
    const card = this.cards.pop();
    this.dealt.push(card);
    this.counts[card.rankIndex] -= 1;
    return card;
  }

  /** Unseen composition from the player's view: remaining shoe plus hidden hole card. */
  unseenCounts(holeCard) {
    const counts = cloneCounts(this.counts);
    if (holeCard) counts[holeCard.rankIndex] += 1;
    return counts;
  }
}

export function playDealerS17(dealerCards, drawFn) {
  const cards = dealerCards.slice();
  while (dealerShouldHitS17(cards)) {
    cards.push(drawFn());
  }
  return cards;
}

export function compareHands(playerCards, dealerCards, { playerBlackjackPays = true } = {}) {
  const player = evaluateCards(playerCards);
  const dealer = evaluateCards(dealerCards);
  if (player.busted) return { result: "lose", payout: -1, player, dealer };
  if (player.blackjack && playerBlackjackPays) {
    if (dealer.blackjack) return { result: "push", payout: 0, player, dealer };
    return { result: "blackjack", payout: 1.5, player, dealer };
  }
  if (dealer.busted) return { result: "win", payout: 1, player, dealer };
  if (player.total > dealer.total) return { result: "win", payout: 1, player, dealer };
  if (player.total < dealer.total) return { result: "lose", payout: -1, player, dealer };
  return { result: "push", payout: 0, player, dealer };
}

export function settlePayout(result, bet, { doubled = false } = {}) {
  const stake = doubled ? bet * 2 : bet;
  if (result === "blackjack") return stake * 1.5;
  if (result === "win") return stake;
  if (result === "push") return 0;
  return -stake;
}
