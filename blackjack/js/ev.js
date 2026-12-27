/**
 * Finite-shoe blackjack probability and EV engine.
 * Uses memoized recursion over remaining rank counts. Dealer hole card is unknown
 * and, after a peek, conditioned on the dealer not having blackjack.
 */

import {
  ACTION,
  cloneCounts,
  countsKey,
  evaluateRanks,
  isDealerBlackjack,
  peekApplies,
  rankValue,
  totalCards,
} from "./engine.js";

const DEALER_BUCKETS = ["bust", 17, 18, 19, 20, 21];
const TERMINAL_BUST = Float64Array.of(1, 0, 0, 0, 0, 0);
const TERMINAL_TOTAL = {
  17: Float64Array.of(0, 1, 0, 0, 0, 0),
  18: Float64Array.of(0, 0, 1, 0, 0, 0),
  19: Float64Array.of(0, 0, 0, 1, 0, 0),
  20: Float64Array.of(0, 0, 0, 0, 1, 0),
  21: Float64Array.of(0, 0, 0, 0, 0, 1),
};

function distFromArray(arr) {
  return { bust: arr[0], 17: arr[1], 18: arr[2], 19: arr[3], 20: arr[4], 21: arr[5] };
}

function emptyOutcome() {
  return { win: 0, push: 0, lose: 0, bust: 0, ev: 0 };
}

function addOutcome(target, src, p) {
  target.win += src.win * p;
  target.push += src.push * p;
  target.lose += src.lose * p;
  target.bust += src.bust * p;
  target.ev += src.ev * p;
}

function normalizeOutcome(out) {
  const sum = out.win + out.push + out.lose;
  if (sum > 0 && Math.abs(sum - 1) > 1e-9) {
    out.win /= sum;
    out.push /= sum;
    out.lose /= sum;
  }
  return out;
}

function addCardToHand(hard, aces, rank) {
  if (rank === 0) return { hard: hard + 1, aces: aces + 1 };
  return { hard: hard + rankValue(rank), aces };
}

function bestTotal(hard, aces) {
  if (aces > 0 && hard + 10 <= 21) return { total: hard + 10, soft: true };
  return { total: hard, soft: false };
}

function handFromRanks(ranks) {
  const ev = evaluateRanks(ranks);
  return { hard: ev.hard, aces: ev.aces, n: ranks.length, ranks: ranks.slice() };
}

export class BlackjackAnalyzer {
  constructor() {
    this.dealerCache = new Map();
    this.mixtureCache = new Map();
    this.standCache = new Map();
    this.playCache = new Map();
    this.splitCache = new Map();
    this.splitPlayCache = new Map();
    this.showdownCache = new Map();
  }

  resetCaches() {
    this.dealerCache.clear();
    this.mixtureCache.clear();
    this.standCache.clear();
    this.playCache.clear();
    this.splitCache.clear();
    this.splitPlayCache.clear();
    this.showdownCache.clear();
  }

  allowedHoleWeight(counts, upRank) {
    const peek = peekApplies(upRank);
    let weight = 0;
    for (let h = 0; h < 10; h += 1) {
      if (counts[h] <= 0) continue;
      if (peek && isDealerBlackjack(upRank, h)) continue;
      weight += counts[h];
    }
    return weight;
  }

  forEachHole(counts, upRank, fn) {
    const peek = peekApplies(upRank);
    const weight = this.allowedHoleWeight(counts, upRank);
    if (weight <= 0) return;
    for (let h = 0; h < 10; h += 1) {
      if (counts[h] <= 0) continue;
      if (peek && isDealerBlackjack(upRank, h)) continue;
      const p = counts[h] / weight;
      counts[h] -= 1;
      fn(h, p);
      counts[h] += 1;
    }
  }

  playerDrawProbs(counts, upRank) {
    const n = totalCards(counts);
    const probs = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    if (n <= 1) return probs;
    if (!peekApplies(upRank)) {
      for (let r = 0; r < 10; r += 1) probs[r] = counts[r] / n;
      return probs;
    }
    const weight = this.allowedHoleWeight(counts, upRank);
    if (weight <= 0) return probs;
    for (let h = 0; h < 10; h += 1) {
      if (counts[h] <= 0) continue;
      if (isDealerBlackjack(upRank, h)) continue;
      const pHole = counts[h] / weight;
      for (let r = 0; r < 10; r += 1) {
        const shoeR = counts[r] - (r === h ? 1 : 0);
        if (shoeR > 0) probs[r] += pHole * (shoeR / (n - 1));
      }
    }
    return probs;
  }

  forEachPlayerDraw(counts, upRank, fn) {
    const probs = this.playerDrawProbs(counts, upRank);
    for (let r = 0; r < 10; r += 1) {
      if (counts[r] <= 0 || probs[r] <= 0) continue;
      counts[r] -= 1;
      fn(r, probs[r]);
      counts[r] += 1;
    }
  }

