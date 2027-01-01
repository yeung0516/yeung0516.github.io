// Shared budgets. Every visitor reads KV; only the scheduled Worker and the
// authenticated refresh path call upstream, and they share these counters.
// Limits sit inside the published free-tier caps.

export const BUDGETS = {
  // FRED documents 120 requests per minute per key.
  fred: [
    { kind: "minute", limit: 20 },
    { kind: "day", limit: 80 },
  ],
  // Finnhub documents 60 requests per minute on the free plan.
  finnhub: [
    { kind: "minute", limit: 20 },
    { kind: "day", limit: 80 },
  ],
  // FMP Basic documents 250 calls per day. Institutional 13F is not on that plan.
  fmp: [
    { kind: "minute", limit: 10 },
    { kind: "day", limit: 200 },
  ],
  // Massive/Polygon Basic documents 5 requests per minute for an unsubscribed asset class.
  polygon: [
    { kind: "minute", limit: 4 },
    { kind: "day", limit: 40 },
  ],
  // The task's SerpAPI ceiling is 100 searches/month. The public pricing page
  // has also shown 250. This Worker stops at 40 either way.
  serpapi: [
    { kind: "month", limit: 40 },
  ],
  cnn: [
    { kind: "day", limit: 4 },
  ],
  stocktwits: [
    { kind: "hour", limit: 4 },
    { kind: "day", limit: 12 },
  ],
  reddit: [
    { kind: "minute", limit: 2 },
    { kind: "day", limit: 8 },
  ],
  yahoo: [
    { kind: "hour", limit: 6 },
    { kind: "day", limit: 24 },
  ],
  shiller: [
    { kind: "day", limit: 2 },
  ],
  treasury: [
    { kind: "day", limit: 4 },
  ],
  nyfed: [
    { kind: "day", limit: 4 },
  ],
  umich: [
    { kind: "day", limit: 2 },
  ],
  capeCsv: [
    { kind: "day", limit: 4 },
  ],
  // One wake reads breadth, weekly capital flow, and a single backup.
  marketData: [
    { kind: "day", limit: 12 },
  ],
};

export function windowStart(now, kind) {
  const date = now instanceof Date ? now : new Date(now);
  const iso = date.toISOString();
  if (kind === "minute") return iso.slice(0, 16);
  if (kind === "hour") return iso.slice(0, 13);
  if (kind === "day") return iso.slice(0, 10);
  if (kind === "month") return iso.slice(0, 7);
  throw new Error(`Unknown budget window: ${kind}`);
}

export async function tryConsume(db, provider, now) {
  const rules = BUDGETS[provider];
  if (!rules) throw new Error(`No budget configured for ${provider}`);
  const when = now instanceof Date ? now : new Date(now);

  for (const rule of rules) {
    const start = windowStart(when, rule.kind);
    const row = await db
      .prepare("SELECT count AS count FROM api_usage WHERE provider = ? AND window_kind = ? AND window_start = ?")
      .bind(provider, rule.kind, start)
      .first();
    if (row && Number(row.count) >= rule.limit) {
      return { ok: false, provider, kind: rule.kind, limit: rule.limit, used: Number(row.count) };
    }
  }

  for (const rule of rules) {
    const start = windowStart(when, rule.kind);
    await db
      .prepare(`INSERT INTO api_usage (provider, window_kind, window_start, count)
        VALUES (?, ?, ?, 1)
        ON CONFLICT(provider, window_kind, window_start)
        DO UPDATE SET count = count + 1`)
      .bind(provider, rule.kind, start)
      .run();
  }

  return { ok: true, provider };
}

export async function usageSummary(db) {
  const result = await db
    .prepare("SELECT provider, window_kind, window_start, count FROM api_usage ORDER BY window_start DESC, provider ASC LIMIT 200")
    .all();
  return result?.results || result?.rows || [];
}

export async function pruneUsage(db, now) {
  const when = now instanceof Date ? now : new Date(now);
  const cutoff = new Date(when.getTime() - 40 * 86400000).toISOString().slice(0, 10);
  await db
    .prepare("DELETE FROM api_usage WHERE window_kind IN ('minute', 'hour', 'day') AND window_start < ?")
    .bind(cutoff)
    .run();
}
