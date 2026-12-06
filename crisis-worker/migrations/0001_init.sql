-- History and shared API budgets for the crisis indicator.
-- The public snapshot itself is served from KV. These tables are the
-- durable store the scheduled Worker writes.

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_usage (
  provider TEXT NOT NULL,
  window_kind TEXT NOT NULL,
  window_start TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (provider, window_kind, window_start)
);
