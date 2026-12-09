import { NEW_WINDOW_MS } from "./config.js";
import { earlier, later, normalizeTime } from "./time.js";

const SHORT_FREQUENCIES = new Set([
  "fifteen_min",
  "15min",
  "15m",
  "hourly",
  "hour",
  "daily",
  "day",
  "weekly",
  "week",
]);

const LONG_FREQUENCIES = new Set([
  "one_off",
  "oneoff",
  "one-off",
  "annual",
  "annually",
  "yearly",
  "monthly",
  "quarterly",
  "season",
  "seasonal",
  "custom",
]);

const SHORT_WINDOW_MS = 36 * 60 * 60 * 1000;
const SHORT_WINDOW_CATEGORIES = new Set(["Crypto", "Financials", "Commodities"]);

const POLY_SHORT_RECURRENCE = new Set(["5m", "15m", "1h", "4h", "hourly", "fifteen_min"]);
const POLY_NOISE_TAGS = new Set([
  "recurring",
  "hide-from-new",
  "games",
  "5m",
  "15m",
  "1h",
  "4h",
  "up-or-down",
  "crypto-prices",
]);
const POLY_CATEGORY_TAGS = ["politics", "elections", "economics", "science", "tech", "crypto", "sports", "finance", "commodities", "weather"];

export function clean(value) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function composeTitle(title, subTitle) {
  const main = clean(title);
  const sub = clean(subTitle);
  if (!main) return sub;
  if (!sub || main.toLowerCase().includes(sub.toLowerCase())) return main;
  return `${main} — ${sub}`;
}

