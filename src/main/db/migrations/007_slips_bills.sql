-- GreyBook schema v7: contract Reference, temporary and original slip dates, rate optional until the
-- original slip, and bills of sale / purchase.
--
-- An entry is entered when the temporary slip comes (meters, rate if known) and completed when the
-- original slip comes (original slip date, L-short, rejection; a rate is needed by then).
-- `date` stays the date everything is filed under: the original slip date, or the temporary slip
-- date while the entry waits for its original slip. Existing entries keep their date as the
-- original slip date and have no temporary slip.
-- Without a rate an entry's amounts are 0, so it counts in stock meters but not in any balance.
--
-- SQLite can't change a column's constraints in place, so `trade_entries` is rebuilt, keeping
-- every row and id (purchase_investors refers to the ids).

CREATE TABLE trade_entries_v7 (
  id                   INTEGER PRIMARY KEY,
  kind                 TEXT    NOT NULL CHECK (kind IN ('purchase','sale')),
  date                 TEXT    NOT NULL,
  temp_slip_date       TEXT,
  original_slip_date   TEXT,
  reference            TEXT,
  lot_no               INTEGER CHECK (lot_no IS NULL OR lot_no > 0),
  po                   TEXT,
  party_id             INTEGER NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  quality_id           INTEGER REFERENCES qualities(id) ON DELETE RESTRICT,
  meters_cm            INTEGER NOT NULL CHECK (meters_cm > 0),
  l_short_cm           INTEGER NOT NULL DEFAULT 0 CHECK (l_short_cm >= 0),
  rejection_cm         INTEGER NOT NULL DEFAULT 0 CHECK (rejection_cm >= 0),
  net_meters_cm        INTEGER NOT NULL,
  rate_paisa           INTEGER CHECK (rate_paisa IS NULL OR rate_paisa > 0),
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
  CHECK (amount_inc_gst_paisa = amount_ex_gst_paisa + gst_amount_paisa),
  CHECK (temp_slip_date IS NOT NULL OR original_slip_date IS NOT NULL),
  CHECK (date = COALESCE(original_slip_date, temp_slip_date)),
  CHECK (original_slip_date IS NULL OR temp_slip_date IS NULL OR original_slip_date >= temp_slip_date),
  CHECK (original_slip_date IS NULL OR rate_paisa IS NOT NULL),
  CHECK (rate_paisa IS NOT NULL OR (amount_ex_gst_paisa = 0 AND gst_amount_paisa = 0))
);

INSERT INTO trade_entries_v7 (id, kind, date, temp_slip_date, original_slip_date, reference, lot_no, po,
                              party_id, quality_id, meters_cm, l_short_cm, rejection_cm, net_meters_cm,
                              rate_paisa, gst_applicable, gst_rate_bp, amount_ex_gst_paisa,
                              gst_amount_paisa, amount_inc_gst_paisa, remarks, created_by, created_at,
                              updated_at)
  SELECT id, kind, date, NULL, date, NULL, lot_no, po, party_id, quality_id, meters_cm, l_short_cm,
         rejection_cm, net_meters_cm, rate_paisa, gst_applicable, gst_rate_bp, amount_ex_gst_paisa,
         gst_amount_paisa, amount_inc_gst_paisa, remarks, created_by, created_at, updated_at
  FROM trade_entries;
DROP TABLE trade_entries;
ALTER TABLE trade_entries_v7 RENAME TO trade_entries;

CREATE INDEX ix_trade_party_date ON trade_entries(party_id, date);
CREATE INDEX ix_trade_kind_date  ON trade_entries(kind, date);
CREATE INDEX ix_trade_lot        ON trade_entries(lot_no);
CREATE INDEX ix_trade_quality    ON trade_entries(quality_id);
CREATE INDEX ix_trade_party_lot  ON trade_entries(party_id, lot_no);
CREATE INDEX ix_trade_reference  ON trade_entries(kind, party_id, reference COLLATE NOCASE);

-- Bills. A bill is for one party: either one Reference (contract) — its lines are that party's
-- rated entries with the Reference, so later waves join it — or entries picked by hand (entries
-- without a Reference), listed in bill_entries. Numbers run per kind and are never reused;
-- a cancelled bill keeps its number and frees its entries.
CREATE TABLE bills (
  id           INTEGER PRIMARY KEY,
  kind         TEXT    NOT NULL CHECK (kind IN ('purchase','sale')),
  number       INTEGER NOT NULL CHECK (number > 0),
  party_id     INTEGER NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  reference    TEXT,
  date         TEXT    NOT NULL,
  revised_at   TEXT,
  cancelled_at TEXT,
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (kind, number)
);
-- one open bill per party and Reference
CREATE UNIQUE INDEX ux_bill_reference ON bills(kind, party_id, reference COLLATE NOCASE)
  WHERE reference IS NOT NULL AND cancelled_at IS NULL;
CREATE INDEX ix_bill_party ON bills(party_id);

CREATE TABLE bill_entries (
  bill_id  INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  entry_id INTEGER NOT NULL REFERENCES trade_entries(id) ON DELETE CASCADE,
  -- 0 once the bill is cancelled: the entry is free for another bill
  active   INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  PRIMARY KEY (bill_id, entry_id)
);
-- an entry is on at most one open bill
CREATE UNIQUE INDEX ux_bill_entry_active ON bill_entries(entry_id) WHERE active = 1;
