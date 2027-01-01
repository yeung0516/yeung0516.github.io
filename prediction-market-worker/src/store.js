import { identityHash, kalshiRecurringShort } from "./classify.js";
import { NEW_WINDOW_MS, RECURRING_NEW_RETENTION_MS } from "./config.js";

function rowsOf(result) {
  if (!result) return [];
  if (Array.isArray(result.results)) return result.results;
  if (Array.isArray(result)) return result;
  return [];
}

export function changesOf(result) {
  if (!result) return 0;
  if (typeof result.changes === "number") return result.changes;
  if (result.meta && typeof result.meta.changes === "number") return result.meta.changes;
  return 0;
}

function nullify(value) {
  return value === undefined || value === "" ? null : value;
}

async function runBatches(db, statements) {
  let changed = 0;
  if (!statements.length) return 0;
  if (typeof db.batch === "function") {
    for (let i = 0; i < statements.length; i += 40) {
      const results = await db.batch(statements.slice(i, i + 40));
      for (const result of results || []) changed += changesOf(result);
    }
    return changed;
  }
  for (const statement of statements) changed += changesOf(await statement.run());
  return changed;
}

// Identity writes are split. INSERT OR IGNORE adds a new id and costs a
// write. A later plain UPDATE runs only when the public fields actually
// differ, so a catalog pass does not rewrite every pending event.
const INSERT_IDENTITY_SQL = `
INSERT OR IGNORE INTO markets (
  id, platform, native_id, title, category, status,
  listed_at, open_at, close_at, url, series_key, series_frequency,
  recurring_short, upstream_status, content_hash, catalog_generation,
  seen_on_events, active, first_seen_at, updated_at, recent_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
`;

const UPDATE_IDENTITY_SQL = `
UPDATE markets SET
  title = ?,
  category = CASE WHEN ? != '' THEN ? ELSE markets.category END,
  status = ?,
  url = ?,
  series_key = ?,
  series_frequency = CASE WHEN ? != '' THEN ? ELSE markets.series_frequency END,
  recurring_short = CASE WHEN ? != '' THEN ? ELSE markets.recurring_short END,
  upstream_status = ?,
  content_hash = ?,
  seen_on_events = ?,
  active = 1,
  listed_at = CASE
    WHEN ? IS NOT NULL AND (markets.listed_at IS NULL OR ? < markets.listed_at) THEN ?
    ELSE markets.listed_at
  END,
  open_at = CASE
    WHEN ? IS NOT NULL AND (markets.open_at IS NULL OR ? < markets.open_at) THEN ?
    ELSE markets.open_at
  END,
  close_at = CASE
    WHEN ? IS NOT NULL AND (markets.close_at IS NULL OR ? > markets.close_at) THEN ?
    ELSE markets.close_at
  END,
  updated_at = ?
WHERE id = ?
  AND (
    content_hash IS NOT ?
    OR active IS NOT 1
    OR status IS NOT ?
    OR seen_on_events IS NOT ?
    OR (? IS NOT NULL AND (markets.listed_at IS NULL OR ? < markets.listed_at))
    OR (? IS NOT NULL AND (markets.open_at IS NULL OR ? < markets.open_at))
    OR (? IS NOT NULL AND (markets.close_at IS NULL OR ? > markets.close_at))
  )
`;

const INSERT_TIMES_SQL = `
INSERT OR IGNORE INTO markets (
  id, platform, native_id, title, category, status,
  listed_at, open_at, close_at, url, series_key, series_frequency,
  recurring_short, upstream_status, content_hash, catalog_generation,
  seen_on_events, active, first_seen_at, updated_at, recent_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?, ?)
`;

