import { describeHandTotal, evaluateCards, parseSeed } from "./engine.js";
import { BlackjackTable } from "./play.js";
import { BlackjackAnalyzer, evCost, formatEv, formatPct } from "./ev.js";
import { LANG_KEY, actionLabel, resolveLang, t } from "./i18n.js";

const params = new URLSearchParams(location.search);
const FAST = params.get("fast") === "1";
const seed = parseSeed(params.get("seed"));
const fadeMs = FAST ? 40 : 380;
if (FAST) document.body.classList.add("fast");

const table = new BlackjackTable({ decks: 6, seed });
const analyzer = new BlackjackAnalyzer();

let lang = resolveLang((() => {
  try { return localStorage.getItem(LANG_KEY); } catch { return "zh-HK"; }
})());

let busy = false;
let hiddenAnalysis = null;
let analysisToken = 0;
let worker = null;
let workerSeq = 0;
const workerWaiters = new Map();

const els = {
  langBtn: document.getElementById("langBtn"),
  bankrollValue: document.getElementById("bankrollValue"),
  betValue: document.getElementById("betValue"),
  remainValue: document.getElementById("remainValue"),
  seedValue: document.getElementById("seedValue"),
  dealBtn: document.getElementById("dealBtn"),
  nextBtn: document.getElementById("nextBtn"),
  dealerCards: document.getElementById("dealerCards"),
  playerHands: document.getElementById("playerHands"),
  dealerTotal: document.getElementById("dealerTotal"),
  playerTotal: document.getElementById("playerTotal"),
  analysisPanel: document.getElementById("analysisPanel"),
  analysisSummary: document.getElementById("analysisSummary"),
  analysisBody: document.getElementById("analysisBody"),
  decisionLog: document.getElementById("decisionLog"),
  logBody: document.getElementById("logBody"),
  roundReview: document.getElementById("roundReview"),
  reviewBody: document.getElementById("reviewBody"),
  sessionBody: document.getElementById("sessionBody"),
  outcomeBanner: document.getElementById("outcomeBanner"),
  hitBtn: document.getElementById("hitBtn"),
  standBtn: document.getElementById("standBtn"),
  doubleBtn: document.getElementById("doubleBtn"),
  splitBtn: document.getElementById("splitBtn"),
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function applyI18n() {
  document.documentElement.lang = lang;
  document.title = t(lang, "title");
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = t(lang, node.getAttribute("data-i18n"));
  });
  els.langBtn.textContent = t(lang, "langToggle");
}

function setLang(next) {
  lang = resolveLang(next);
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* ignore */ }
  applyI18n();
  render();
  if (table.lastAnalysis && !els.analysisPanel.hidden) showAnalysis(table.lastAnalysis);
}

