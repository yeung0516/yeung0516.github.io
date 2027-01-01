import {
  CRON,
  EVENT_PAGE_LIMIT,
  KALSHI_API,
  MARKET_PAGE_LIMIT,
  MAX_BODY_CHARS,
  NEW_WINDOW_MS,
  OPEN_PAGE_LIMIT,
  POLYMARKET_API,
  POLY_HEAD_LIMIT,
  POLY_LISTED_LIMIT,
  POLY_PENDING_RETENTION_MS,
  RECURRING_NEW_RETENTION_MS,
  SERIES_LOOKUPS_PER_RUN,
  USER_AGENT,
} from "./config.js";
import {
  classifyDroppedPending,
  classifyKalshiOpenMarket,
  classifyKalshiUnopenedEvent,
  classifyKalshiUnopenedMarket,
  classifyPolymarketEvent,
  foldByEvent,
} from "./classify.js";
import {
  acquireLease,
  applyDropped,
  cleanupAbuse,
  clearSeenPages,
  enqueueSeries,
  expireNewMarkets,
  listActivePending,
  loadSeenPages,
  loadSeriesForTickers,
  readCrawl,
  releaseLease,
  saveIdentities,
  saveSeenPage,
  saveSeriesBatch,
  saveTimes,
  takeSeriesQueue,
  writeCrawl,
} from "./store.js";

// Odd quarter-hours read the non-recurring Polymarket page. Even ones read
// the newest keyset page. The choice is the clock, not a meta row.
export function polymarketListedSlot(nowMs) {
  return Math.floor(nowMs / 900000) % 2 === 1;
}

const MIN_SEEN_TO_DROP = 25;
const MIN_PENDING_TO_GUARD = 1000;

export class RateLimited extends Error {
  constructor() {
    super("rate_limited");
    this.name = "RateLimited";
  }
}