const UPDATE_TIMES_SQL = `
UPDATE markets SET
  listed_at = CASE
    WHEN ? IS NOT NULL AND (markets.listed_at IS NULL OR ? < markets.listed_at) THEN ?
    ELSE markets.listed_at
  END,
  open_at = CASE
    WHEN ? IS NOT NULL AND (markets.open_at IS NULL OR ? < markets.open_at) THEN ?
    ELSE markets.open_at
  END,
  close_at = CASE
    WHEN ? IS NOT NULL AND (markets.close_at IS NULL OR ? > markets.close_at) THEN ?
    ELSE markets.close_at
  END,
  category = CASE WHEN markets.category = '' AND ? != '' THEN ? ELSE markets.category END,
  series_frequency = CASE WHEN markets.series_frequency = '' AND ? != '' THEN ? ELSE markets.series_frequency END,
  recurring_short = CASE WHEN markets.series_frequency = '' AND ? != '' THEN ? ELSE markets.recurring_short END,
  updated_at = ?
WHERE id = ?
  AND active = 1
  AND (
    (? IS NOT NULL AND (markets.listed_at IS NULL OR ? < markets.listed_at))
    OR (? IS NOT NULL AND (markets.open_at IS NULL OR ? < markets.open_at))
    OR (? IS NOT NULL AND (markets.close_at IS NULL OR ? > markets.close_at))
    OR (markets.category = '' AND ? != '')
    OR (markets.series_frequency = '' AND ? != '')
  )
`;

function bindInsertIdentity(db, row, nowIso, generation) {
  const hash = identityHash(row);
  return db.prepare(INSERT_IDENTITY_SQL).bind(
    row.id,
    row.platform,
    row.nativeId,
    row.title,
    row.category || "",
    row.status,
    nullify(row.listedAt),
    nullify(row.openAt),
    nullify(row.closeAt),
    row.url,
    row.seriesKey || "",
    row.seriesFrequency || "",
    row.recurringShort ? 1 : 0,
    row.upstreamStatus || "",
    hash,
    generation,
    row.seenOnEvents ? 1 : 0,
    nowIso,
    nowIso,
    nowIso,
  );
}

function bindUpdateIdentity(db, row, nowIso) {
  const listed = nullify(row.listedAt);
  const open = nullify(row.openAt);
  const close = nullify(row.closeAt);
  const seen = row.seenOnEvents ? 1 : 0;
  const hash = identityHash(row);
  const category = row.category || "";
  const frequency = row.seriesFrequency || "";
  return db.prepare(UPDATE_IDENTITY_SQL).bind(
    row.title,
    category, category,
    row.status,
    row.url,
    row.seriesKey || "",
    frequency, frequency,
    frequency, row.recurringShort ? 1 : 0,
    row.upstreamStatus || "",
    hash,
    seen,
    listed, listed, listed,
    open, open, open,
    close, close, close,
    nowIso,
    row.id,
    hash,
    row.status,
    seen,
    listed, listed,
    open, open,
    close, close,
  );
}

function fillSeriesFields(row, meta) {
  if (!meta) return;
  if (!row.category && meta.category) row.category = meta.category;
  if (!row.seriesFrequency && meta.frequency) {
    row.seriesFrequency = String(meta.frequency).toLowerCase();
    row.recurringShort = kalshiRecurringShort({
      frequency: row.seriesFrequency,
      seriesTicker: row.seriesKey,
      category: row.category || "",
      openAt: row.openAt,
      closeAt: row.closeAt,
    });
  }
}

async function applyKnownSeries(db, rows, seriesCache) {
  const need = rows.filter((row) => row?.seriesKey && (!row.category || !row.seriesFrequency));
  if (!need.length) return;
  const tickers = [...new Set(need.map((row) => row.seriesKey))];
  const missing = seriesCache
    ? tickers.filter((ticker) => !seriesCache.has(ticker))
    : tickers;
  if (missing.length) {
    const result = await db.prepare(
      `SELECT ticker, category, frequency FROM series_meta WHERE platform = 'kalshi' AND ticker IN (${missing.map(() => "?").join(",")})`,
    ).bind(...missing).all();
    for (const meta of rowsOf(result)) {
      if (seriesCache) seriesCache.set(meta.ticker, meta);
    }
    if (!seriesCache) {
      const known = new Map(rowsOf(result).map((row) => [row.ticker, row]));
      for (const row of need) fillSeriesFields(row, known.get(row.seriesKey));
      return;
    }
  }
  for (const row of need) fillSeriesFields(row, seriesCache.get(row.seriesKey));
}