function ensureWorker() {
  if (worker || typeof Worker === "undefined") return worker;
  try {
    worker = new Worker(new URL("./ev-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = (event) => {
      const { id, result, error } = event.data || {};
      const waiter = workerWaiters.get(id);
      if (!waiter) return;
      workerWaiters.delete(id);
      if (error) waiter.reject(new Error(error));
      else waiter.resolve(result);
    };
    worker.onerror = () => {
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

function analyzeAsync(context) {
  const active = ensureWorker();
  if (!active) {
    return Promise.resolve(analyzer.analyzeDecision(context));
  }
  const id = ++workerSeq;
  return new Promise((resolve, reject) => {
    workerWaiters.set(id, { resolve, reject });
    active.postMessage({ id, context });
  }).catch(() => analyzer.analyzeDecision(context));
}

function contextKey(context) {
  return JSON.stringify(context);
}

async function prefetchAnalysis() {
  if (table.phase !== "player") {
    hiddenAnalysis = null;
    return;
  }
  const token = ++analysisToken;
  const context = table.analysisContext();
  const key = contextKey(context);
  hiddenAnalysis = { key, promise: analyzeAsync(context), result: null };
  try {
    const result = await hiddenAnalysis.promise;
    if (token !== analysisToken) return;
    hiddenAnalysis.result = result;
  } catch {
    if (token !== analysisToken) return;
    hiddenAnalysis = null;
  }
}

async function takeAnalysis() {
  const context = table.analysisContext();
  const key = contextKey(context);
  if (hiddenAnalysis && hiddenAnalysis.key === key) {
    if (hiddenAnalysis.result) return hiddenAnalysis.result;
    return hiddenAnalysis.promise;
  }
  return analyzeAsync(context);
}

function cardNode(card, { hidden = false, reveal = false } = {}) {
  const node = document.createElement("div");
  node.className = `card ${card.color}${hidden ? " hole" : ""}${reveal ? " hole is-revealed" : ""}`;
  node.dataset.cardId = String(card.id);
  node.dataset.testid = hidden ? "hole-card" : "playing-card";
  if (hidden && !reveal) {
    node.setAttribute("aria-label", t(lang, "hidden"));
    node.innerHTML = `<span class="rank">?</span><span class="suit"></span>`;
  } else {
    node.innerHTML = `<span class="rank">${card.rank}</span><span class="suit">${card.suit}</span>`;
  }
  return node;
}

function collectCardNodes(root) {
  return new Map([...root.querySelectorAll(".card")].map((node) => [node.dataset.cardId, node]));
}

function paintCards(container, cards, { hideHole = false, revealHole = false, pool = null } = {}) {
  const existing = pool || collectCardNodes(container);
  const nextIds = new Set(cards.map((card) => String(card.id)));
  for (const node of [...container.querySelectorAll(".card")]) {
    if (!nextIds.has(node.dataset.cardId)) node.remove();
  }
  cards.forEach((card, index) => {
    const isHole = hideHole && index === 1;
    let node = existing.get(String(card.id));
    const shouldReveal = revealHole && index === 1;
    if (!node) {
      node = cardNode(card, { hidden: isHole, reveal: shouldReveal });
      existing.set(String(card.id), node);
      container.appendChild(node);
      requestAnimationFrame(() => node.classList.add("is-in"));
      return;
    }
    if (node.parentElement !== container) container.appendChild(node);
    if (shouldReveal && node.classList.contains("hole") && !node.classList.contains("is-revealed") && !node.classList.contains("is-revealing")) {
      node.classList.remove("is-in");
      node.classList.add("is-revealing");
      node.innerHTML = `<span class="rank">${card.rank}</span><span class="suit">${card.suit}</span>`;
      node.dataset.testid = "playing-card";
      node.dataset.reveal = "fade";
      requestAnimationFrame(() => {
        node.classList.add("is-revealed", card.color, "is-in");
        node.classList.remove("is-revealing");
      });
    }
    if (!node.classList.contains("is-in") && !node.classList.contains("is-revealing")) {
      requestAnimationFrame(() => node.classList.add("is-in"));
    }
  });
}

function totalText(cards, { hideHole = false, fromSplit = false } = {}) {
  if (!cards.length) return "";
  if (hideHole) {
    const up = evaluateCards([cards[0]]);
    return `${t(lang, "total")} ${up.total} + ?`;
  }
  const info = describeHandTotal(cards, { fromSplit });
  if (info.naturalBlackjack) return t(lang, "blackjack");
  if (info.busted) return `${t(lang, "bust")} ${info.total}`;
  return `${info.soft ? t(lang, "soft") : t(lang, "hard")} ${info.total}`;
}

function hideAnalysisPanel() {
  els.analysisPanel.classList.remove("is-visible");
  els.analysisPanel.hidden = true;
  els.analysisPanel.dataset.visible = "false";
}

function showAnalysis(entry) {
  const report = entry.analysis;
  const chosenEv = report.actions[entry.action].ev;
  const cost = evCost(chosenEv, report.bestEv);
  const costText = Math.abs(cost) < 5e-4 ? t(lang, "optimalCost") : t(lang, "costLabel", { value: formatEv(cost) });
  els.analysisSummary.textContent = `${t(lang, "chosen")}：${actionLabel(lang, entry.action)} ｜ ${t(lang, "optimal")}：${actionLabel(lang, report.optimal)} ｜ ${t(lang, "evCost")}：${costText}`;
  els.analysisBody.innerHTML = report.legal.map((action) => {
    const row = report.actions[action];
    const classes = [
      action === entry.action ? "is-chosen" : "",
      action === report.optimal ? "is-optimal" : "",
    ].filter(Boolean).join(" ");
    const tags = [
      action === entry.action ? `<span class="tag">${t(lang, "chosen")}</span>` : "",
      action === report.optimal ? `<span class="tag">${t(lang, "optimal")}</span>` : "",
    ].join("");
    return `<tr class="${classes}" data-action="${action}">
      <td><div class="action-cell"><span class="action-name">${actionLabel(lang, action)}</span>${tags ? `<span class="tag-row">${tags}</span>` : ""}</div></td>
      <td>${formatPct(row.win)}</td>
      <td>${formatPct(row.push)}</td>
      <td>${formatPct(row.lose)}</td>
      <td>${formatPct(row.bust)}</td>
      <td>${formatEv(row.ev)}</td>
    </tr>`;
  }).join("");
  els.analysisPanel.hidden = false;
  els.analysisPanel.dataset.visible = "pending";
  requestAnimationFrame(() => {
    els.analysisPanel.classList.add("is-visible");
    els.analysisPanel.dataset.visible = "true";
  });
}

function renderLog() {
  if (!table.decisionLog.length) {
    els.decisionLog.hidden = true;
    return;
  }
  els.decisionLog.hidden = false;
  els.logBody.innerHTML = table.decisionLog.map((entry, index) => {
    const costText = Math.abs(entry.cost) < 5e-4 ? t(lang, "optimalCost") : t(lang, "costLabel", { value: formatEv(entry.cost) });
    return `<div class="log-item" data-log-index="${index}">
      ${index + 1}. ${actionLabel(lang, entry.action)} ｜ ${t(lang, "optimal")} ${actionLabel(lang, entry.optimal)} ｜ ${costText}
    </div>`;
  }).join("");
}

function outcomeText() {
  const review = table.roundReview;
  if (!review) return "";
  if (review.results.some((item) => item.result === "blackjack")) return t(lang, "outcomeBlackjack");
  if (review.payout > 0) return t(lang, "outcomeWin");
  if (review.payout < 0) {
    if (review.results.every((item) => item.total > 21)) return t(lang, "outcomeBust");
    return t(lang, "outcomeLose");
  }
  return t(lang, "outcomePush");
}

function renderReview() {
  if (table.phase !== "review" || !table.roundReview) {
    els.roundReview.classList.remove("is-visible");
    els.roundReview.hidden = true;
    els.outcomeBanner.classList.remove("is-visible");
    els.outcomeBanner.hidden = true;
    return;
  }
  const review = table.roundReview;
  els.outcomeBanner.hidden = false;
  els.outcomeBanner.textContent = `${outcomeText()} ｜ ${review.payout > 0 ? "+" : ""}${review.payout}`;
  els.roundReview.hidden = false;
  const rate = review.decisions ? `${review.optimal}/${review.decisions}` : "—";
  els.reviewBody.innerHTML = `
    <div class="stat"><span>${t(lang, "dealer")}</span><strong>${review.dealerTotal}</strong></div>
    <div class="stat"><span>${t(lang, "profit")}</span><strong>${review.payout}</strong></div>
    <div class="stat"><span>${t(lang, "optimalRate")}</span><strong>${rate}</strong></div>
    <div class="stat"><span>${t(lang, "evCost")}</span><strong>${formatEv(review.evCost)}</strong></div>
  `;
  requestAnimationFrame(() => {
    els.outcomeBanner.classList.add("is-visible");
    els.roundReview.classList.add("is-visible");
  });
}

function renderSession() {
  const s = table.session;
  const rate = s.decisions ? `${Math.round((s.optimalDecisions / s.decisions) * 100)}%` : "—";
  els.sessionBody.innerHTML = `
    <div class="stat"><span>${t(lang, "handsPlayed")}</span><strong>${s.hands}</strong></div>
    <div class="stat"><span>${t(lang, "decisions")}</span><strong>${s.decisions}</strong></div>
    <div class="stat"><span>${t(lang, "optimalRate")}</span><strong>${rate}</strong></div>
    <div class="stat"><span>${t(lang, "sessionEv")}</span><strong>${formatEv(s.evCostTotal)}</strong></div>
  `;
}

function clearTableCards() {
  els.dealerCards.innerHTML = "";
  els.playerHands.innerHTML = "";
}

function renderHands() {
  const snap = table.snapshot();
  if (!snap.playerHands.length && !snap.dealerCards.length) {
    clearTableCards();
    els.dealerTotal.textContent = "";
    els.playerTotal.textContent = "";
    return;
  }

  paintCards(els.dealerCards, snap.dealerCards, {
    hideHole: snap.holeHidden,
    revealHole: !snap.holeHidden,
  });
  els.dealerTotal.textContent = totalText(snap.dealerCards, { hideHole: snap.holeHidden });

  const pool = collectCardNodes(els.playerHands);
  snap.playerHands.forEach((hand, index) => {
    let block = els.playerHands.children[index];
    if (!block) {
      block = document.createElement("div");
      block.className = "hand-block";
      block.dataset.handIndex = String(index);
      const label = document.createElement("div");
      label.className = "seat-label";
      const cards = document.createElement("div");
      cards.className = "cards";
      block.append(label, cards);
      els.playerHands.appendChild(block);
    }
    block.className = `hand-block${index === snap.activeHand && snap.phase === "player" ? " is-active" : ""}`;
    const label = block.querySelector(".seat-label");
    label.innerHTML = `<span>${t(lang, "handN", { n: index + 1 })}</span><span>${totalText(hand.cards, { fromSplit: hand.fromSplit })}</span>`;
    paintCards(block.querySelector(".cards"), hand.cards, { pool });
  });
  while (els.playerHands.children.length > snap.playerHands.length) {
    els.playerHands.lastElementChild.remove();
  }
  const active = snap.playerHands[Math.min(snap.activeHand, Math.max(snap.playerHands.length - 1, 0))];
  els.playerTotal.textContent = active ? totalText(active.cards, { fromSplit: active.fromSplit }) : "";
}

function renderControls() {
  const snap = table.snapshot();
  els.bankrollValue.textContent = String(snap.bankroll);
  els.betValue.textContent = String(snap.bet);
  els.remainValue.textContent = `${snap.remaining} / ${snap.shoeSize}`;
  els.seedValue.textContent = snap.seed == null ? "—" : String(snap.seed);
  document.querySelectorAll("[data-decks]").forEach((btn) => {
    btn.classList.toggle("is-on", Number(btn.dataset.decks) === snap.decks);
    btn.disabled = snap.phase !== "betting" && snap.phase !== "review";
  });
  document.querySelectorAll("[data-bet]").forEach((btn) => {
    btn.classList.toggle("is-on", Number(btn.dataset.bet) === snap.bet);
    btn.disabled = snap.phase !== "betting" && snap.phase !== "review";
  });
  const betting = snap.phase === "betting";
  const review = snap.phase === "review";
  els.dealBtn.hidden = !betting;
  els.nextBtn.hidden = !review;
  const legal = new Set(snap.legalActions);
  const canAct = snap.phase === "player" && !busy;
  els.hitBtn.disabled = !canAct || !legal.has("hit");
  els.standBtn.disabled = !canAct || !legal.has("stand");
  els.doubleBtn.disabled = !canAct || !legal.has("double");
  els.splitBtn.disabled = !canAct || !legal.has("split");
}

function render() {
  applyI18n();
  renderHands();
  renderControls();
  renderLog();
  renderReview();
  renderSession();
}

async function onDeal() {
  if (busy) return;
  if (table.phase === "review") table.nextRound();
  if (table.phase !== "betting") return;
  busy = true;
  hideAnalysisPanel();
  els.outcomeBanner.hidden = true;
  els.roundReview.hidden = true;
  clearTableCards();
  table.deal();
  render();
  await sleep(fadeMs);
  busy = false;
  render();
  prefetchAnalysis();
}

async function onAction(action) {
  if (busy || table.phase !== "player") return;
  if (!table.legalActions().includes(action)) return;
  busy = true;
  renderControls();
  const analysis = await takeAnalysis();
  const { analysis: entry } = table.act(action, analysis);
  hiddenAnalysis = null;
  render();
  showAnalysis(entry);
  await sleep(fadeMs);
  busy = false;
  render();
  if (table.phase === "player") prefetchAnalysis();
}

async function onNext() {
  if (busy) return;
  table.nextRound();
  hideAnalysisPanel();
  clearTableCards();
  render();
}

els.langBtn.addEventListener("click", () => setLang(lang === "en" ? "zh-HK" : "en"));
els.dealBtn.addEventListener("click", onDeal);
els.nextBtn.addEventListener("click", onNext);
document.querySelectorAll("[data-action]").forEach((btn) => {
  btn.addEventListener("click", () => onAction(btn.dataset.action));
});
document.querySelectorAll("[data-decks]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (table.phase !== "betting" && table.phase !== "review") return;
    if (table.phase === "review") table.nextRound();
    table.setDecks(Number(btn.dataset.decks));
    render();
  });
});
document.querySelectorAll("[data-bet]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (table.phase !== "betting" && table.phase !== "review") return;
    if (table.phase === "review") table.nextRound();
    if (!table.setBet(Number(btn.dataset.bet))) {
      els.outcomeBanner.hidden = false;
      els.outcomeBanner.textContent = t(lang, "insufficient");
    }
    render();
  });
});

applyI18n();
render();
hideAnalysisPanel();

window.__BLACKJACK__ = {
  table,
  getLang: () => lang,
  getHiddenAnalysis: () => hiddenAnalysis,
};
