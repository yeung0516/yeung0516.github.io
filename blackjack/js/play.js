import {
  ACTION,
  Shoe,
  compareHands,
  evaluateCards,
  isDealerBlackjack,
  isPair,
  peekApplies,
  playDealerS17,
  settlePayout,
} from "./engine.js";
import { BlackjackAnalyzer, evCost } from "./ev.js";

const STARTING_BANKROLL = 1000;
const DEFAULT_BET = 25;

function cloneHand(hand) {
  return {
    cards: hand.cards.slice(),
    bet: hand.bet,
    doubled: hand.doubled,
    stood: hand.stood,
    busted: hand.busted,
    fromSplit: hand.fromSplit,
    fromSplitAces: hand.fromSplitAces,
    done: hand.done,
    result: hand.result,
    payout: hand.payout,
  };
}

export class BlackjackTable {
  constructor({ decks = 6, seed = null, bankroll = STARTING_BANKROLL } = {}) {
    this.decks = decks;
    this.seed = seed;
    this.bankroll = bankroll;
    this.startingBankroll = bankroll;
    this.bet = DEFAULT_BET;
    this.shoe = new Shoe({ decks, seed });
    this.analyzer = new BlackjackAnalyzer();
    this.session = {
      hands: 0,
      decisions: 0,
      optimalDecisions: 0,
      evCostTotal: 0,
      profit: 0,
    };
    this.resetRoundState();
  }

  resetRoundState() {
    this.phase = "betting";
    this.playerHands = [];
    this.activeHand = 0;
    this.dealerCards = [];
    this.holeHidden = true;
    this.roundBet = 0;
    this.roundPayout = 0;
    this.decisionLog = [];
    this.lastAnalysis = null;
    this.roundReview = null;
    this.message = "";
    this.splitCount = 1;
  }

  setDecks(decks) {
    const n = Number(decks);
    if (![1, 2, 6].includes(n)) throw new Error("Deck count must be 1, 2, or 6");
    this.decks = n;
    this.shoe = new Shoe({ decks: n, seed: this.seed });
  }

  setBet(amount) {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return false;
    if (n > this.bankroll) return false;
    this.bet = n;
    return true;
  }

  currentHand() {
    return this.playerHands[this.activeHand] || null;
  }

  dealerUpcard() {
    return this.dealerCards[0] || null;
  }

  dealerHole() {
    return this.dealerCards[1] || null;
  }

  unseenCounts() {
    return this.shoe.unseenCounts(this.holeHidden ? this.dealerHole() : null);
  }

  canDouble(hand = this.currentHand()) {
    if (!hand || hand.cards.length !== 2 || hand.fromSplitAces) return false;
    return this.bankroll >= hand.bet;
  }

  canSplit(hand = this.currentHand()) {
    if (!hand || !isPair(hand.cards) || hand.fromSplitAces) return false;
    if (this.playerHands.length >= 4) return false;
    if (hand.cards[0].rankIndex === 0 && hand.fromSplit) return false;
    return this.bankroll >= hand.bet;
  }

  legalActions() {
    if (this.phase !== "player") return [];
    const hand = this.currentHand();
    if (!hand || hand.done) return [];
    const info = evaluateCards(hand.cards);
    if (info.busted || info.total === 21 || hand.fromSplitAces) return [];
    const actions = [ACTION.HIT, ACTION.STAND];
    if (this.canDouble(hand)) actions.push(ACTION.DOUBLE);
    if (this.canSplit(hand)) actions.push(ACTION.SPLIT);
    return actions;
  }

  analysisContext() {
    const hand = this.currentHand();
    const up = this.dealerUpcard();
    return {
      ranks: hand.cards.map((card) => card.rankIndex),
      upRank: up.rankIndex,
      counts: this.unseenCounts(),
      canDouble: this.canDouble(hand),
      canSplit: this.canSplit(hand),
      splitCount: this.playerHands.length,
      fromSplit: hand.fromSplit,
      fromSplitAces: hand.fromSplitAces,
    };
  }

  analyzeCurrentDecision() {
    if (this.phase !== "player") return null;
    return this.analyzer.analyzeDecision(this.analysisContext());
  }