// A new row whose listing is already past the retention cutoff would be
// deactivated by expireNewMarkets in the same run, and would never appear
// on the page. Pending rows are not covered by that cutoff.
export function alreadyExpiredNew(row, nowIso) {
  if (!row || row.status !== "new") return false;
  const listed = Date.parse(row.listedAt || "");
  const now = Date.parse(nowIso || "");
  if (!Number.isFinite(listed) || !Number.isFinite(now)) return false;
  const retention = row.recurringShort ? RECURRING_NEW_RETENTION_MS : NEW_WINDOW_MS;
  return listed < now - retention;
}

export async function saveIdentities(db, rows, nowIso, generation, seriesCache) {
  const ready = rows.filter((row) => row?.id && row.title);
  await applyKnownSeries(db, ready, seriesCache);
  const writable = ready.filter((row) => !alreadyExpiredNew(row, nowIso));
  // Update first so a brand-new id is inserted once and not updated again.
  const updated = await runBatches(db, writable.map((row) => bindUpdateIdentity(db, row, nowIso)));
  const inserted = await runBatches(db, writable.map((row) => bindInsertIdentity(db, row, nowIso, generation)));
  return updated + inserted;
}

function bindInsertTimes(db, row, nowIso) {
  return db.prepare(INSERT_TIMES_SQL).bind(
    row.id,
    row.platform,
    row.nativeId,
    row.title,
    row.category || "",
    row.status,
    nullify(row.listedAt),
    nullify(row.openAt),
    nullify(row.closeAt),
    row.url,
    row.seriesKey || "",
    row.seriesFrequency || "",
    row.recurringShort ? 1 : 0,
    row.upstreamStatus || "",
    identityHash(row),
    nowIso,
    nowIso,
    nowIso,
  );
}

function bindUpdateTimes(db, row, nowIso) {
  const listed = nullify(row.listedAt);
  const open = nullify(row.openAt);
  const close = nullify(row.closeAt);
  const category = row.category || "";
  const frequency = row.seriesFrequency || "";
  const recurring = row.recurringShort ? 1 : 0;
  return db.prepare(UPDATE_TIMES_SQL).bind(
    listed, listed, listed,
    open, open, open,
    close, close, close,
    category, category,
    frequency, frequency,
    frequency, recurring,
    nowIso,
    row.id,
    listed, listed,
    open, open,
    close, close,
    category,
    frequency,
  );
}

export async function saveTimes(db, rows, nowIso, seriesCache) {
  const ready = rows.filter((row) => row?.id && row.title);
  await applyKnownSeries(db, ready, seriesCache);
  const writable = ready.filter((row) => !alreadyExpiredNew(row, nowIso));
  const updated = await runBatches(db, writable.map((row) => bindUpdateTimes(db, row, nowIso)));
  const inserted = await runBatches(db, writable.map((row) => bindInsertTimes(db, row, nowIso)));
  return updated + inserted;
}

// Look up only the series tickers on this page. The collector memoises the
// result for the rest of the run, including tickers that are not stored yet.
export async function loadSeriesForTickers(db, tickers) {
  const unique = [...new Set((tickers || []).filter(Boolean))];
  const map = new Map();
  for (let i = 0; i < unique.length; i += 40) {
    const slice = unique.slice(i, i + 40);
    const result = await db.prepare(
      `SELECT ticker, category, frequency, title FROM series_meta WHERE platform = 'kalshi' AND ticker IN (${slice.map(() => "?").join(",")})`,
    ).bind(...slice).all();
    for (const row of rowsOf(result)) map.set(row.ticker, row);
  }
  return map;
}

