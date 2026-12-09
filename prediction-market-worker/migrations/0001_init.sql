-- Shared prediction-market dataset. The collector inserts rows from the
-- public Kalshi and Polymarket APIs. This file does not seed market rows.

CREATE TABLE IF NOT EXISTS markets (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL CHECK (platform IN ('kalshi', 'polymarket')),
  native_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('new', 'pending')),
  listed_at TEXT,
  open_at TEXT,
  close_at TEXT,
  url TEXT NOT NULL,
  series_key TEXT NOT NULL DEFAULT '',
  series_frequency TEXT NOT NULL DEFAULT '',
  recurring_short INTEGER NOT NULL DEFAULT 0 CHECK (recurring_short IN (0, 1)),
  upstream_status TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL,
  catalog_generation INTEGER NOT NULL DEFAULT 0,
  seen_on_events INTEGER NOT NULL DEFAULT 0 CHECK (seen_on_events IN (0, 1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  first_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_markets_active_status
  ON markets (active, status, platform);

CREATE INDEX IF NOT EXISTS idx_markets_series
  ON markets (platform, series_key);

CREATE TABLE IF NOT EXISTS series_meta (
  platform TEXT NOT NULL,
  ticker TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  frequency TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (platform, ticker)
);

CREATE TABLE IF NOT EXISTS crawl_state (
  feed TEXT PRIMARY KEY,
  cursor TEXT NOT NULL DEFAULT '',
  generation INTEGER NOT NULL DEFAULT 1,
  pages_done INTEGER NOT NULL DEFAULT 0,
  last_http_status INTEGER,
  last_error TEXT,
  last_success_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- One integer per Hong Kong week. No visitor identifier.
CREATE TABLE IF NOT EXISTS visitor_weeks (
  week_start TEXT PRIMARY KEY,
  count INTEGER NOT NULL CHECK (count >= 0)
);

-- Short-lived abuse buckets. bucket is a hash prefix plus an hour, not an IP.
-- The collector deletes expired rows. Nothing in this table is shown on the page.
CREATE TABLE IF NOT EXISTS abuse_windows (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