export function identityHash(row) {
  const text = [
    row.platform,
    row.nativeId,
    row.title,
    row.category || "",
    row.status,
    row.url,
    row.seriesKey || "",
    row.seriesFrequency || "",
    row.recurringShort ? "1" : "0",
    row.upstreamStatus || "",
  ].join("\u001f");
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function kalshiEventUrl(seriesTicker, eventTicker) {
  const series = clean(seriesTicker).toLowerCase();
  const event = clean(eventTicker).toLowerCase();
  if (!series || !event) return "https://kalshi.com/markets";
  return `https://kalshi.com/markets/${encodeURIComponent(series)}/${encodeURIComponent(event)}`;
}

export function polymarketEventUrl(slug, id) {
  const path = clean(slug) || clean(id);
  if (!path) return "https://polymarket.com/";
  return `https://polymarket.com/event/${encodeURIComponent(path)}`;
}

export function isRecentListing(iso, nowMs, windowMs = NEW_WINDOW_MS) {
  const ms = Date.parse(iso || "");
  if (!Number.isFinite(ms)) return false;
  if (ms > nowMs + 24 * 60 * 60 * 1000) return false;
  return nowMs - ms <= windowMs;
}

export function kalshiRecurringShort({ frequency, seriesTicker, category, openAt, closeAt }) {
  const freq = clean(frequency).toLowerCase();
  if (SHORT_FREQUENCIES.has(freq)) return true;
  if (LONG_FREQUENCIES.has(freq)) return false;
  if (/15m$/i.test(clean(seriesTicker))) return true;
  if (!freq && SHORT_WINDOW_CATEGORIES.has(clean(category)) && openAt && closeAt) {
    const ms = Date.parse(closeAt) - Date.parse(openAt);
    if (Number.isFinite(ms) && ms >= 0 && ms <= SHORT_WINDOW_MS) return true;
  }
  return false;
}

export function classifyKalshiUnopenedEvent(event, seriesMeta) {
  const eventTicker = clean(event?.event_ticker);
  if (!eventTicker || eventTicker.startsWith("KXMVE")) return null;
  const series = clean(event?.series_ticker) || eventTicker.split("-")[0];
  const frequency = clean(seriesMeta?.frequency).toLowerCase();
  const category = clean(event?.category) || clean(seriesMeta?.category);
  const title = composeTitle(event?.title, event?.sub_title);
  if (!title) return null;
  const recurringShort = kalshiRecurringShort({ frequency, seriesTicker: series, category });
  return {
    id: `kalshi:${eventTicker}`,
    platform: "kalshi",
    nativeId: eventTicker,
    title,
    category,
    status: "pending",
    listedAt: null,
    openAt: null,
    closeAt: null,
    url: kalshiEventUrl(series, eventTicker),
    seriesKey: series,
    seriesFrequency: frequency,
    recurringShort,
    upstreamStatus: "unopened",
    seenOnEvents: 1,
  };
}

export function classifyKalshiOpenMarket(market, seriesMeta, nowMs) {
  const eventTicker = clean(market?.event_ticker);
  const ticker = clean(market?.ticker);
  if (!eventTicker || !ticker) return null;
  if (eventTicker.startsWith("KXMVE") || ticker.startsWith("KXMVE")) return null;
  if (market.status !== "active") return null;
  const listedAt = normalizeTime(market.created_time);
  const openAt = normalizeTime(market.open_time);
  if (!isRecentListing(listedAt, nowMs) && !isRecentListing(openAt, nowMs)) return null;
  const series = eventTicker.split("-")[0];
  const frequency = clean(seriesMeta?.frequency).toLowerCase();
  const category = clean(seriesMeta?.category);
  return {
    id: `kalshi:${eventTicker}`,
    platform: "kalshi",
    nativeId: eventTicker,
    title: clean(market.title) || eventTicker,
    category,
    status: "new",
    listedAt,
    openAt,
    closeAt: normalizeTime(market.close_time),
    url: kalshiEventUrl(series, eventTicker),
    seriesKey: series,
    seriesFrequency: frequency,
    recurringShort: kalshiRecurringShort({ frequency, seriesTicker: series, category, openAt, closeAt: normalizeTime(market.close_time) }),
    upstreamStatus: "active",
    seenOnEvents: 0,
  };
}

export function classifyKalshiUnopenedMarket(market, seriesMeta) {
  const eventTicker = clean(market?.event_ticker);
  const ticker = clean(market?.ticker);
  if (!eventTicker || !ticker) return null;
  if (eventTicker.startsWith("KXMVE") || ticker.startsWith("KXMVE")) return null;
  if (market.status && market.status !== "initialized") return null;
  const series = eventTicker.split("-")[0];
  const frequency = clean(seriesMeta?.frequency).toLowerCase();
  const category = clean(seriesMeta?.category);
  const openAt = normalizeTime(market.open_time);
  const closeAt = normalizeTime(market.close_time);
  return {
    id: `kalshi:${eventTicker}`,
    platform: "kalshi",
    nativeId: eventTicker,
    title: clean(market.title) || eventTicker,
    category,
    status: "pending",
    listedAt: normalizeTime(market.created_time),
    openAt,
    closeAt,
    url: kalshiEventUrl(series, eventTicker),
    seriesKey: series,
    seriesFrequency: frequency,
    recurringShort: kalshiRecurringShort({ frequency, seriesTicker: series, category, openAt, closeAt }),
    upstreamStatus: clean(market.status) || "initialized",
    seenOnEvents: 0,
  };
}

export function foldByEvent(rows) {
  const map = new Map();
  for (const row of rows) {
    const prev = map.get(row.id);
    if (!prev) {
      map.set(row.id, { ...row });
      continue;
    }
    map.set(row.id, {
      ...prev,
      listedAt: earlier(prev.listedAt, row.listedAt),
      openAt: earlier(prev.openAt, row.openAt),
      closeAt: later(prev.closeAt, row.closeAt),
    });
  }
  return [...map.values()];
}

function polymarketTags(event) {
  const tags = Array.isArray(event?.tags) ? event.tags : [];
  return tags
    .map((tag) => ({
      slug: clean(tag?.slug).toLowerCase(),
      label: clean(tag?.label || tag?.slug),
    }))
    .filter((tag) => tag.slug || tag.label);
}

function polymarketSeries(event) {
  if (Array.isArray(event?.series)) return event.series[0] || null;
  if (event?.series && typeof event.series === "object") return event.series;
  return null;
}

export function polymarketRecurringShort(event) {
  const tags = polymarketTags(event);
  if (tags.some((tag) => ["recurring", "hide-from-new", "5m", "15m"].includes(tag.slug))) return true;
  const recurrence = clean(polymarketSeries(event)?.recurrence).toLowerCase();
  return POLY_SHORT_RECURRENCE.has(recurrence);
}

export function polymarketPending(event) {
  if (event?.pendingDeployment === true || event?.deploying === true) return true;
  const markets = Array.isArray(event?.markets) ? event.markets : [];
  return markets.some((market) => market?.pendingDeployment === true || market?.deploying === true);
}

function polymarketCategory(event) {
  const tags = polymarketTags(event);
  for (const preferred of POLY_CATEGORY_TAGS) {
    const found = tags.find((tag) => tag.slug === preferred);
    if (found) return found.label || preferred;
  }
  const other = tags.find((tag) => tag.slug && !POLY_NOISE_TAGS.has(tag.slug));
  if (other) return other.label || other.slug;
  return clean(polymarketSeries(event)?.title);
}

export function classifyPolymarketEvent(event, nowMs) {
  if (!event || typeof event !== "object") return null;
  if (event.closed === true || event.archived === true) return null;
  const pending = polymarketPending(event);
  if (!pending && event.active === false) return null;
  const listedAt = normalizeTime(event.createdAt);
  if (!pending && !isRecentListing(listedAt, nowMs)) return null;
  const id = clean(String(event.id ?? ""));
  const slug = clean(event.slug);
  if (!id && !slug) return null;
  const title = clean(event.title) || clean(event.ticker);
  if (!title) return null;
  const series = polymarketSeries(event);
  const recurringShort = polymarketRecurringShort(event);
  return {
    id: `polymarket:${id || slug}`,
    platform: "polymarket",
    nativeId: id || slug,
    title,
    category: polymarketCategory(event),
    status: pending ? "pending" : "new",
    listedAt,
    openAt: normalizeTime(event.startDate),
    closeAt: normalizeTime(event.endDate),
    url: polymarketEventUrl(slug, id),
    seriesKey: clean(series?.slug || series?.ticker),
    seriesFrequency: clean(series?.recurrence).toLowerCase(),
    recurringShort,
    upstreamStatus: pending ? "pendingDeployment" : "listed",
    seenOnEvents: 1,
  };
}

// A Kalshi event that disappeared from a completed unopened scan.
// Recent ones that have already reached open_at become "new".
// A future open_at, or no open time, is not relabeled: the row goes inactive
// rather than being called live without an upstream open observation.
export function classifyDroppedPending(row, nowMs) {
  const openMs = Date.parse(row.openAt || "");
  const listedMs = Date.parse(row.listedAt || "");
  const openedRecently = Number.isFinite(openMs) && openMs <= nowMs && nowMs - openMs <= NEW_WINDOW_MS;
  const listedRecently = Number.isFinite(listedMs) && listedMs <= nowMs && nowMs - listedMs <= NEW_WINDOW_MS;
  if (openedRecently || (listedRecently && Number.isFinite(openMs) && openMs <= nowMs)) {
    return { ...row, status: "new", active: 1, upstreamStatus: row.upstreamStatus || "active" };
  }
  return { ...row, active: 0 };
}