const SERIES_QUEUE_KEY = "series_queue";

export async function enqueueSeries(db, tickers) {
  const fresh = [...new Set(tickers.filter(Boolean))];
  if (!fresh.length) return 0;
  const current = (await getMeta(db, SERIES_QUEUE_KEY)) || "";
  const have = current.split("\n").filter(Boolean);
  const known = new Set(have);
  let changed = false;
  for (const ticker of fresh) {
    if (known.has(ticker) || have.length >= 80) continue;
    have.push(ticker);
    known.add(ticker);
    changed = true;
  }
  if (!changed) return 0;
  await setMeta(db, SERIES_QUEUE_KEY, have.join("\n"));
  return 1;
}

export async function takeSeriesQueue(db, limit) {
  const current = (await getMeta(db, SERIES_QUEUE_KEY)) || "";
  const all = current.split("\n").filter(Boolean);
  const take = all.slice(0, limit);
  if (!take.length) return [];
  await setMeta(db, SERIES_QUEUE_KEY, all.slice(limit).join("\n"));
  return take;
}

function seriesSyncKey(ticker) {
  return `series_sync:${ticker}`;
}

function seriesStamp(series) {
  return [series.category || "", series.frequency || "", series.title || ""].join("\n");
}

export async function saveSeriesBatch(db, list, nowIso) {
  const pending = [];
  for (const series of list || []) {
    if (!series?.ticker) continue;
    const stamp = seriesStamp(series);
    if ((await getMeta(db, seriesSyncKey(series.ticker))) === stamp) continue;
    pending.push({ series, stamp });
  }
  if (!pending.length) return 0;

  for (const item of pending) {
    const series = item.series;
    await db.prepare(`
      INSERT INTO series_meta (platform, ticker, category, frequency, title, fetched_at)
      VALUES ('kalshi', ?, ?, ?, ?, ?)
      ON CONFLICT(platform, ticker) DO UPDATE SET
        category = excluded.category,
        frequency = excluded.frequency,
        title = excluded.title,
        fetched_at = excluded.fetched_at
      WHERE series_meta.category IS NOT excluded.category
         OR series_meta.frequency IS NOT excluded.frequency
         OR series_meta.title IS NOT excluded.title
    `).bind(series.ticker, series.category || "", series.frequency || "", series.title || "", nowIso).run();
  }

  // One lookup covers every series fetched in this wake, including a
  // first-time sports series. INDEXED BY keeps the planner on the partial
  // series index even when sqlite_stat is missing.
  const tickers = pending.map((item) => item.series.ticker);
  const byTicker = new Map(pending.map((item) => [item.series.ticker, item.series]));
  const result = await db.prepare(`
    SELECT id, platform, native_id, title, category, status, url, series_key,
           upstream_status, listed_at, open_at, close_at, series_frequency, recurring_short
    FROM markets INDEXED BY idx_markets_active_kalshi_series
    WHERE platform = 'kalshi' AND active = 1
      AND series_key IN (${tickers.map(() => "?").join(",")})
  `).bind(...tickers).all();

  const statements = [];
  for (const row of rowsOf(result)) {
    const series = byTicker.get(row.series_key);
    if (!series) continue;
    const category = row.category || series.category || "";
    const frequency = (series.frequency || "").toLowerCase();
    const recurringShort = kalshiRecurringShort({
      frequency,
      seriesTicker: series.ticker,
      category,
      openAt: row.open_at,
      closeAt: row.close_at,
    });
    const hash = identityHash({
      platform: row.platform,
      nativeId: row.native_id,
      title: row.title,
      category,
      status: row.status,
      url: row.url,
      seriesKey: row.series_key,
      seriesFrequency: frequency,
      recurringShort,
      upstreamStatus: row.upstream_status,
    });
    statements.push(db.prepare(`
      UPDATE markets
      SET category = ?, series_frequency = ?, recurring_short = ?, content_hash = ?, updated_at = ?
      WHERE id = ? AND (content_hash IS NOT ? OR series_frequency IS NOT ? OR recurring_short IS NOT ?)
    `).bind(category, frequency, recurringShort ? 1 : 0, hash, nowIso, row.id, hash, frequency, recurringShort ? 1 : 0));
  }
  await runBatches(db, statements);
  for (const item of pending) await setMeta(db, seriesSyncKey(item.series.ticker), item.stamp);
  return statements.length;
}

