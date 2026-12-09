import { identityHash, kalshiRecurringShort } from "./classify.js";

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
  if (!statements.length) return;
  if (typeof db.batch === "function") {
    for (let i = 0; i < statements.length; i += 40) {
      await db.batch(statements.slice(i, i + 40));
    }
    return;
  }
  for (const statement of statements) await statement.run();
}

const IDENTITY_SQL = `
INSERT INTO markets (
  id, platform, native_id, title, category, status,
  listed_at, open_at, close_at, url, series_key, series_frequency,
  recurring_short, upstream_status, content_hash, catalog_generation,
  seen_on_events, active, first_seen_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  title = excluded.title,
  category = excluded.category,
  status = excluded.status,
  url = excluded.url,
  series_key = excluded.series_key,
  series_frequency = excluded.series_frequency,
  recurring_short = excluded.recurring_short,
  upstream_status = excluded.upstream_status,
  content_hash = excluded.content_hash,
  catalog_generation = excluded.catalog_generation,
  seen_on_events = 1,
  active = 1,
  listed_at = CASE
    WHEN markets.listed_at IS NULL THEN excluded.listed_at
    WHEN excluded.listed_at IS NULL THEN markets.listed_at
    WHEN excluded.listed_at < markets.listed_at THEN excluded.listed_at
    ELSE markets.listed_at
  END,
  open_at = CASE
    WHEN markets.open_at IS NULL THEN excluded.open_at
    WHEN excluded.open_at IS NULL THEN markets.open_at
    WHEN excluded.open_at < markets.open_at THEN excluded.open_at
    ELSE markets.open_at
  END,
  close_at = CASE
    WHEN markets.close_at IS NULL THEN excluded.close_at
    WHEN excluded.close_at IS NULL THEN markets.close_at
    WHEN excluded.close_at > markets.close_at THEN excluded.close_at
    ELSE markets.close_at
  END,
  updated_at = excluded.updated_at
WHERE markets.content_hash IS NOT excluded.content_hash
   OR markets.catalog_generation IS NOT excluded.catalog_generation
   OR markets.active IS NOT 1
   OR markets.status IS NOT excluded.status
   OR markets.seen_on_events IS NOT 1
   OR (excluded.listed_at IS NOT NULL AND (markets.listed_at IS NULL OR excluded.listed_at < markets.listed_at))
   OR (excluded.open_at IS NOT NULL AND (markets.open_at IS NULL OR excluded.open_at < markets.open_at))
   OR (excluded.close_at IS NOT NULL AND (markets.close_at IS NULL OR excluded.close_at > markets.close_at))
`;

const TIMES_SQL = `
INSERT INTO markets (
  id, platform, native_id, title, category, status,
  listed_at, open_at, close_at, url, series_key, series_frequency,
  recurring_short, upstream_status, content_hash, catalog_generation,
  seen_on_events, active, first_seen_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  listed_at = CASE
    WHEN markets.listed_at IS NULL THEN excluded.listed_at
    WHEN excluded.listed_at IS NULL THEN markets.listed_at
    WHEN excluded.listed_at < markets.listed_at THEN excluded.listed_at
    ELSE markets.listed_at
  END,
  open_at = CASE
    WHEN markets.open_at IS NULL THEN excluded.open_at
    WHEN excluded.open_at IS NULL THEN markets.open_at
    WHEN excluded.open_at < markets.open_at THEN excluded.open_at
    ELSE markets.open_at
  END,
  close_at = CASE
    WHEN markets.close_at IS NULL THEN excluded.close_at
    WHEN excluded.close_at IS NULL THEN markets.close_at
    WHEN excluded.close_at > markets.close_at THEN excluded.close_at
    ELSE markets.close_at
  END,
  category = CASE WHEN markets.category = '' THEN excluded.category ELSE markets.category END,
  series_frequency = CASE WHEN markets.series_frequency = '' THEN excluded.series_frequency ELSE markets.series_frequency END,
  recurring_short = CASE WHEN markets.series_frequency = '' THEN excluded.recurring_short ELSE markets.recurring_short END,
  updated_at = excluded.updated_at
WHERE (excluded.listed_at IS NOT NULL AND (markets.listed_at IS NULL OR excluded.listed_at < markets.listed_at))
   OR (excluded.open_at IS NOT NULL AND (markets.open_at IS NULL OR excluded.open_at < markets.open_at))
   OR (excluded.close_at IS NOT NULL AND (markets.close_at IS NULL OR excluded.close_at > markets.close_at))
   OR (markets.category = '' AND excluded.category != '')
   OR (markets.series_frequency = '' AND excluded.series_frequency != '')
`;

