-- GreyBook schema v8: a sale's "Stock from", the purchase its cloth came from when the user sets it.
-- Stock is then taken from that purchase first (see valueStock). Deleting the purchase clears it.
-- Only a column is added: every row, id and balance stays the same.

ALTER TABLE trade_entries ADD COLUMN stock_from_entry_id INTEGER REFERENCES trade_entries(id) ON DELETE SET NULL;
CREATE INDEX idx_trade_entries_stock_from ON trade_entries(stock_from_entry_id) WHERE stock_from_entry_id IS NOT NULL;