export async function saveSeries(db, series, nowIso) {
  return saveSeriesBatch(db, [series], nowIso);
}

export async function readCrawl(db, feed) {
  const row = await db.prepare("SELECT * FROM crawl_state WHERE feed = ?").bind(feed).first();
  return row || {
    feed,
    cursor: "",
    generation: 1,
    pages_done: 0,
    last_http_status: null,
    last_error: null,
    last_success_at: null,
    updated_at: null,
  };
}

export async function writeCrawl(db, feed, patch, nowIso) {
  const current = await readCrawl(db, feed);
  const next = { ...current, ...patch };
  const cursor = next.cursor || "";
  const generation = Number(next.generation || 1);
  const pagesDone = Number(next.pages_done || 0);
  const httpStatus = next.last_http_status ?? null;
  const error = next.last_error || null;
  const unchanged = (current.cursor || "") === cursor
    && Number(current.generation || 1) === generation
    && Number(current.pages_done || 0) === pagesDone
    && (current.last_http_status ?? null) === httpStatus
    && (current.last_error || null) === error;
  if (unchanged && current.last_success_at && patch.last_success_at) {
    const age = Date.parse(nowIso) - Date.parse(current.last_success_at);
    // A healthy feed that did not move its cursor does not need a write every wake.
    if (Number.isFinite(age) && age >= 0 && age < 30 * 60 * 1000) return false;
  }
  await db.prepare(`
    INSERT INTO crawl_state (
      feed, cursor, generation, pages_done, last_http_status, last_error, last_success_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(feed) DO UPDATE SET
      cursor = excluded.cursor,
      generation = excluded.generation,
      pages_done = excluded.pages_done,
      last_http_status = excluded.last_http_status,
      last_error = excluded.last_error,
      last_success_at = excluded.last_success_at,
      updated_at = excluded.updated_at
  `).bind(
    feed,
    next.cursor || "",
    Number(next.generation || 1),
    Number(next.pages_done || 0),
    next.last_http_status ?? null,
    next.last_error || null,
    next.last_success_at || null,
    nowIso,
  ).run();
}

export async function listActivePending(db) {
  const result = await db.prepare(`
    SELECT id, platform, native_id, title, category, status, listed_at AS listedAt,
           open_at AS openAt, close_at AS closeAt, url, series_key AS seriesKey,
           series_frequency AS seriesFrequency, recurring_short AS recurringShort,
           upstream_status AS upstreamStatus
    FROM markets INDEXED BY idx_markets_active_pending
    WHERE platform = 'kalshi' AND status = 'pending' AND active = 1
      AND seen_on_events = 1
  `).bind().all();
  return rowsOf(result).map((row) => ({
    ...row,
    recurringShort: Boolean(row.recurringShort),
  }));
}

export async function saveSeenPage(db, generation, pageIndex, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  await setMeta(db, `seen:${generation}:${pageIndex}`, unique.join("\n"));
  return unique.length;
}

export async function loadSeenPages(db, generation, pageCount) {
  const ids = new Set();
  for (let page = 0; page < pageCount; page += 1) {
    const raw = await getMeta(db, `seen:${generation}:${page}`);
    if (raw === null) return null;
    for (const id of raw.split("\n")) {
      if (id) ids.add(id);
    }
  }
  return ids;
}