export async function fetchJson(url, { fetchImpl, sleep }) {
  const pull = () => fetchImpl(url, {
    headers: {
      accept: "application/json",
      "user-agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(12000),
  });
  let response = await pull();
  if (response.status === 429) {
    await sleep(1000);
    response = await pull();
    if (response.status === 429) throw new RateLimited();
  }
  const text = await response.text();
  if (text.length > MAX_BODY_CHARS) {
    return { status: response.status, data: null, error: "payload_too_large" };
  }
  if (!response.ok) {
    return { status: response.status, data: null, error: `http_${response.status}` };
  }
  try {
    return { status: response.status, data: JSON.parse(text), error: null };
  } catch {
    return { status: response.status, data: null, error: "invalid_json" };
  }
}

function seriesFor(map, seriesKey) {
  if (!seriesKey || !map) return null;
  return map.get(seriesKey) || null;
}

function noteSeries(deps, seriesKey) {
  if (!seriesKey || deps.seriesMap?.has(seriesKey)) return;
  deps.missingSeries.add(seriesKey);
}

function kalshiSeriesTicker(item) {
  const series = typeof item?.series_ticker === "string" ? item.series_ticker.trim() : "";
  if (series) return series;
  const eventTicker = typeof item?.event_ticker === "string" ? item.event_ticker : "";
  return eventTicker.split("-")[0] || "";
}

async function rememberSeries(deps, tickers) {
  const need = [...new Set((tickers || []).filter((ticker) => ticker && !deps.seriesSeen.has(ticker)))];
  if (!need.length) return;
  for (const ticker of need) deps.seriesSeen.add(ticker);
  const found = await loadSeriesForTickers(deps.db, need);
  for (const [ticker, row] of found) deps.seriesMap.set(ticker, row);
}

async function step(deps, feed, fn) {
  try {
    const result = await fn();
    deps.steps.push({ feed, ...result });
    console.log(JSON.stringify({
      event: "collect_step",
      feed,
      ok: Boolean(result?.ok),
      rows: result?.rows || 0,
      error: result?.error || null,
    }));
  } catch (error) {
    if (error instanceof RateLimited || error?.name === "RateLimited") throw error;
    const message = String(error?.message || "error").slice(0, 120);
    deps.steps.push({ feed, ok: false, error: message });
    console.log(JSON.stringify({ event: "collect_step_failed", feed, message }));
  }
}

async function collectKalshiOpen(deps) {
  const minCreated = Math.floor((deps.nowMs - NEW_WINDOW_MS) / 1000);
  const url = new URL(`${KALSHI_API}/markets`);
  url.searchParams.set("status", "open");
  url.searchParams.set("limit", String(OPEN_PAGE_LIMIT));
  url.searchParams.set("mve_filter", "exclude");
  url.searchParams.set("min_created_ts", String(minCreated));
  const result = await fetchJson(url, deps);
  if (result.error) {
    await writeCrawl(deps.db, "kalshi_open_recent", {
      last_http_status: result.status,
      last_error: result.error,
    }, deps.nowIso);
    return { ok: false, error: result.error, httpStatus: result.status };
  }
  const markets = Array.isArray(result.data?.markets) ? result.data.markets : [];
  await rememberSeries(deps, markets.map((market) => kalshiSeriesTicker(market)));
  const rows = foldByEvent(markets.map((market) => {
    const eventTicker = typeof market?.event_ticker === "string" ? market.event_ticker : "";
    return classifyKalshiOpenMarket(market, seriesFor(deps.seriesMap, eventTicker.split("-")[0]), deps.nowMs);
  }).filter(Boolean));
  for (const row of rows) noteSeries(deps, row.seriesKey);
  const saved = await saveTimes(deps.db, rows, deps.nowIso, deps.seriesMap);
  await writeCrawl(deps.db, "kalshi_open_recent", {
    cursor: "",
    last_http_status: result.status,
    last_error: null,
    last_success_at: deps.nowIso,
  }, deps.nowIso);
  return { ok: true, rows: saved, httpStatus: result.status };
}

async function collectKalshiEvents(deps) {
  const state = await readCrawl(deps.db, "kalshi_unopened_events");
  const url = new URL(`${KALSHI_API}/events`);
  url.searchParams.set("status", "unopened");
  url.searchParams.set("limit", String(EVENT_PAGE_LIMIT));
  url.searchParams.set("with_nested_markets", "false");
  if (state.cursor) url.searchParams.set("cursor", state.cursor);
  const result = await fetchJson(url, deps);
  if (result.error) {
    await writeCrawl(deps.db, "kalshi_unopened_events", {
      last_http_status: result.status,
      last_error: result.error,
    }, deps.nowIso);
    return { ok: false, error: result.error, httpStatus: result.status };
  }
  const events = Array.isArray(result.data?.events) ? result.data.events : [];
  await rememberSeries(deps, events.map((event) => kalshiSeriesTicker(event)));
  const rows = events.map((event) => classifyKalshiUnopenedEvent(
    event,
    seriesFor(deps.seriesMap, event?.series_ticker || String(event?.event_ticker || "").split("-")[0]),
  )).filter(Boolean);
  for (const row of rows) noteSeries(deps, row.seriesKey);
  const generation = Number(state.generation || 1);
  const pageIndex = Number(state.pages_done || 0);
  await saveIdentities(deps.db, rows, deps.nowIso, generation, deps.seriesMap);
  const cursor = typeof result.data?.cursor === "string" ? result.data.cursor : "";
  let nextGeneration = generation;
  let pagesDone = pageIndex + 1;
  await saveSeenPage(deps.db, generation, pageIndex, rows.map((row) => row.id));
  if (!cursor) {
    const seen = await loadSeenPages(deps.db, generation, pageIndex + 1);
    const pending = seen ? await listActivePending(deps.db) : [];
    const suspiciouslySmall = seen && seen.size < MIN_SEEN_TO_DROP && pending.length > MIN_PENDING_TO_GUARD;
    if (seen && !suspiciouslySmall) {
      const dropped = pending
        .filter((row) => !seen.has(row.id))
        .map((row) => classifyDroppedPending(row, deps.nowMs));
      await applyDropped(deps.db, dropped, deps.nowIso);
    } else if (suspiciouslySmall) {
      console.log(JSON.stringify({
        event: "collect_drop_skipped",
        seen: seen.size,
        pending: pending.length,
      }));
    }
    await clearSeenPages(deps.db, generation, pageIndex + 1);
    nextGeneration += 1;
    pagesDone = 0;
  }
  await writeCrawl(deps.db, "kalshi_unopened_events", {
    cursor,
    generation: nextGeneration,
    pages_done: pagesDone,
    last_http_status: result.status,
    last_error: null,
    last_success_at: deps.nowIso,
  }, deps.nowIso);
  return { ok: true, rows: rows.length, httpStatus: result.status, completed: !cursor };
}

async function collectKalshiMarkets(deps, head) {
  const feed = head ? "kalshi_unopened_markets_head" : "kalshi_unopened_markets_backfill";
  const state = await readCrawl(deps.db, feed);
  const url = new URL(`${KALSHI_API}/markets`);
  url.searchParams.set("status", "unopened");
  url.searchParams.set("limit", String(MARKET_PAGE_LIMIT));
  url.searchParams.set("mve_filter", "exclude");
  if (!head && state.cursor) url.searchParams.set("cursor", state.cursor);
  const result = await fetchJson(url, deps);
  if (result.error) {
    await writeCrawl(deps.db, feed, {
      last_http_status: result.status,
      last_error: result.error,
    }, deps.nowIso);
    return { ok: false, error: result.error, httpStatus: result.status };
  }
  const markets = Array.isArray(result.data?.markets) ? result.data.markets : [];
  await rememberSeries(deps, markets.map((market) => kalshiSeriesTicker(market)));
  const rows = foldByEvent(markets.map((market) => {
    const eventTicker = typeof market?.event_ticker === "string" ? market.event_ticker : "";
    return classifyKalshiUnopenedMarket(market, seriesFor(deps.seriesMap, eventTicker.split("-")[0]));
  }).filter(Boolean));
  for (const row of rows) noteSeries(deps, row.seriesKey);
  const saved = await saveTimes(deps.db, rows, deps.nowIso, deps.seriesMap);
  const cursor = head ? "" : (typeof result.data?.cursor === "string" ? result.data.cursor : "");
  await writeCrawl(deps.db, feed, {
    cursor,
    pages_done: cursor ? Number(state.pages_done || 0) + 1 : 0,
    last_http_status: result.status,
    last_error: null,
    last_success_at: deps.nowIso,
  }, deps.nowIso);
  return { ok: true, rows: saved, httpStatus: result.status };
}

async function collectPolymarket(deps, listed) {
  const feed = listed ? "polymarket_listed" : "polymarket_head";
  const tag = String(deps.env.POLYMARKET_RECURRING_TAG_ID || "");
  const url = new URL(listed ? `${POLYMARKET_API}/events` : `${POLYMARKET_API}/events/keyset`);
  url.searchParams.set("limit", String(listed ? POLY_LISTED_LIMIT : POLY_HEAD_LIMIT));
  url.searchParams.set("order", "createdAt");
  url.searchParams.set("ascending", "false");
  if (listed) {
    url.searchParams.set("closed", "false");
    if (/^\d{1,12}$/.test(tag)) url.searchParams.set("exclude_tag_id", tag);
  }
  const result = await fetchJson(url, deps);
  if (result.error) {
    await writeCrawl(deps.db, feed, {
      last_http_status: result.status,
      last_error: result.error,
    }, deps.nowIso);
    return { ok: false, error: result.error, httpStatus: result.status };
  }
  const events = Array.isArray(result.data) ? result.data : (Array.isArray(result.data?.events) ? result.data.events : []);
  const rows = events.map((event) => classifyPolymarketEvent(event, deps.nowMs)).filter(Boolean);
  await saveIdentities(deps.db, rows, deps.nowIso, 0, deps.seriesMap);
  await writeCrawl(deps.db, feed, {
    cursor: "",
    last_http_status: result.status,
    last_error: null,
    last_success_at: deps.nowIso,
  }, deps.nowIso);
  return { ok: true, rows: rows.length, httpStatus: result.status, pending: rows.filter((row) => row.status === "pending").length };
}

async function collectSeries(deps) {
  const discovered = [...deps.missingSeries].filter((ticker) => ticker && !deps.seriesMap.has(ticker));
  if (discovered.length) await enqueueSeries(deps.db, discovered);
  const tickers = await takeSeriesQueue(deps.db, SERIES_LOOKUPS_PER_RUN);
  const ready = [];
  let failure = null;
  for (const ticker of tickers) {
    const url = `${KALSHI_API}/series/${encodeURIComponent(ticker)}`;
    const result = await fetchJson(url, deps);
    if (result.error === "http_429") {
      failure = { rateLimited: true };
      break;
    }
    if (result.error && result.status >= 500) {
      failure = { error: result.error, status: result.status };
      break;
    }
    const series = result.data?.series || {};
    const row = {
      ticker,
      category: typeof series.category === "string" ? series.category : "",
      frequency: typeof series.frequency === "string" ? series.frequency : "",
      title: typeof series.title === "string" ? series.title : "",
    };
    ready.push(row);
    if (deps.seriesMap) deps.seriesMap.set(ticker, row);
  }
  // Both lookups in this wake share one active-market scan.
  if (ready.length) await saveSeriesBatch(deps.db, ready, deps.nowIso);
  if (failure?.rateLimited) throw new RateLimited();
  if (failure) {
    await writeCrawl(deps.db, "kalshi_series", {
      last_http_status: failure.status,
      last_error: failure.error,
    }, deps.nowIso);
    return { ok: false, error: failure.error, httpStatus: failure.status, rows: ready.length };
  }
  await writeCrawl(deps.db, "kalshi_series", {
    last_http_status: tickers.length ? 200 : null,
    last_error: null,
    last_success_at: deps.nowIso,
  }, deps.nowIso);
  return { ok: true, rows: ready.length };
}

export async function runCollection(env, options = {}) {
  const db = env?.DB;
  if (!db) return { ok: false, error: "database_missing", steps: [] };
  const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fetchImpl = options.fetchImpl || fetch;
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const expiry = nowMs + 120000;
  const leased = await acquireLease(db, expiry, nowMs);
  if (!leased) return { ok: true, skipped: true, reason: "lease", steps: [] };

  const steps = [];
  let rateLimited = false;
  try {
    const seriesMap = new Map();
    const deps = { env, db, nowMs, nowIso, fetchImpl, sleep, seriesMap, seriesSeen: new Set(), steps, missingSeries: new Set() };
    const listed = polymarketListedSlot(nowMs);
    try {
      await step(deps, "kalshi_open_recent", () => collectKalshiOpen(deps));
      await step(deps, "kalshi_unopened_events", () => collectKalshiEvents(deps));
      await step(deps, "kalshi_unopened_markets_head", () => collectKalshiMarkets(deps, true));
      await step(deps, "kalshi_unopened_markets_backfill", () => collectKalshiMarkets(deps, false));
      await step(deps, listed ? "polymarket_listed" : "polymarket_head", () => collectPolymarket(deps, listed));
      await step(deps, "kalshi_series", () => collectSeries(deps));
    } catch (error) {
      if (!(error instanceof RateLimited) && error?.name !== "RateLimited") throw error;
      rateLimited = true;
      steps.push({ feed: "rate_limit", ok: false, error: "http_429" });
      console.log(JSON.stringify({ event: "collect_rate_limited" }));
    }
    const polymarketOk = steps.some((item) => item.feed.startsWith("polymarket") && item.ok);
    await expireNewMarkets(db, {
      recurringBefore: new Date(nowMs - RECURRING_NEW_RETENTION_MS).toISOString(),
      otherBefore: new Date(nowMs - NEW_WINDOW_MS).toISOString(),
      pendingBefore: new Date(nowMs - POLY_PENDING_RETENTION_MS).toISOString(),
      expirePolymarketPending: polymarketOk,
    }, nowIso);
    await cleanupAbuse(db, nowMs);
    console.log(JSON.stringify({
      event: "collect_done",
      cron: CRON,
      trigger: options.trigger || "manual",
      rateLimited,
      steps: steps.map((item) => ({ feed: item.feed, ok: Boolean(item.ok), rows: item.rows || 0, error: item.error || null })),
    }));
    return { ok: true, rateLimited, skipped: false, steps };
  } finally {
    await releaseLease(db, expiry);
  }
}
