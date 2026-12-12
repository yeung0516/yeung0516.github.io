import { authorize, hashClient } from "./auth.js";
import { CRON, POLYMARKET_PENDING_NOTE } from "./config.js";
import { runCollection } from "./collect.js";
import { hongKongDayStart, hongKongParts, hongKongWeekStart } from "./time.js";
import { changesOf, listFeeds } from "./store.js";
import { localizeMarkets } from "./translate.js";

const DEFAULT_ORIGIN = "https://yeung0516.github.io";
const PAGE_DEFAULT = 50;
const PAGE_MAX = 100;
const OFFSET_MAX = 2000;
const READS_PER_MINUTE = 20;
const ABUSE_BUCKET_CAP = 400;
const DURATIONS = ["under_1d", "1_7d", "7_30d", "30_90d", "over_90d", "unknown"];
const DURATION_SQL = {
  under_1d: "(open_at IS NOT NULL AND close_at IS NOT NULL AND julianday(close_at) - julianday(open_at) < 1)",
  "1_7d": "(open_at IS NOT NULL AND close_at IS NOT NULL AND julianday(close_at) - julianday(open_at) >= 1 AND julianday(close_at) - julianday(open_at) < 7)",
  "7_30d": "(open_at IS NOT NULL AND close_at IS NOT NULL AND julianday(close_at) - julianday(open_at) >= 7 AND julianday(close_at) - julianday(open_at) < 30)",
  "30_90d": "(open_at IS NOT NULL AND close_at IS NOT NULL AND julianday(close_at) - julianday(open_at) >= 30 AND julianday(close_at) - julianday(open_at) < 90)",
  over_90d: "(open_at IS NOT NULL AND close_at IS NOT NULL AND julianday(close_at) - julianday(open_at) >= 90)",
  unknown: "(open_at IS NULL OR close_at IS NULL)",
};
const SORTS = {
  open_at: "open_at",
  listed_at: "listed_at",
  platform: "platform",
  category: "category",
  title: "title",
};

const readBuckets = new Map();

function securityHeaders(extra = {}) {
  return {
    "content-type": "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    ...extra,
  };
}

