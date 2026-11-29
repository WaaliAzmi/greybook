-- GreyBook schema v1
-- Units: money in paisa, meters in centimeters (m x 100), GST rate in basis points (5% = 500).
-- Dates are 'YYYY-MM-DD' text.

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','user')),
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE parties (
  id                    INTEGER PRIMARY KEY,
  name                  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  type                  TEXT NOT NULL CHECK (type IN ('supplier','customer','both')),
  phone                 TEXT,
  address               TEXT,
  ntn_gst               TEXT,
  opening_balance_paisa INTEGER NOT NULL DEFAULT 0 CHECK (opening_balance_paisa >= 0),
  opening_side          TEXT NOT NULL DEFAULT 'Dr' CHECK (opening_side IN ('Dr','Cr')),
  is_active             INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at            TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at            TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE trade_entries (
  id                   INTEGER PRIMARY KEY,
  kind                 TEXT    NOT NULL CHECK (kind IN ('purchase','sale')),
  date                 TEXT    NOT NULL,
  lot_no               INTEGER NOT NULL CHECK (lot_no > 0),
  po                   TEXT,
  party_id             INTEGER NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  meters_cm            INTEGER NOT NULL CHECK (meters_cm > 0),
  l_short_cm           INTEGER NOT NULL DEFAULT 0 CHECK (l_short_cm >= 0),
  rejection_cm         INTEGER NOT NULL DEFAULT 0 CHECK (rejection_cm >= 0),
  net_meters_cm        INTEGER NOT NULL,
  rate_paisa           INTEGER NOT NULL CHECK (rate_paisa > 0),
  gst_applicable       INTEGER NOT NULL DEFAULT 0 CHECK (gst_applicable IN (0,1)),
  gst_rate_bp          INTEGER NOT NULL DEFAULT 0 CHECK (gst_rate_bp >= 0),
  amount_ex_gst_paisa  INTEGER NOT NULL,
  gst_amount_paisa     INTEGER NOT NULL DEFAULT 0,
  amount_inc_gst_paisa INTEGER NOT NULL,
  remarks              TEXT,
  created_by           INTEGER REFERENCES users(id),
  created_at           TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at           TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  CHECK (kind = 'sale' OR po IS NULL),
  CHECK (net_meters_cm = meters_cm - l_short_cm - rejection_cm AND net_meters_cm > 0),
  CHECK (gst_applicable = 1 OR (gst_rate_bp = 0 AND gst_amount_paisa = 0)),
  CHECK (amount_inc_gst_paisa = amount_ex_gst_paisa + gst_amount_paisa)
);
CREATE INDEX ix_trade_party_date ON trade_entries(party_id, date);
CREATE INDEX ix_trade_kind_date  ON trade_entries(kind, date);
CREATE INDEX ix_trade_lot        ON trade_entries(lot_no);

CREATE TABLE payments (
  id             INTEGER PRIMARY KEY,
  direction      TEXT    NOT NULL CHECK (direction IN ('received','paid')),
  date           TEXT    NOT NULL,
  party_id       INTEGER NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  amount_paisa   INTEGER NOT NULL CHECK (amount_paisa > 0),
  mode           TEXT    NOT NULL CHECK (mode IN ('cash','bank','cheque','online')),
  reference      TEXT,
  against_lot_no INTEGER CHECK (against_lot_no IS NULL OR against_lot_no > 0),
  remarks        TEXT,
  created_by     INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX ix_pay_party_date     ON payments(party_id, date);
CREATE INDEX ix_pay_direction_date ON payments(direction, date);
CREATE INDEX ix_pay_lot            ON payments(against_lot_no);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO settings (key, value) VALUES
  ('businessName', ''),
  ('businessAddress', ''),
  ('businessPhone', ''),
  ('defaultGstBp', '500'),
  ('idleLockMinutes', '30'),
  ('reportPaper', 'A4');