  deal() {
    if (this.phase !== "betting") throw new Error("Cannot deal now");
    if (this.bet > this.bankroll) throw new Error("Bet exceeds bankroll");
    if (this.shoe.needsReshuffle()) this.shoe.reshuffle();

    this.resetRoundState();
    this.phase = "dealing";
    this.bankroll -= this.bet;
    this.roundBet = this.bet;

    const p1 = this.shoe.draw();
    const d1 = this.shoe.draw();
    const p2 = this.shoe.draw();
    const d2 = this.shoe.draw();
    this.playerHands = [{
      cards: [p1, p2],
      bet: this.bet,
      doubled: false,
      stood: false,
      busted: false,
      fromSplit: false,
      fromSplitAces: false,
      done: false,
      result: null,
      payout: 0,
    }];
    this.dealerCards = [d1, d2];
    this.holeHidden = true;
    this.activeHand = 0;

    const playerBJ = evaluateCards(this.playerHands[0].cards).blackjack;
    const dealerBJ = isDealerBlackjack(d1.rankIndex, d2.rankIndex);
    const peeked = peekApplies(d1.rankIndex);

    if (playerBJ || (peeked && dealerBJ)) {
      this.holeHidden = false;
      this.finishRound();
      return this.snapshot();
    }

    this.phase = "player";
    this.maybeAutoFinishHand();
    return this.snapshot();
  }

  maybeAutoFinishHand() {
    const hand = this.currentHand();
    if (!hand) return;
    const info = evaluateCards(hand.cards);
    if (info.busted) {
      hand.busted = true;
      hand.done = true;
      this.advanceHandOrDealer();
      return;
    }
    if (info.total === 21 || hand.fromSplitAces) {
      hand.stood = true;
      hand.done = true;
      this.advanceHandOrDealer();
    }
  }

  act(action, analysis = null) {
    if (this.phase !== "player") throw new Error("No player decision pending");
    const legal = this.legalActions();
    if (!legal.includes(action)) throw new Error(`Illegal action: ${action}`);

    const report = analysis || this.analyzeCurrentDecision();
    const chosen = report.actions[action];
    const cost = evCost(chosen.ev, report.bestEv);
    const hand = this.currentHand();
    const entry = {
      handIndex: this.activeHand,
      action,
      optimal: report.optimal,
      cost,
      analysis: report,
      playerTotal: evaluateCards(hand.cards).total,
      dealerUp: this.dealerUpcard().rank,
    };
    this.decisionLog.push(entry);
    this.lastAnalysis = entry;
    this.session.decisions += 1;
    this.session.evCostTotal += cost;
    if (action === report.optimal || Math.abs(cost) < 1e-9) this.session.optimalDecisions += 1;

    if (action === ACTION.HIT) this.applyHit(hand);
    else if (action === ACTION.STAND) this.applyStand(hand);
    else if (action === ACTION.DOUBLE) this.applyDouble(hand);
    else if (action === ACTION.SPLIT) this.applySplit(hand);

    return { analysis: entry, snapshot: this.snapshot() };
  }

  applyHit(hand) {
    hand.cards.push(this.shoe.draw());
    const info = evaluateCards(hand.cards);
    if (info.busted || info.total === 21) {
      hand.busted = info.busted;
      hand.stood = !info.busted;
      hand.done = true;
      this.advanceHandOrDealer();
    }
  }

  applyStand(hand) {
    hand.stood = true;
    hand.done = true;
    this.advanceHandOrDealer();
  }

  applyDouble(hand) {
    this.bankroll -= hand.bet;
    hand.bet *= 2;
    hand.doubled = true;
    hand.cards.push(this.shoe.draw());
    const info = evaluateCards(hand.cards);
    hand.busted = info.busted;
    hand.stood = !info.busted;
    hand.done = true;
    this.advanceHandOrDealer();
  }

  applySplit(hand) {
    this.bankroll -= this.roundBet;
    const moving = hand.cards.pop();
    const newHand = {
      cards: [moving],
      bet: this.roundBet,
      doubled: false,
      stood: false,
      busted: false,
      fromSplit: true,
      fromSplitAces: moving.rankIndex === 0,
      done: false,
      result: null,
      payout: 0,
    };
    hand.fromSplit = true;
    hand.fromSplitAces = hand.cards[0].rankIndex === 0;
    hand.cards.push(this.shoe.draw());
    newHand.cards.push(this.shoe.draw());
    this.playerHands.splice(this.activeHand + 1, 0, newHand);
    this.maybeAutoFinishHand();
  }

