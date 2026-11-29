-- GreyBook schema v2: saved cloth qualities, e.g. 40 40 76 86 90" Cotton 1/4 Auto-Jet

CREATE TABLE qualities (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Optional on each purchase / sale (entries saved before v2 have none).
ALTER TABLE trade_entries ADD COLUMN quality_id INTEGER REFERENCES qualities(id) ON DELETE RESTRICT;
CREATE INDEX ix_trade_quality ON trade_entries(quality_id);
