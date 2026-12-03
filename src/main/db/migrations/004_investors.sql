-- GreyBook schema v4: Investor parties, investors' shares in purchases, optional Lot No.
--
-- SQLite can't relax a NOT NULL or CHECK constraint in place, so `parties` (new type) and
-- `trade_entries` (lot_no may be empty) are rebuilt: new table, copy every row with its id, drop
-- the old one, rename. The migration runner turns foreign keys off for this and checks them
-- (PRAGMA foreign_key_check) before committing.

CREATE TABLE parties_v4 (
  id                    INTEGER PRIMARY KEY,
  name                  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  type                  TEXT NOT NULL CHECK (type IN ('supplier','customer','both','investor')),
  phone                 TEXT,
  address               TEXT,
  ntn_gst               TEXT,
  opening_balance_paisa INTEGER NOT NULL DEFAULT 0 CHECK (opening_balance_paisa >= 0),
  opening_side          TEXT NOT NULL DEFAULT 'Dr' CHECK (opening_side IN ('Dr','Cr')),
  is_active             INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at            TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at            TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
INSERT INTO parties_v4 (id, name, type, phone, address, ntn_gst, opening_balance_paisa, opening_side,
                        is_active, created_at, updated_at)
  SELECT id, name, type, phone, address, ntn_gst, opening_balance_paisa, opening_side,
         is_active, created_at, updated_at
  FROM parties;
DROP TABLE parties;
ALTER TABLE parties_v4 RENAME TO parties;

CREATE TABLE trade_entries_v4 (
  id                   INTEGER PRIMARY KEY,
  kind                 TEXT    NOT NULL CHECK (kind IN ('purchase','sale')),
  date                 TEXT    NOT NULL,
  lot_no               INTEGER CHECK (lot_no IS NULL OR lot_no > 0),
  po                   TEXT,
  party_id             INTEGER NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  quality_id           INTEGER REFERENCES qualities(id) ON DELETE RESTRICT,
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
INSERT INTO trade_entries_v4 (id, kind, date, lot_no, po, party_id, quality_id, meters_cm, l_short_cm,
                              rejection_cm, net_meters_cm, rate_paisa, gst_applicable, gst_rate_bp,
                              amount_ex_gst_paisa, gst_amount_paisa, amount_inc_gst_paisa, remarks,
                              created_by, created_at, updated_at)
  SELECT id, kind, date, lot_no, po, party_id, quality_id, meters_cm, l_short_cm,
         rejection_cm, net_meters_cm, rate_paisa, gst_applicable, gst_rate_bp,
         amount_ex_gst_paisa, gst_amount_paisa, amount_inc_gst_paisa, remarks,
         created_by, created_at, updated_at
  FROM trade_entries;
DROP TABLE trade_entries;
ALTER TABLE trade_entries_v4 RENAME TO trade_entries;
CREATE INDEX ix_trade_party_date ON trade_entries(party_id, date);
CREATE INDEX ix_trade_kind_date  ON trade_entries(kind, date);
CREATE INDEX ix_trade_lot        ON trade_entries(lot_no);
CREATE INDEX ix_trade_quality    ON trade_entries(quality_id);

-- Investors' shares in purchases. Shares of one purchase add up to at most 100% (checked by the
-- app); the rest is the business's own money. Deleting a purchase removes its shares.
CREATE TABLE purchase_investors (
  id          INTEGER PRIMARY KEY,
  entry_id    INTEGER NOT NULL REFERENCES trade_entries(id) ON DELETE CASCADE,
  investor_id INTEGER NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  share_bp    INTEGER NOT NULL CHECK (share_bp > 0 AND share_bp <= 10000),
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (entry_id, investor_id)
);
CREATE INDEX ix_pinv_investor ON purchase_investors(investor_id);
