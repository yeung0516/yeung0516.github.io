// Collection budget. Documented in README.md. Change both together.
export const CRON = "*/15 * * * *";

export const KALSHI_API = "https://api.elections.kalshi.com/trade-api/v2";
export const POLYMARKET_API = "https://gamma-api.polymarket.com";

// Page sizes measured against the public APIs on 2026-12-09:
// 100 Kalshi events ≈ 53 KB, 100 Kalshi markets ≈ 199 KB, JSON.parse under 1 ms in Node.
// Polymarket events with nested markets vary; the non-recurring page is capped
// so a sports card cannot blow the free-plan 10 ms CPU budget.
export const EVENT_PAGE_LIMIT = 200;
export const MARKET_PAGE_LIMIT = 100;
export const OPEN_PAGE_LIMIT = 100;
export const POLY_HEAD_LIMIT = 8;
export const POLY_LISTED_LIMIT = 3;
export const SERIES_LOOKUPS_PER_RUN = 2;

export const NEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
export const RECURRING_NEW_RETENTION_MS = 24 * 60 * 60 * 1000;
export const POLY_PENDING_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_BODY_CHARS = 600_000;

export const USER_AGENT = "yeung0516-prediction-markets/1.0 (+https://yeung0516.github.io/prediction_market.html)";

export const POLYMARKET_PENDING_NOTE =
  "Polymarket's public Gamma API does not return a pending-deployment feed. A Polymarket row is marked pending only when pendingDeployment or deploying is true on an event or market the API actually returned. Parameters such as pending_deployment=true are ignored by Gamma and are not used. An empty Polymarket pending list means those public fields were not set, not that rows were invented.";