  dealerDistribution(upRank, holeRank, shoeCounts) {
    const start = addCardToHand(
      upRank === 0 ? 1 : rankValue(upRank),
      upRank === 0 ? 1 : 0,
      holeRank,
    );
    return distFromArray(this.dealerPlay(start.hard, start.aces, shoeCounts));
  }

  dealerKey(hard, aces, counts) {
    return String.fromCharCode(
      hard + 32,
      aces + 32,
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

  dealerPlay(hard, aces, counts) {
    const total = aces > 0 && hard + 10 <= 21 ? hard + 10 : hard;
    if (total > 21) return TERMINAL_BUST;
    if (total >= 17) return TERMINAL_TOTAL[total];

    const key = this.dealerKey(hard, aces, counts);
    const cached = this.dealerCache.get(key);
    if (cached) return cached;

    let n = 0;
    for (let i = 0; i < 10; i += 1) n += counts[i];
    const dist = new Float64Array(6);
    if (n <= 0) {
      if (total <= 21) dist[Math.max(0, total - 16)] = 1;
      else dist[0] = 1;
      return dist;
    }

    for (let r = 0; r < 10; r += 1) {
      const left = counts[r];
      if (left <= 0) continue;
      const p = left / n;
      counts[r] = left - 1;
      const sub = this.dealerPlay(r === 0 ? hard + 1 : hard + (r === 9 ? 10 : r + 1), r === 0 ? aces + 1 : aces, counts);
      counts[r] = left;
      dist[0] += sub[0] * p;
      dist[1] += sub[1] * p;
      dist[2] += sub[2] * p;
      dist[3] += sub[3] * p;
      dist[4] += sub[4] * p;
      dist[5] += sub[5] * p;
    }
    this.dealerCache.set(key, dist);
    return dist;
  }

  dealerMixture(upRank, counts) {
    const key = `${upRank}|${countsKey(counts)}`;
    const cached = this.mixtureCache.get(key);
    if (cached) return cached;

    const dist = { bust: 0, 17: 0, 18: 0, 19: 0, 20: 0, 21: 0 };
    this.forEachHole(counts, upRank, (hole, p) => {
      const sub = this.dealerDistribution(upRank, hole, counts);
      dist.bust += sub.bust * p;
      dist[17] += sub[17] * p;
      dist[18] += sub[18] * p;
      dist[19] += sub[19] * p;
      dist[20] += sub[20] * p;
      dist[21] += sub[21] * p;
    });
    this.mixtureCache.set(key, dist);
    return dist;
  }

  outcomeVsDealer(playerTotal, dist, betUnits) {
    const out = emptyOutcome();
    const winP = dist.bust + (playerTotal > 17 ? dist[17] : 0)
      + (playerTotal > 18 ? dist[18] : 0)
      + (playerTotal > 19 ? dist[19] : 0)
      + (playerTotal > 20 ? dist[20] : 0);
    const pushP = playerTotal >= 17 && playerTotal <= 21 ? dist[playerTotal] : 0;
    const loseP = 1 - winP - pushP;
    out.win = winP;
    out.push = pushP;
    out.lose = loseP;
    out.ev = (winP - loseP) * betUnits;
    return out;
  }

  standOutcome(playerTotal, upRank, counts, betUnits) {
    const key = `S|${playerTotal}|${betUnits}|${upRank}|${countsKey(counts)}`;
    const cached = this.standCache.get(key);
    if (cached) return { ...cached };

    const out = this.outcomeVsDealer(playerTotal, this.dealerMixture(upRank, counts), betUnits);
    this.standCache.set(key, { ...out });
    return out;
  }

  bustOutcome(betUnits, immediateBust = 1) {
    return { win: 0, push: 0, lose: 1, bust: immediateBust, ev: -betUnits };
  }

  legalActions({ cards, ranks, fromSplitAces = false, canDouble = true, canSplit = true, splitCount = 1 }) {
    const info = evaluateRanks(ranks);
    if (info.busted || info.total === 21 || fromSplitAces) return [];
    const actions = [ACTION.HIT, ACTION.STAND];
    if (canDouble && ranks.length === 2) actions.push(ACTION.DOUBLE);
    if (
      canSplit
      && ranks.length === 2
      && ranks[0] === ranks[1]
      && splitCount < 4
      && !(fromSplitAces)
      && !(ranks[0] === 0 && splitCount > 1)
    ) {
      actions.push(ACTION.SPLIT);
    }
    return actions;
  }

  actionOutcome(action, ctx) {
    const { ranks, upRank, counts, betUnits = 1, splitCount = 1, fromSplit = false } = ctx;
    if (action === ACTION.STAND) {
      const { total } = evaluateRanks(ranks);
      return this.standOutcome(total, upRank, counts, betUnits);
    }
    if (action === ACTION.HIT) {
      return this.hitOutcome(ctx);
    }
    if (action === ACTION.DOUBLE) {
      return this.doubleOutcome(ctx);
    }
    if (action === ACTION.SPLIT) {
      return this.splitOutcome({
        pairRank: ranks[0],
        upRank,
        counts,
        splitCount,
        fromSplit,
      });
    }
    throw new Error(`Unknown action ${action}`);
  }

  hitOutcome(ctx) {
    const { ranks, upRank, counts, splitCount = 1, fromSplit = false } = ctx;
    const out = emptyOutcome();
    let immediateBust = 0;
    this.forEachPlayerDraw(counts, upRank, (rank, p) => {
      const nextRanks = ranks.concat(rank);
      const info = evaluateRanks(nextRanks);
      if (info.busted) {
        immediateBust += p;
        addOutcome(out, this.bustOutcome(1), p);
        return;
      }
      if (info.total === 21) {
        addOutcome(out, this.standOutcome(21, upRank, counts, 1), p);
        return;
      }
      const follow = this.bestPlayOutcome({
        ranks: nextRanks,
        upRank,
        counts,
        splitCount,
        fromSplit,
        fromSplitAces: false,
      });
      addOutcome(out, follow, p);
    });
    out.bust = immediateBust;
    return normalizeOutcome(out);
  }

  doubleOutcome(ctx) {
    const { ranks, upRank, counts } = ctx;
    const out = emptyOutcome();
    let immediateBust = 0;
    this.forEachPlayerDraw(counts, upRank, (rank, p) => {
      const nextRanks = ranks.concat(rank);
      const info = evaluateRanks(nextRanks);
      if (info.busted) {
        immediateBust += p;
        addOutcome(out, this.bustOutcome(2), p);
        return;
      }
      addOutcome(out, this.standOutcome(info.total, upRank, counts, 2), p);
    });
    out.bust = immediateBust;
    return normalizeOutcome(out);
  }

  bestPlayOutcome(ctx) {
    const { ranks, upRank, counts, splitCount = 1, fromSplit = false, fromSplitAces = false } = ctx;
    const info = evaluateRanks(ranks);
    if (info.busted) return this.bustOutcome(1);
    if (fromSplitAces || info.total === 21) {
      return this.standOutcome(info.total, upRank, counts, 1);
    }
    const pairTag = ranks.length === 2 && ranks[0] === ranks[1] ? ranks[0] : -1;
    const key = `P|${info.hard}|${info.aces}|${ranks.length}|${pairTag}|${splitCount}|${upRank}|${countsKey(counts)}`;
    const cached = this.playCache.get(key);
    if (cached) return { ...cached };

    const actions = this.legalActions({
      ranks,
      fromSplitAces,
      canDouble: true,
      canSplit: ranks.length === 2 && ranks[0] === ranks[1],
      splitCount,
    });
    let best = null;
    for (const action of actions) {
      const outcome = this.actionOutcome(action, { ...ctx, betUnits: 1 });
      if (!best || outcome.ev > best.ev + 1e-12) best = outcome;
    }
    const chosen = best || this.standOutcome(info.total, upRank, counts, 1);
    this.playCache.set(key, { ...chosen });
    return chosen;
  }

  splitOutcome({ pairRank, upRank, counts, splitCount = 1 }) {
    const key = `X|${pairRank}|${splitCount}|${upRank}|${countsKey(counts)}`;
    const cached = this.splitCache.get(key);
    if (cached) return { ...cached };

    const nextSplitCount = splitCount + 1;
    const result = pairRank === 0
      ? this.exactSplitAces(upRank, counts)
      : this.approxSplitPair(pairRank, upRank, counts, nextSplitCount);
    this.splitCache.set(key, { ...result });
    return result;
  }

  exactSplitAces(upRank, counts) {
    const acc = emptyOutcome();
    this.forEachPlayerDraw(counts, upRank, (card1, p1) => {
      const inner = emptyOutcome();
      this.forEachPlayerDraw(counts, upRank, (card2, p2) => {
        const sub = this.showdownSplitHands([
          { ranks: [0, card1], betUnits: 1, busted: false },
          { ranks: [0, card2], betUnits: 1, busted: false },
        ], upRank, counts);
        addOutcome(inner, sub, p2);
      });
      addOutcome(acc, inner, p1);
    });
    return normalizeSplit(acc);
  }

  oneSplitHandOutcome(pairRank, upRank, counts, splitCount) {
    const acc = emptyOutcome();
    const fromSplitAces = pairRank === 0;
    this.forEachPlayerDraw(counts, upRank, (rank, p) => {
      const ranks = [pairRank, rank];
      const info = evaluateRanks(ranks);
      let sub;
      if (fromSplitAces || info.total === 21) {
        sub = this.standOutcome(info.total, upRank, counts, 1);
      } else {
        sub = this.bestPlayOutcome({
          ranks,
          upRank,
          counts,
          splitCount,
          fromSplit: true,
          fromSplitAces: false,
        });
      }
      addOutcome(acc, sub, p);
    });
    return normalizeOutcome(acc);
  }

  combineIndependentHands(hand) {
    const pW = hand.win;
    const pP = hand.push;
    const pL = hand.lose;
    return {
      win: pW * pW + 2 * pW * pP,
      push: 2 * pW * pL + pP * pP,
      lose: pL * pL + 2 * pL * pP,
      bust: hand.bust,
      ev: 2 * hand.ev,
    };
  }

  approxSplitPair(pairRank, upRank, counts, splitCount) {
    const one = this.oneSplitHandOutcome(pairRank, upRank, counts, splitCount);
    return normalizeSplit(this.combineIndependentHands(one));
  }

  showdownSplitHands(finished, upRank, counts) {
    const key = `${finished.map((hand) => `${hand.ranks.join(".")}:${hand.betUnits}:${hand.busted ? 1 : 0}`).join("/")}|${upRank}|${countsKey(counts)}`;
    const cached = this.showdownCache.get(key);
    if (cached) return { ...cached };

    const acc = emptyOutcome();
    const allBust = finished.every((hand) => hand.busted);
    if (allBust) {
      let ev = 0;
      for (const hand of finished) ev -= hand.betUnits;
      const allLost = { win: 0, push: 0, lose: 1, bust: 0, ev };
      this.showdownCache.set(key, { ...allLost });
      return allLost;
    }

    const dist = this.dealerMixture(upRank, counts);
    for (const bucket of DEALER_BUCKETS) {
      const p = dist[bucket];
      if (p <= 0) continue;
      let net = 0;
      for (const hand of finished) {
        if (hand.busted) {
          net -= hand.betUnits;
          continue;
        }
        const total = evaluateRanks(hand.ranks).total;
        if (bucket === "bust" || total > bucket) net += hand.betUnits;
        else if (total < bucket) net -= hand.betUnits;
      }
      const piece = emptyOutcome();
      piece.ev = net;
      if (net > 1e-12) piece.win = 1;
      else if (net < -1e-12) piece.lose = 1;
      else piece.push = 1;
      addOutcome(acc, piece, p);
    }
    const shown = normalizeSplit(acc);
    this.showdownCache.set(key, { ...shown });
    return shown;
  }

  analyzeDecision(ctx) {
    this.resetCaches();
    const counts = cloneCounts(ctx.counts);
    const ranks = ctx.ranks.slice();
    const actions = this.legalActions({
      ranks,
      fromSplitAces: !!ctx.fromSplitAces,
      canDouble: ctx.canDouble !== false,
      canSplit: ctx.canSplit !== false,
      splitCount: ctx.splitCount || 1,
    });
    const results = {};
    let optimal = null;
    let bestEv = -Infinity;
    for (const action of actions) {
      const outcome = this.actionOutcome(action, {
        ranks,
        upRank: ctx.upRank,
        counts,
        betUnits: 1,
        splitCount: ctx.splitCount || 1,
        fromSplit: !!ctx.fromSplit,
      });
      results[action] = {
        win: outcome.win,
        push: outcome.push,
        lose: outcome.lose,
        bust: outcome.bust,
        ev: outcome.ev,
      };
      if (outcome.ev > bestEv) {
        bestEv = outcome.ev;
        optimal = action;
      }
    }
    return { actions: results, legal: actions, optimal, bestEv };
  }

  immediateBustProbability(ranks, upRank, counts) {
    const info = evaluateRanks(ranks);
    if (info.total >= 21) {
      // Hard 12+ busts on enough high cards; soft hands rarely bust immediately.
    }
    let pBust = 0;
    const working = cloneCounts(counts);
    this.forEachPlayerDraw(working, upRank, (rank, p) => {
      const next = evaluateRanks(ranks.concat(rank));
      if (next.busted) pBust += p;
    });
    return pBust;
  }
}

function normalizeSplit(out) {
  const sum = out.win + out.push + out.lose;
  if (sum > 0 && Math.abs(sum - 1) > 1e-8) {
    out.win /= sum;
    out.push /= sum;
    out.lose /= sum;
  }
  return out;
}

export function formatEv(value) {
  const n = Number(value) || 0;
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(3)}`;
}

export function formatPct(value) {
  return `${((Number(value) || 0) * 100).toFixed(1)}%`;
}

export function evCost(chosenEv, bestEv) {
  return (Number(chosenEv) || 0) - (Number(bestEv) || 0);
}
