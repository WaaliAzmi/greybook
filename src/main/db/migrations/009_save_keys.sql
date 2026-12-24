-- GreyBook schema v9: the save key of a new entry, payment or expense. The form sends a new key
-- with each new record; a second request with the same key (a Save pressed again after the
-- answer was lost) gets the record already saved, not a second copy.
-- Only columns are added: every row, id and balance stays the same.

ALTER TABLE trade_entries ADD COLUMN save_key TEXT;
ALTER TABLE payments ADD COLUMN save_key TEXT;
ALTER TABLE expenses ADD COLUMN save_key TEXT;
CREATE UNIQUE INDEX idx_trade_entries_save_key ON trade_entries(save_key) WHERE save_key IS NOT NULL;
CREATE UNIQUE INDEX idx_payments_save_key ON payments(save_key) WHERE save_key IS NOT NULL;
CREATE UNIQUE INDEX idx_expenses_save_key ON expenses(save_key) WHERE save_key IS NOT NULL;
