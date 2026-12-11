-- Cuts daily rows_written. Apply this before deploying the Worker that
-- references recent_at. This file does not insert market rows.
--
-- The UPDATE below rewrites each existing row once, so the recent-listing
-- index can serve the default two-day read. It is not part of the daily cron.

ALTER TABLE markets ADD COLUMN recent_at TEXT;

UPDATE markets SET recent_at = first_seen_at WHERE recent_at IS NULL;

DROP INDEX IF EXISTS idx_markets_active_status;
DROP INDEX IF EXISTS idx_markets_series;

-- Partial-style lookups for "active and first seen in this window".
-- recent_at is set once, when the row is inserted, so later time updates
-- do not rewrite this index. Deactivating a row does.
CREATE INDEX IF NOT EXISTS idx_markets_active_recent
  ON markets (active, recent_at);