function corsHeaders(origin) {
  if (!origin) return { vary: "Origin" };
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Content-Type",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

function json(body, status, origin, cacheControl = "no-store") {
  return new Response(JSON.stringify(body), {
    status,
    headers: securityHeaders({
      "cache-control": cacheControl,
      ...corsHeaders(origin),
    }),
  });
}

export function originDecision(request, env) {
  const origin = request.headers.get("Origin") || "";
  if (!origin) return { ok: true, cors: "" };
  const configured = String(env?.ALLOWED_ORIGIN || DEFAULT_ORIGIN)
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (configured.includes(origin)) return { ok: true, cors: origin };
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return { ok: true, cors: origin };
  return { ok: false, cors: "" };
}

export function resetReadBuckets() {
  readBuckets.clear();
}

async function allowRead(env, hash) {
  if (env?.READ_LIMIT && typeof env.READ_LIMIT.limit === "function") {
    try {
      const result = await env.READ_LIMIT.limit({ key: hash });
      if (result && result.success === false) return false;
    } catch (error) {
      console.log(JSON.stringify({ event: "rate_limit_unavailable" }));
    }
  }
  const windowId = Math.floor(Date.now() / 60000);
  const key = `${hash}:${windowId}`;
  const count = readBuckets.get(key) || 0;
  if (count >= READS_PER_MINUTE) return false;
  readBuckets.set(key, count + 1);
  if (readBuckets.size > 400) {
    for (const existing of readBuckets.keys()) {
      if (!existing.endsWith(`:${windowId}`)) readBuckets.delete(existing);
    }
  }
  return true;
}

function rowsOf(result) {
  if (!result) return [];
  if (Array.isArray(result.results)) return result.results;
  return [];
}

function parseEnum(value, allowed, fallback) {
  if (value === null || value === "") return fallback;
  return allowed.includes(value) ? value : null;
}

function parseLimit(value) {
  if (value === null || value === "") return PAGE_DEFAULT;
  if (!/^\d{1,4}$/.test(value)) return null;
  const number = Number(value);
  if (number < 1 || number > PAGE_MAX) return null;
  return number;
}

function parseOffset(value) {
  if (value === null || value === "") return 0;
  if (!/^\d{1,6}$/.test(value)) return null;
  const number = Number(value);
  if (number < 0 || number > OFFSET_MAX) return null;
  return number;
}

function parseCsvEnum(value, allowed, max) {
  if (value === null || value === "") return [];
  const parts = value.split(",").map((item) => item.trim()).filter(Boolean);
  if (!parts.length || parts.length > max || new Set(parts).size !== parts.length) return null;
  if (parts.some((part) => !allowed.includes(part))) return null;
  return parts;
}

function parsePlatforms(value) {
  if (value === null || value === "" || value === "all") return [];
  return parseCsvEnum(value, ["kalshi", "polymarket"], 2);
}

function parseStatuses(value) {
  if (value === null || value === "" || value === "all") return [];
  if (value === "new" || value === "pending") return [value];
  return parseCsvEnum(value, ["new", "pending"], 2);
}

function parseCategories(value) {
  if (value === null || value === "") return [];
  const parts = value.split(",").map((item) => item.trim()).filter(Boolean);
  if (!parts.length || parts.length > 12 || new Set(parts).size !== parts.length) return null;
  for (const part of parts) {
    if (part.length > 80 || !/^[\p{L}\p{N} .&+'()/-]{1,80}$/u.test(part)) return null;
  }
  return parts;
}

function windowBounds(windowId, now = new Date()) {
  if (windowId === "all") return null;
  const days = Number(windowId);
  const parts = hongKongParts(now);
  const todayStart = hongKongDayStart(`${parts.year}-${parts.month}-${parts.day}`);
  if (!todayStart) return null;
  const startMs = Date.parse(todayStart) - (days - 1) * 86400000;
  return {
    start: new Date(startMs).toISOString(),
    end: new Date(Date.parse(todayStart) + 86400000).toISOString(),
  };
}

function parseText(value, max) {
  if (value === null || value === "") return "";
  if (value.length > max || /[\u0000-\u001f]/.test(value)) return null;
  return value;
}

function likePattern(value) {
  return `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

function parseBound(value, end) {
  if (value === null || value === "") return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const start = hongKongDayStart(value);
    if (!start) return null;
    if (!end) return start;
    return new Date(Date.parse(start) + 86400000).toISOString();
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function publicMarket(row) {
  return {
    id: row.id,
    platform: row.platform,
    nativeId: row.native_id,
    title: row.title,
    category: row.category,
    status: row.status,
    listedAt: row.listed_at,
    openAt: row.open_at,
    closeAt: row.close_at,
    url: row.url,
    seriesKey: row.series_key,
    seriesFrequency: row.series_frequency,
    recurringShort: row.recurring_short === 1,
    upstreamStatus: row.upstream_status,
    updatedAt: row.updated_at,
  };
}

async function allowBucket(db, bucket, limit, expiresAt) {
  const existing = await db.prepare("SELECT count FROM abuse_windows WHERE bucket = ?").bind(bucket).first();
  if (!existing) {
    const total = await db.prepare("SELECT COUNT(*) AS n FROM abuse_windows").bind().first();
    if (Number(total?.n || 0) >= ABUSE_BUCKET_CAP) return false;
  }
  const result = await db.prepare(`
    INSERT INTO abuse_windows (bucket, count, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(bucket) DO UPDATE SET count = count + 1
    WHERE count < ?
  `).bind(bucket, expiresAt, limit).run();
  return changesOf(result) > 0;
}

async function visitorCount(db, weekStart) {
  const row = await db.prepare("SELECT count FROM visitor_weeks WHERE week_start = ?").bind(weekStart).first();
  return row ? Number(row.count) : 0;
}

async function summary(db) {
  // One scan of active markets produces both the counts and the category list.
  const grouped = rowsOf(await db.prepare(`
    SELECT platform, status, recurring_short, category, COUNT(*) AS n
    FROM markets WHERE active = 1
    GROUP BY platform, status, recurring_short, category
  `).bind().all());
  const counts = {
    all: 0,
    new: 0,
    pending: 0,
    kalshi: 0,
    polymarket: 0,
    recurringShort: 0,
    kalshiNew: 0,
    kalshiPending: 0,
    polymarketNew: 0,
    polymarketPending: 0,
  };
  const categorySet = new Set();
  for (const row of grouped) {
    const n = Number(row.n);
    counts.all += n;
    if (row.status === "new") counts.new += n;
    if (row.status === "pending") counts.pending += n;
    if (row.platform === "kalshi") counts.kalshi += n;
    if (row.platform === "polymarket") counts.polymarket += n;
    if (row.recurring_short === 1) counts.recurringShort += n;
    if (row.platform === "kalshi" && row.status === "new") counts.kalshiNew += n;
    if (row.platform === "kalshi" && row.status === "pending") counts.kalshiPending += n;
    if (row.platform === "polymarket" && row.status === "new") counts.polymarketNew += n;
    if (row.platform === "polymarket" && row.status === "pending") counts.polymarketPending += n;
    if (row.category) categorySet.add(row.category);
  }
  const categories = [...categorySet].sort();
  const feeds = {};
  let lastSuccessAt = null;
  for (const feed of await listFeeds(db)) {
    feeds[feed.feed] = {
      pagesDone: feed.pages_done,
      generation: feed.generation,
      hasCursor: feed.has_cursor === 1,
      lastHttpStatus: feed.last_http_status,
      lastError: feed.last_error,
      lastSuccessAt: feed.last_success_at,
    };
    if (feed.last_success_at && (!lastSuccessAt || feed.last_success_at > lastSuccessAt)) {
      lastSuccessAt = feed.last_success_at;
    }
  }
  const weekStart = hongKongWeekStart(new Date());
  return {
    timezone: "Asia/Hong_Kong",
    cadence: CRON,
    lastSuccessAt,
    counts,
    categories,
    polymarketPending: {
      available: counts.polymarketPending > 0,
      stored: counts.polymarketPending,
      note: POLYMARKET_PENDING_NOTE,
    },
    collection: { feeds },
    visitors: {
      weekStart,
      count: await visitorCount(db, weekStart),
      timezone: "Asia/Hong_Kong",
    },
  };
}

async function markets(env, url) {
  const db = env.DB;
  const params = url.searchParams;
  const limit = parseLimit(params.get("limit"));
  const offset = parseOffset(params.get("cursor"));
  const platforms = parsePlatforms(params.get("platform"));
  const statuses = parseStatuses(params.get("status"));
  const recurring = parseEnum(params.get("recurring"), ["all", "hide", "only"], "all");
  const sort = parseEnum(params.get("sort"), Object.keys(SORTS), "open_at");
  const dir = parseEnum(params.get("dir"), ["asc", "desc"], "asc");
  const categories = parseCategories(params.get("category"));
  const durations = parseCsvEnum(params.get("duration"), DURATIONS, DURATIONS.length);
  const sports = parseEnum(params.get("sports"), ["exclude"], "");
  const windowId = parseEnum(params.get("window"), ["2", "7", "14", "all"], "2");
  const lang = parseEnum(params.get("lang"), ["zh-HK", "en"], "en");
  const q = parseText(params.get("q"), 80);
  const listedFrom = parseBound(params.get("listed_from"), false);
  const listedTo = parseBound(params.get("listed_to"), /^\d{4}-\d{2}-\d{2}$/.test(params.get("listed_to") || ""));
  const openFrom = parseBound(params.get("open_from"), false);
  const openTo = parseBound(params.get("open_to"), /^\d{4}-\d{2}-\d{2}$/.test(params.get("open_to") || ""));
  if ([limit, offset, platforms, statuses, recurring, sort, dir, categories, durations, sports, windowId, lang, q, listedFrom, listedTo, openFrom, openTo].some((value) => value === null)) {
    return { error: { message: "Invalid query.", code: "invalid_query" } };
  }

  const where = ["active = 1"];
  const binds = [];
  const bounds = windowBounds(windowId);
  if (bounds) {
    where.push("recent_at >= ? AND recent_at < ?");
    binds.push(bounds.start, bounds.end);
  }
  if (platforms.length === 1) {
    where.push("platform = ?");
    binds.push(platforms[0]);
  } else if (platforms.length > 1) {
    where.push(`platform IN (${platforms.map(() => "?").join(",")})`);
    binds.push(...platforms);
  }
  if (statuses.length === 1) {
    where.push("status = ?");
    binds.push(statuses[0]);
  } else if (statuses.length > 1) {
    where.push(`status IN (${statuses.map(() => "?").join(",")})`);
    binds.push(...statuses);
  }
  if (recurring === "hide") where.push("recurring_short = 0");
  if (recurring === "only") where.push("recurring_short = 1");
  if (sports === "exclude") where.push("instr(lower(category), 'sport') = 0");
  if (categories.length === 1) {
    where.push("category = ?");
    binds.push(categories[0]);
  } else if (categories.length > 1) {
    where.push(`category IN (${categories.map(() => "?").join(",")})`);
    binds.push(...categories);
  }
  if (durations.length) {
    where.push(`(${durations.map((token) => DURATION_SQL[token]).join(" OR ")})`);
  }
  if (q) {
    const pattern = likePattern(q);
    where.push("(title LIKE ? ESCAPE '\\' OR native_id LIKE ? ESCAPE '\\' OR series_key LIKE ? ESCAPE '\\')");
    binds.push(pattern, pattern, pattern);
  }
  if (listedFrom) {
    where.push("listed_at >= ?");
    binds.push(listedFrom);
  }
  if (listedTo) {
    where.push(listedTo.endsWith("Z") && params.get("listed_to")?.includes("T") ? "listed_at <= ?" : "listed_at < ?");
    binds.push(listedTo);
  }
  if (openFrom) {
    where.push("open_at >= ?");
    binds.push(openFrom);
  }
  if (openTo) {
    where.push(openTo && params.get("open_to")?.includes("T") ? "open_at <= ?" : "open_at < ?");
    binds.push(openTo);
  }

  const column = SORTS[sort];
  const direction = dir === "desc" ? "DESC" : "ASC";
  const order = column === "open_at" || column === "listed_at"
    ? `${column} IS NULL, ${column} ${direction}, id ASC`
    : `${column} ${direction}, id ASC`;
  const result = await db.prepare(`
    SELECT id, platform, native_id, title, category, status, listed_at, open_at, close_at,
           url, series_key, series_frequency, recurring_short, upstream_status, updated_at
    FROM markets
    WHERE ${where.join(" AND ")}
    ORDER BY ${order}
    LIMIT ? OFFSET ?
  `).bind(...binds, limit, offset).all();
  let marketsPage = rowsOf(result).map(publicMarket);
  let translationPending = false;
  if (lang === "zh-HK") {
    marketsPage = await localizeMarkets(env, marketsPage);
    translationPending = Boolean(marketsPage.translationPending);
  }
  const nextCursor = marketsPage.length === limit ? String(offset + marketsPage.length) : null;
  return {
    translationPending,
    body: {
      timezone: "Asia/Hong_Kong",
      filtered: true,
      window: windowId,
      markets: marketsPage,
      nextCursor,
      count: marketsPage.length,
    },
  };
}

async function visit(request, env, origin) {
  const db = env.DB;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const hash = await hashClient(ip);
  const hour = Math.floor(Date.now() / 3600000);
  const allowed = await allowBucket(db, `v:${hash}:${hour}`, 1, Date.now() + 2 * 3600000);
  const weekStart = hongKongWeekStart(new Date());
  if (!allowed) {
    return json({
      weekStart,
      count: await visitorCount(db, weekStart),
      timezone: "Asia/Hong_Kong",
      counted: false,
    }, 429, origin);
  }
  await db.prepare(`
    INSERT INTO visitor_weeks (week_start, count) VALUES (?, 1)
    ON CONFLICT(week_start) DO UPDATE SET count = count + 1
  `).bind(weekStart).run();
  return json({
    weekStart,
    count: await visitorCount(db, weekStart),
    timezone: "Asia/Hong_Kong",
    counted: true,
  }, 200, origin);
}

async function adminRefresh(request, env) {
  const auth = await authorize(request, env);
  if (!auth.ok) return json({ message: auth.message }, auth.status, "");
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const hash = await hashClient(ip);
  const minute = Math.floor(Date.now() / 60000);
  const allowed = await allowBucket(env.DB, `a:${hash}:${minute}`, 10, Date.now() + 120000);
  if (!allowed) return json({ message: "Too many refresh attempts." }, 429, "");
  const result = await runCollection(env, {});
  return json({
    ok: Boolean(result.ok),
    skipped: Boolean(result.skipped),
    rateLimited: Boolean(result.rateLimited),
    steps: (result.steps || []).map((step) => ({
      feed: step.feed,
      ok: Boolean(step.ok),
      rows: step.rows || 0,
      error: step.error || null,
    })),
  }, result.skipped ? 409 : 200, "");
}

async function cachedGet(request, origin, produce) {
  let cache = null;
  try {
    cache = caches?.default || null;
  } catch {
    cache = null;
  }
  if (!cache) return produce();
  const keyUrl = new URL(request.url);
  keyUrl.searchParams.set("__origin", origin || "-");
  const key = new Request(keyUrl.toString(), { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return hit;
  const response = await produce();
  if (response.status === 200 && response.headers.get("cache-control") !== "no-store") {
    const headers = new Headers(response.headers);
    headers.set("cache-control", "public, max-age=120");
    const stored = new Response(response.clone().body, { status: 200, headers });
    await cache.put(key, stored);
  }
  return response;
}

export async function handleRequest(request, env) {
  const url = new URL(request.url);
  const decision = originDecision(request, env);
  if (!decision.ok) return json({ message: "Origin not allowed." }, 403, "");
  if (request.method === "OPTIONS") {
    if (!decision.cors) return json({ message: "Origin not allowed." }, 403, "");
    return new Response(null, { status: 204, headers: { ...securityHeaders(), ...corsHeaders(decision.cors) } });
  }

  if (url.pathname === "/admin/refresh") {
    if (request.method !== "POST") return json({ message: "Method not allowed." }, 405, decision.cors);
    if (!env.DB) return json({ message: "Database is not configured." }, 503, decision.cors);
    try {
      return await adminRefresh(request, env);
    } catch (error) {
      console.log(JSON.stringify({ event: "admin_refresh_failed", message: String(error?.message || "error").slice(0, 160) }));
      return json({ message: "Refresh failed." }, 500, "");
    }
  }

  if (!decision.cors && request.method === "POST") {
    return json({ message: "Origin not allowed." }, 403, "");
  }
  if (request.method !== "GET" && !(request.method === "POST" && url.pathname === "/v1/visit")) {
    return json({ message: "Method not allowed." }, 405, decision.cors);
  }
  if (!env.DB) return json({ message: "Database is not configured." }, 503, decision.cors);

  const hash = await hashClient(request.headers.get("CF-Connecting-IP") || "unknown");
  if (!(await allowRead(env, hash))) return json({ message: "Too many requests." }, 429, decision.cors);

  try {
    if (url.pathname === "/v1/health" && request.method === "GET") {
      await env.DB.prepare("SELECT 1 AS ok").bind().first();
      return json({ ok: true }, 200, decision.cors);
    }
    if (url.pathname === "/v1/summary" && request.method === "GET") {
      return cachedGet(request, decision.cors, async () => json(await summary(env.DB), 200, decision.cors, "public, max-age=120"));
    }
    if (url.pathname === "/v1/markets" && request.method === "GET") {
      return cachedGet(request, decision.cors, async () => {
        const result = await markets(env, url);
        if (result.error) return json(result.error, 400, decision.cors);
        const cacheControl = result.translationPending ? "no-store" : "public, max-age=120";
        return json(result.body, 200, decision.cors, cacheControl);
      });
    }
    if (url.pathname === "/v1/visit" && request.method === "POST") {
      return await visit(request, env, decision.cors);
    }
    return json({ message: "Not found." }, 404, decision.cors);
  } catch (error) {
    console.log(JSON.stringify({ event: "http_failed", message: String(error?.message || "error").slice(0, 160) }));
    return json({ message: "The dataset is temporarily unavailable." }, 500, decision.cors);
  }
}
