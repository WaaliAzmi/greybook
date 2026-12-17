-- GreyBook schema v6: a party can have several types (Supplier, Customer, Investor; a Broker only
-- on its own), an opening balance per account, payments tagged with the account they belong to,
-- profit owed to investors, and expenses with categories.
--
-- `parties` is rebuilt (its type CHECK and single opening balance go). The old opening balance goes
-- to the account it belongs to: Supplier → supplier, Customer → customer, Investor → investor, and
-- for "Both" to the customer account when the party owed us (Dr), else the supplier account, so
-- every party's total balance stays the same.

-- payments: which account (trade = supplier / customer, investor, broker)
ALTER TABLE payments ADD COLUMN account TEXT NOT NULL DEFAULT 'trade'
  CHECK (account IN ('trade','investor','broker'));
UPDATE payments SET account = 'investor' WHERE party_id IN (SELECT id FROM parties WHERE type = 'investor');
CREATE INDEX ix_pay_account_party ON payments(account, party_id);

CREATE TABLE party_openings (
  party_id     INTEGER NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  account      TEXT    NOT NULL CHECK (account IN ('supplier','customer','investor')),
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  side         TEXT    NOT NULL CHECK (side IN ('Dr','Cr')),
  PRIMARY KEY (party_id, account)
);
INSERT INTO party_openings (party_id, account, amount_paisa, side)
  SELECT id,
         CASE type
           WHEN 'both' THEN CASE opening_side WHEN 'Dr' THEN 'customer' ELSE 'supplier' END
           ELSE type
         END,
         opening_balance_paisa, opening_side
  FROM parties WHERE opening_balance_paisa > 0;

CREATE TABLE parties_v6 (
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
  CHECK (is_supplier + is_customer + is_investor + is_broker >= 1),
  CHECK (is_broker = 0 OR is_supplier + is_customer + is_investor = 0)
);
INSERT INTO parties_v6 (id, name, is_supplier, is_customer, is_investor, is_broker, phone, address, ntn_gst,
                        is_active, created_at, updated_at)
  SELECT id, name, type IN ('supplier','both'), type IN ('customer','both'), type = 'investor', 0,
         phone, address, ntn_gst, is_active, created_at, updated_at
  FROM parties;
DROP TABLE parties;
ALTER TABLE parties_v6 RENAME TO parties;

-- Profit owed to an investor: not a payment, but it adds to what we owe them. Optionally on one of
-- their received payments ("Received for"), as an amount or a percent of it.
CREATE TABLE investor_profits (
  id                 INTEGER PRIMARY KEY,
  date               TEXT    NOT NULL,
  investor_id        INTEGER NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
  amount_paisa       INTEGER NOT NULL CHECK (amount_paisa > 0),
  percent_bp         INTEGER CHECK (percent_bp IS NULL OR (percent_bp > 0 AND percent_bp <= 100000)),
  against_payment_id INTEGER REFERENCES payments(id) ON DELETE RESTRICT,
  remarks            TEXT,
  created_by         INTEGER REFERENCES users(id),
  created_at         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX ix_profit_investor_date ON investor_profits(investor_id, date);
CREATE INDEX ix_profit_against       ON investor_profits(against_payment_id);

CREATE TABLE expense_categories (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE expenses (
  id           INTEGER PRIMARY KEY,
  date         TEXT    NOT NULL,
  category_id  INTEGER NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  mode         TEXT    NOT NULL CHECK (mode IN ('cash','bank','cheque','online')),
  reference    TEXT,
  remarks      TEXT,
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX ix_expense_date     ON expenses(date);
CREATE INDEX ix_expense_category ON expenses(category_id, date);

INSERT OR IGNORE INTO settings (key, value) VALUES ('openingCashPaisa', '0'), ('openingBankPaisa', '0');