function bindIdentity(db, row, nowIso, generation) {
  const hash = identityHash(row);
  return db.prepare(IDENTITY_SQL).bind(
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
  );
}

export async function saveIdentities(db, rows, nowIso, generation) {
  const statements = rows.filter((row) => row?.id && row.title).map((row) => bindIdentity(db, row, nowIso, generation));
  await runBatches(db, statements);
  return statements.length;
}

export async function saveTimes(db, rows, nowIso) {
  const statements = rows.filter((row) => row?.id && row.title).map((row) => db.prepare(TIMES_SQL).bind(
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
  ));
  await runBatches(db, statements);
  return statements.length;
}

export async function loadSeriesMap(db) {
  const result = await db.prepare(
    "SELECT ticker, category, frequency, title FROM series_meta WHERE platform = 'kalshi'",
  ).bind().all();
  const map = new Map();
  for (const row of rowsOf(result)) map.set(row.ticker, row);
  return map;
}

export async function seriesNeedingLookup(db, limit) {
  const result = await db.prepare(`
    SELECT DISTINCT series_key AS ticker
    FROM markets
    WHERE platform = 'kalshi' AND active = 1 AND series_key != ''
      AND NOT EXISTS (
        SELECT 1 FROM series_meta
        WHERE series_meta.platform = 'kalshi' AND series_meta.ticker = markets.series_key
      )
    LIMIT ?
  `).bind(limit).all();
  return rowsOf(result).map((row) => row.ticker);
}

export async function saveSeries(db, series, nowIso) {
  await db.prepare(`
    INSERT INTO series_meta (platform, ticker, category, frequency, title, fetched_at)
    VALUES ('kalshi', ?, ?, ?, ?, ?)
    ON CONFLICT(platform, ticker) DO UPDATE SET
      category = excluded.category,
      frequency = excluded.frequency,
      title = excluded.title,
      fetched_at = excluded.fetched_at
  `).bind(series.ticker, series.category || "", series.frequency || "", series.title || "", nowIso).run();

  const result = await db.prepare(`
    SELECT id, platform, native_id, title, category, status, url, series_key,
           upstream_status, listed_at, open_at, close_at, series_frequency, recurring_short
    FROM markets
    WHERE platform = 'kalshi' AND series_key = ? AND active = 1
  `).bind(series.ticker).all();
  const statements = [];
  for (const row of rowsOf(result)) {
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

export async function droppedPending(db, generation) {
  const result = await db.prepare(`
    SELECT id, platform, native_id, title, category, status, listed_at AS listedAt,
           open_at AS openAt, close_at AS closeAt, url, series_key AS seriesKey,
           series_frequency AS seriesFrequency, recurring_short AS recurringShort,
           upstream_status AS upstreamStatus
    FROM markets
    WHERE platform = 'kalshi' AND status = 'pending' AND active = 1
      AND seen_on_events = 1 AND catalog_generation != ?
  `).bind(generation).all();
  return rowsOf(result).map((row) => ({
    ...row,
    recurringShort: Boolean(row.recurringShort),
  }));
}

export async function applyDropped(db, rows, nowIso) {
  const statements = rows.map((row) => db.prepare(`
    UPDATE markets
    SET status = ?, active = ?, upstream_status = ?, content_hash = ?, updated_at = ?
    WHERE id = ?
  `).bind(
    row.status,
    row.active ? 1 : 0,
    row.upstreamStatus || "",
    identityHash(row),
    nowIso,
    row.id,
  ));
  await runBatches(db, statements);
}

export async function expireNewMarkets(db, { recurringBefore, otherBefore, pendingBefore, expirePolymarketPending }, nowIso) {
  await db.prepare(`
    UPDATE markets SET active = 0, updated_at = ?
    WHERE active = 1 AND status = 'new' AND recurring_short = 1
      AND listed_at IS NOT NULL AND listed_at < ?
  `).bind(nowIso, recurringBefore).run();
  await db.prepare(`
    UPDATE markets SET active = 0, updated_at = ?
    WHERE active = 1 AND status = 'new' AND recurring_short = 0
      AND listed_at IS NOT NULL AND listed_at < ?
  `).bind(nowIso, otherBefore).run();
  if (expirePolymarketPending) {
    await db.prepare(`
      UPDATE markets SET active = 0, updated_at = ?
      WHERE platform = 'polymarket' AND status = 'pending' AND active = 1 AND updated_at < ?
    `).bind(nowIso, pendingBefore).run();
  }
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
