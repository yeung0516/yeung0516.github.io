import { clampScore } from "./scoring.js";

// Short, explicit word lists. A hit is a whole word or hyphenated phrase,
// not a substring, so "rip" is not inferred from "strip".
const BEARISH = [
  "crash",
  "recession",
  "selloff",
  "sell-off",
  "panic",
  "bankruptcy",
  "layoff",
  "layoffs",
  "plunge",
  "collapse",
  "crisis",
  "bearish",
  "downgrade",
  "default",
];

const BULLISH = [
  "rally",
  "breakout",
  "bullish",
  "upgrade",
  "squeeze",
  "moon",
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function termPresent(text, term) {
  const body = String(text || "");
  const pattern = term.includes("-")
    ? escapeRegExp(term).replace("-", "[- ]")
    : escapeRegExp(term);
  return new RegExp(`(?:^|[^a-z])${pattern}(?:$|[^a-z])`, "i").test(body);
}

export function scoreText(text) {
  let bear = 0;
  let bull = 0;
  for (const term of BEARISH) if (termPresent(text, term)) bear += 1;
  for (const term of BULLISH) if (termPresent(text, term)) bull += 1;
  return { bear, bull };
}

export function scorePosts(posts) {
  let bear = 0;
  let bull = 0;
  for (const post of posts || []) {
    const scored = scoreText(post);
    bear += scored.bear;
    bull += scored.bull;
  }
  if (bear + bull < 3) return null;
  return {
    bear,
    bull,
    score: clampScore((bear / (bear + bull)) * 100),
  };
}

export function scoreStocktwits({ bull = 0, bear = 0 } = {}) {
  const labeled = bull + bear;
  if (labeled < 5) return null;
  return clampScore((bear / labeled) * 100);
}

export function averageScores(scores) {
  const usable = (scores || []).filter((score) => Number.isFinite(score));
  if (!usable.length) return null;
  return clampScore(usable.reduce((sum, score) => sum + score, 0) / usable.length);
}