export async function clearSeenPages(db, generation, pageCount) {
  if (pageCount < 1) return 0;
  const keys = [];
  for (let page = 0; page < pageCount; page += 1) keys.push(`seen:${generation}:${page}`);
  let changed = 0;
  for (let i = 0; i < keys.length; i += 40) {
    const slice = keys.slice(i, i + 40);
    const result = await db.prepare(
      `DELETE FROM meta WHERE key IN (${slice.map(() => "?").join(",")})`,
    ).bind(...slice).run();
    changed += changesOf(result);
  }
  return changed;
}

export async function applyDropped(db, rows, nowIso) {
  const statements = rows.map((row) => {
    const status = row.status;
    const active = row.active ? 1 : 0;
    const upstream = row.upstreamStatus || "";
    const hash = identityHash(row);
    return db.prepare(`
      UPDATE markets
      SET status = ?, active = ?, upstream_status = ?, content_hash = ?, updated_at = ?
      WHERE id = ?
        AND (
          status IS NOT ?
          OR active IS NOT ?
          OR upstream_status IS NOT ?
          OR content_hash IS NOT ?
        )
    `).bind(
      status,
      active,
      upstream,
      hash,
      nowIso,
      row.id,
      status,
      active,
      upstream,
      hash,
    );
  });
  await runBatches(db, statements);
}

export async function expireNewMarkets(db, { recurringBefore, otherBefore, pendingBefore, expirePolymarketPending }, nowIso) {
  // Split so each retention rule can use its partial index. The rules are
  // unchanged: recurring new rows, other new rows, and stale Polymarket
  // pending rows. listed_at < cutoff already excludes a null listed_at.
  await db.prepare(`
    UPDATE markets INDEXED BY idx_markets_active_new_listed
    SET active = 0, updated_at = ?
    WHERE active = 1 AND status = 'new' AND recurring_short = 1
      AND listed_at < ?
  `).bind(nowIso, recurringBefore).run();
  await db.prepare(`
    UPDATE markets INDEXED BY idx_markets_active_new_listed
    SET active = 0, updated_at = ?
    WHERE active = 1 AND status = 'new' AND recurring_short = 0
      AND listed_at < ?
  `).bind(nowIso, otherBefore).run();
  if (!expirePolymarketPending) return;
  await db.prepare(`
    UPDATE markets INDEXED BY idx_markets_active_pending
    SET active = 0, updated_at = ?
    WHERE active = 1 AND platform = 'polymarket' AND status = 'pending'
      AND updated_at < ?
  `).bind(nowIso, pendingBefore).run();
}

export async function acquireLease(db, expiryMs, nowMs) {
  await db.prepare("INSERT INTO meta (key, value) VALUES ('collect_lease', '0') ON CONFLICT(key) DO NOTHING").bind().run();
  const result = await db.prepare(`
    UPDATE meta SET value = ?
    WHERE key = 'collect_lease' AND CAST(value AS INTEGER) < ?
  `).bind(String(expiryMs), nowMs).run();
  return changesOf(result) > 0;
}

export async function releaseLease(db, expiryMs) {
  await db.prepare("UPDATE meta SET value = '0' WHERE key = 'collect_lease' AND value = ?").bind(String(expiryMs)).run();
}

export async function getMeta(db, key) {
  const row = await db.prepare("SELECT value FROM meta WHERE key = ?").bind(key).first();
  return row ? row.value : null;
}

export async function setMeta(db, key, value) {
  await db.prepare(`
    INSERT INTO meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).bind(key, value).run();
}

export async function cleanupAbuse(db, nowMs) {
  await db.prepare(`
    DELETE FROM abuse_windows
    WHERE rowid IN (SELECT rowid FROM abuse_windows WHERE expires_at < ? LIMIT 50)
  `).bind(nowMs).run();
}

export async function listFeeds(db) {
  const result = await db.prepare(`
    SELECT feed, pages_done, generation, last_http_status, last_error, last_success_at,
           CASE WHEN cursor != '' THEN 1 ELSE 0 END AS has_cursor
    FROM crawl_state
    ORDER BY feed
  `).bind().all();
  return rowsOf(result);
}
