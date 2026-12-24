-- Cuts collector rows read. Apply this before deploying the Worker that
-- names these indexes. This file does not insert market rows.
--
-- Each index covers only the active rows one collector query needs.
-- idx_markets_active_recent stays in place for the page list and summary.
-- Building an index writes one row per indexed market. ANALYZE stores
-- planner statistics and does not change market rows.

CREATE INDEX IF NOT EXISTS idx_markets_active_new_listed
  ON markets (recurring_short, listed_at)
  WHERE active = 1 AND status = 'new';

CREATE INDEX IF NOT EXISTS idx_markets_active_kalshi_series
  ON markets (platform, series_key)
  WHERE active = 1 AND platform = 'kalshi';

CREATE INDEX IF NOT EXISTS idx_markets_active_pending
  ON markets (platform, seen_on_events)
  WHERE active = 1 AND status = 'pending';

ANALYZE;