  advanceHandOrDealer() {
    while (this.activeHand < this.playerHands.length && this.playerHands[this.activeHand].done) {
      this.activeHand += 1;
    }
    if (this.activeHand < this.playerHands.length) {
      this.maybeAutoFinishHand();
      return;
    }
    this.playDealerAndSettle();
  }

  playDealerAndSettle() {
    this.phase = "dealer";
    this.holeHidden = false;
    const anyLive = this.playerHands.some((hand) => !evaluateCards(hand.cards).busted);
    if (anyLive) {
      const finished = playDealerS17(this.dealerCards, () => this.shoe.draw());
      this.dealerCards = finished;
    }
    this.finishRound();
  }

  finishRound() {
    this.holeHidden = false;
    this.phase = "review";
    let totalPayout = 0;
    const dealerBJ = evaluateCards(this.dealerCards).blackjack;
    for (const hand of this.playerHands) {
      const playerBJ = evaluateCards(hand.cards).blackjack && !hand.fromSplit;
      let comparison;
      if (playerBJ) {
        comparison = compareHands(hand.cards, this.dealerCards, { playerBlackjackPays: true });
      } else if (dealerBJ && !playerBJ) {
        comparison = { result: "lose", payout: -1 };
      } else {
        comparison = compareHands(hand.cards, this.dealerCards, { playerBlackjackPays: false });
      }
      const payout = settlePayout(comparison.result, hand.doubled ? hand.bet / 2 : hand.bet, {
        doubled: hand.doubled,
      });
      // settlePayout uses original bet; doubled hands already stored doubled bet.
      const stake = hand.bet;
      let net;
      if (comparison.result === "blackjack") net = stake * 1.5;
      else if (comparison.result === "win") net = stake;
      else if (comparison.result === "push") net = 0;
      else net = -stake;
      hand.result = comparison.result;
      hand.payout = net;
      totalPayout += net;
      this.bankroll += stake + net;
    }
    this.roundPayout = totalPayout;
    this.session.hands += 1;
    this.session.profit += totalPayout;
    const costs = this.decisionLog.map((item) => item.cost);
    this.roundReview = {
      payout: totalPayout,
      results: this.playerHands.map((hand) => ({
        result: hand.result,
        payout: hand.payout,
        total: evaluateCards(hand.cards).total,
        blackjack: evaluateCards(hand.cards).blackjack && !hand.fromSplit,
      })),
      dealerTotal: evaluateCards(this.dealerCards).total,
      dealerBlackjack: dealerBJ,
      decisions: this.decisionLog.length,
      optimal: this.decisionLog.filter((item) => item.action === item.optimal || Math.abs(item.cost) < 1e-9).length,
      evCost: costs.reduce((sum, value) => sum + value, 0),
    };
    this.phase = "review";
  }

  nextRound() {
    if (this.bankroll <= 0) {
      this.bankroll = this.startingBankroll;
    }
    if (this.bet > this.bankroll) this.bet = Math.max(1, Math.min(this.bet, this.bankroll));
    this.resetRoundState();
    this.phase = "betting";
  }

  snapshot() {
    return {
      phase: this.phase,
      decks: this.decks,
      seed: this.seed,
      bankroll: this.bankroll,
      bet: this.bet,
      remaining: this.shoe.remaining,
      shoeSize: this.shoe.size,
      holeHidden: this.holeHidden,
      activeHand: this.activeHand,
      playerHands: this.playerHands.map(cloneHand),
      dealerCards: this.dealerCards.slice(),
      legalActions: this.legalActions(),
      decisionLog: this.decisionLog.slice(),
      lastAnalysis: this.lastAnalysis,
      roundReview: this.roundReview,
      session: { ...this.session },
      roundPayout: this.roundPayout,
    };
  }
}

export { STARTING_BANKROLL, DEFAULT_BET };
