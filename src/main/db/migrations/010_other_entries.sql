-- GreyBook schema v10: Other entries, Other accounts, and payments For: Other.
-- An Other entry is an amount that is not for cloth: Dr = the party owes us (or money in), Cr = we
-- owe the party (or money out). kind 'asset' is a fixed asset bought (Cr, on the Balance Sheet at
-- cost) or sold (Dr, asset_entry_id = the entry that bought it); kind 'other' is other income (Dr)
-- or expense (Cr). An entry is with a party (or an Other account) and goes on its Other account,
-- or with no party and is paid or received at once by its mode (cash, bank, ...).
-- An Other account (is_account) is a party that is not a trading party, e.g. "Car loan"; it only
-- has an Other account, so it can't be any other type.
-- Payments get a fourth account, 'other', which settles a party's Other account. SQLite can't
-- change a CHECK in place, so the parties and payments tables are rebuilt with the same ids and rows.

CREATE TABLE parties_v10 (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  is_supplier INTEGER NOT NULL DEFAULT 0 CHECK (is_supplier IN (0,1)),
  is_customer INTEGER NOT NULL DEFAULT 0 CHECK (is_customer IN (0,1)),
  is_investor INTEGER NOT NULL DEFAULT 0 CHECK (is_investor IN (0,1)),
  is_broker   INTEGER NOT NULL DEFAULT 0 CHECK (is_broker IN (0,1)),
  phone       TEXT,
  address     TEXT,
  ntn_gst     TEXT,
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  is_account  INTEGER NOT NULL DEFAULT 0 CHECK (is_account IN (0,1)),
  CHECK (is_supplier + is_customer + is_investor + is_broker + is_account >= 1),
  CHECK (is_broker = 0 OR is_supplier + is_customer + is_investor + is_account = 0),
  CHECK (is_account = 0 OR is_supplier + is_customer + is_investor + is_broker = 0)
);
INSERT INTO parties_v10 (id, name, is_supplier, is_customer, is_investor, is_broker, phone, address, ntn_gst,
                         is_active, created_at, updated_at)
  SELECT id, name, is_supplier, is_customer, is_investor, is_broker, phone, address, ntn_gst,
         is_active, created_at, updated_at
  FROM parties;
DROP TABLE parties;
ALTER TABLE parties_v10 RENAME TO parties;

CREATE TABLE other_entries (
  id             INTEGER PRIMARY KEY,
  date           TEXT    NOT NULL,
  party_id       INTEGER REFERENCES parties(id) ON DELETE RESTRICT,
  mode           TEXT CHECK (mode IS NULL OR mode IN ('cash','bank','cheque','online')),
  side           TEXT    NOT NULL CHECK (side IN ('Dr','Cr')),
  kind           TEXT    NOT NULL CHECK (kind IN ('asset','other')),
  asset_entry_id INTEGER REFERENCES other_entries(id) ON DELETE RESTRICT,
  amount_paisa   INTEGER NOT NULL CHECK (amount_paisa > 0),
  description    TEXT    NOT NULL,
  save_key       TEXT,
  created_by     INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  CHECK ((kind = 'asset' AND side = 'Dr') = (asset_entry_id IS NOT NULL)),
  CHECK ((party_id IS NULL) = (mode IS NOT NULL))
);
CREATE INDEX ix_other_party_date ON other_entries(party_id, date);
CREATE INDEX ix_other_date ON other_entries(date);
CREATE UNIQUE INDEX idx_other_entries_asset ON other_entries(asset_entry_id) WHERE asset_entry_id IS NOT NULL;
CREATE UNIQUE INDEX idx_other_entries_save_key ON other_entries(save_key) WHERE save_key IS NOT NULL;

CREATE TABLE payments_v10 (
  id                 INTEGER PRIMARY KEY,
  direction          TEXT    NOT NULL CHECK (direction IN ('received','paid')),
  date               TEXT    NOT NULL,
  party_id           INTEGER NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  amount_paisa       INTEGER NOT NULL CHECK (amount_paisa > 0),
  mode               TEXT    NOT NULL CHECK (mode IN ('cash','bank','cheque','online')),
  reference          TEXT,
  against_lot_no     INTEGER CHECK (against_lot_no IS NULL OR against_lot_no > 0),
  remarks            TEXT,
  created_by         INTEGER REFERENCES users(id),
  created_at         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  percent_bp         INTEGER CHECK (percent_bp IS NULL OR (percent_bp > 0 AND percent_bp <= 100000)),
  against_payment_id INTEGER REFERENCES payments(id) ON DELETE RESTRICT,
  account            TEXT    NOT NULL DEFAULT 'trade' CHECK (account IN ('trade','investor','broker','other')),
  save_key           TEXT
);
INSERT INTO payments_v10 (id, direction, date, party_id, amount_paisa, mode, reference, against_lot_no, remarks,
                          created_by, created_at, updated_at, percent_bp, against_payment_id, account, save_key)
  SELECT id, direction, date, party_id, amount_paisa, mode, reference, against_lot_no, remarks,
         created_by, created_at, updated_at, percent_bp, against_payment_id, account, save_key
  FROM payments;
DROP TABLE payments;
ALTER TABLE payments_v10 RENAME TO payments;
CREATE INDEX ix_pay_party_date      ON payments(party_id, date);
CREATE INDEX ix_pay_direction_date  ON payments(direction, date);
CREATE INDEX ix_pay_lot             ON payments(against_lot_no);
CREATE INDEX ix_pay_against_payment ON payments(against_payment_id);
CREATE INDEX ix_pay_party_lot       ON payments(party_id, against_lot_no);
CREATE INDEX ix_pay_account_party   ON payments(account, party_id);
CREATE UNIQUE INDEX idx_payments_save_key ON payments(save_key) WHERE save_key IS NOT NULL;
