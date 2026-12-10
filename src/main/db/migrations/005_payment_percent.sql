-- GreyBook schema v5: a percent on payments, and investor payments paid against a received one.
--
-- percent_bp: optional, in basis points (5000 = 50%). Of the party's total on against_lot_no, or
--   of the received payment against_payment_id. Stored as entered; the amount is what counts.
-- against_payment_id: a payment paid to an investor against one of their received payments. A
--   received payment with payments against it can't be deleted.
-- Only columns are added, so no table is rebuilt.

ALTER TABLE payments ADD COLUMN percent_bp INTEGER
  CHECK (percent_bp IS NULL OR (percent_bp > 0 AND percent_bp <= 100000));
ALTER TABLE payments ADD COLUMN against_payment_id INTEGER REFERENCES payments(id) ON DELETE RESTRICT;

CREATE INDEX ix_pay_against_payment ON payments(against_payment_id);
-- "paid in full" sums payments by party and lot, and entries by party and lot
CREATE INDEX ix_pay_party_lot   ON payments(party_id, against_lot_no);
CREATE INDEX ix_trade_party_lot ON trade_entries(party_id, lot_no);
