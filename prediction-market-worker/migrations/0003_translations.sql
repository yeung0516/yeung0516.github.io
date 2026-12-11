-- One row per distinct market string. No secondary indexes, so an insert
-- is a single new translation and is not rewritten on later page views.
-- This file does not insert market rows or translation rows.

CREATE TABLE IF NOT EXISTS translations (
  source_hash TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  source_text TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  characters INTEGER NOT NULL CHECK (characters >= 0),
  created_at TEXT NOT NULL,
  PRIMARY KEY (source_hash, target_lang)
);
