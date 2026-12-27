import type Database from 'better-sqlite3'
import type {
  LotTotal,
  PageOf,
  PageQuery,
  Payment,
  PaymentDirection,
  PaymentFilter,
  PaymentInput,
  PaymentAccount,
  PaymentMode,
  PaymentTotals,
  ReceivedForRow
} from '@shared/types'
import { cleanPageQuery } from '@shared/validation'

interface PaymentRow {
  id: number
  direction: PaymentDirection
  account: PaymentAccount
  date: string
  party_id: number
  party_name: string
  amount_paisa: number
  mode: PaymentMode
  reference: string | null
  against_lot_no: number | null
  remarks: string | null
  percent_bp: number | null
  against_payment_id: number | null
  ap_date: string | null
  ap_amount_paisa: number | null
  ap_remarks: string | null
  lot_paid_in_full: number
  created_at: string
  updated_at: string
}

export const mapPayment = (r: PaymentRow): Payment => ({
  id: r.id,
  direction: r.direction,
  account: r.account,
  date: r.date,
  partyId: r.party_id,
  partyName: r.party_name,
  amountPaisa: r.amount_paisa,
  mode: r.mode,
  reference: r.reference,
  againstLotNo: r.against_lot_no,
  remarks: r.remarks,
  percentBp: r.percent_bp ?? null,
  againstPaymentId: r.against_payment_id ?? null,
  againstPayment:
    r.against_payment_id && r.ap_date !== null && r.ap_amount_paisa !== null
      ? { date: r.ap_date, amountPaisa: r.ap_amount_paisa, remarks: r.ap_remarks }
      : null,
  lotPaidInFull: r.lot_paid_in_full === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

/**
 * 1 when payments with this payment's party against its lot, in its direction, cover the party's
 * total with GST on the lot (purchases for 'paid', sales for 'received'). 0 without a lot.
 */
const LOT_PAID_IN_FULL = `(y.against_lot_no IS NOT NULL AND
  COALESCE((SELECT SUM(t.amount_inc_gst_paisa) FROM trade_entries t
    WHERE t.party_id = y.party_id AND t.lot_no = y.against_lot_no
      AND t.kind = CASE y.direction WHEN 'paid' THEN 'purchase' ELSE 'sale' END), 0) > 0
  AND (SELECT SUM(z.amount_paisa) FROM payments z
    WHERE z.party_id = y.party_id AND z.against_lot_no = y.against_lot_no AND z.direction = y.direction)
  >= (SELECT SUM(t.amount_inc_gst_paisa) FROM trade_entries t
    WHERE t.party_id = y.party_id AND t.lot_no = y.against_lot_no
      AND t.kind = CASE y.direction WHEN 'paid' THEN 'purchase' ELSE 'sale' END))`

/** Every payment query selects this; `ap` is the received payment a paid one is against. */
export const PAYMENT_SELECT = `SELECT y.*, p.name AS party_name,
    ap.date AS ap_date, ap.amount_paisa AS ap_amount_paisa, ap.remarks AS ap_remarks,
    ${LOT_PAID_IN_FULL} AS lot_paid_in_full
  FROM payments y JOIN parties p ON p.id = y.party_id
  LEFT JOIN payments ap ON ap.id = y.against_payment_id`
const SELECT = PAYMENT_SELECT

/** "%" and "_" typed in a search mean themselves */
const likeParam = (s: string): string => `%${s.trim().replace(/[\\%_]/g, (c) => '\\' + c)}%`

const ACCOUNTS: PaymentAccount[] = ['trade', 'investor', 'broker', 'other']

function paymentWhere(f: PaymentFilter): { sql: string; params: Record<string, unknown> } {
  const accounts = ACCOUNTS.filter((a) => f.accounts?.includes(a))
  const where: string[] = []
  if (f.direction) where.push('y.direction = @direction')
  if (f.account) where.push('y.account = @account')
  if (accounts.length) where.push(`y.account IN (${accounts.map((_, i) => '@acc' + i).join(', ')})`)
  if (f.from) where.push('y.date >= @from')
  if (f.to) where.push('y.date <= @to')
  if (f.partyId) where.push('y.party_id = @partyId')
  if (f.mode) where.push('y.mode = @mode')
  if (f.search?.trim()) {
    where.push("(y.remarks LIKE @search ESCAPE '\\' OR y.reference LIKE @search ESCAPE '\\')")
  }
  return {
    sql: where.length ? 'WHERE ' + where.join(' AND ') : '',
    params: {
      direction: f.direction ?? null,
      account: f.account ?? null,
      ...Object.fromEntries(accounts.map((a, i) => ['acc' + i, a])),
      from: f.from ?? null,
      to: f.to ?? null,
      partyId: f.partyId ?? null,
      mode: f.mode ?? null,
      search: f.search?.trim() ? likeParam(f.search) : null
    }
  }
}

export function listPayments(db: Database.Database, f: PaymentFilter): Payment[] {
  const w = paymentWhere(f)
  return (db.prepare(`${SELECT} ${w.sql} ORDER BY y.date, y.id`).all(w.params) as PaymentRow[]).map(mapPayment)
}

/** One batch of payments by date, with the count and total of every match. */
export function listPaymentsPage(db: Database.Database, f: PaymentFilter & Partial<PageQuery>): PageOf<Payment, PaymentTotals> {
  const q = cleanPageQuery(f)
  const w = paymentWhere(f)
  const agg = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(y.amount_paisa), 0) AS amount FROM payments y ${w.sql}`).get(w.params) as {
    n: number
    amount: number
  }
  const dir = q.sort === 'desc' ? 'DESC' : 'ASC'
  const rows = db
    .prepare(`${SELECT} ${w.sql} ORDER BY y.date ${dir}, y.id ${dir} LIMIT @limit OFFSET @offset`)
    .all({ ...w.params, limit: q.pageSize, offset: q.offset }) as PaymentRow[]
  return { rows: rows.map(mapPayment), total: agg.n, page: q.page, pageSize: q.pageSize, totals: { amountPaisa: agg.amount } }
}

export function listPaymentsByLot(db: Database.Database, lotNo: number): Payment[] {
  return (db.prepare(`${SELECT} WHERE y.against_lot_no = ? ORDER BY y.date, y.id`).all(lotNo) as PaymentRow[]).map(
    mapPayment
  )
}

export function getPayment(db: Database.Database, id: number): Payment | null {
  const r = db.prepare(`${SELECT} WHERE y.id = ?`).get(id) as PaymentRow | undefined
  return r ? mapPayment(r) : null
}

const params = (p: PaymentInput) => ({
  direction: p.direction,
  account: p.account ?? 'trade',
  date: p.date,
  partyId: p.partyId,
  amountPaisa: p.amountPaisa,
  mode: p.mode,
  reference: p.reference,
  againstLotNo: p.againstLotNo,
  remarks: p.remarks,
  percentBp: p.percentBp ?? null,
  againstPaymentId: p.againstPaymentId ?? null
})

export function insertPayment(db: Database.Database, p: PaymentInput, userId: number | null): Payment {
  const info = db
    .prepare(
      `INSERT INTO payments (direction, account, date, party_id, amount_paisa, mode, reference, against_lot_no, remarks,
         percent_bp, against_payment_id, save_key, created_by)
       VALUES (@direction, @account, @date, @partyId, @amountPaisa, @mode, @reference, @againstLotNo, @remarks,
         @percentBp, @againstPaymentId, @saveKey, @userId)`
    )
    .run({ ...params(p), saveKey: p.saveKey ?? null, userId })
  return getPayment(db, Number(info.lastInsertRowid))!
}

export function updatePayment(db: Database.Database, id: number, p: PaymentInput): Payment {
  db.prepare(
    `UPDATE payments SET date=@date, party_id=@partyId, amount_paisa=@amountPaisa, mode=@mode, reference=@reference,
       against_lot_no=@againstLotNo, remarks=@remarks, percent_bp=@percentBp, against_payment_id=@againstPaymentId,
       updated_at=datetime('now','localtime')
     WHERE id=@id AND direction=@direction AND account=@account`
  ).run({ ...params(p), id })
  return getPayment(db, id)!
}

/** How many payments paid, and profit owed records, are for this (received) payment. */
export function countPaidAgainst(db: Database.Database, id: number): number {
  return (
    db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM payments WHERE against_payment_id = @id)
           + (SELECT COUNT(*) FROM investor_profits WHERE against_payment_id = @id) AS n`
      )
      .get({ id }) as { n: number }
  ).n
}

/**
 * Every payment received from the investor ("Received for"), with the profit owed on it and what
 * has been paid for it (all dates). Left to pay = received + profit owed − paid. Newest first.
 */
export function receivedFor(db: Database.Database, investorId: number): ReceivedForRow[] {
  const rows = db
    .prepare(
      `SELECT r.id, r.date, r.remarks, r.amount_paisa,
         COALESCE((SELECT SUM(amount_paisa) FROM investor_profits WHERE against_payment_id = r.id), 0) AS profit,
         COALESCE((SELECT SUM(amount_paisa) FROM payments WHERE against_payment_id = r.id), 0) AS paid
       FROM payments r
       WHERE r.party_id = ? AND r.account = 'investor' AND r.direction = 'received'
       ORDER BY r.date DESC, r.id DESC`
    )
    .all(investorId) as { id: number; date: string; remarks: string | null; amount_paisa: number; profit: number; paid: number }[]
  return rows.map((r) => ({
    paymentId: r.id,
    date: r.date,
    remarks: r.remarks,
    receivedPaisa: r.amount_paisa,
    profitOwedPaisa: r.profit,
    paidPaisa: r.paid,
    leftPaisa: r.amount_paisa + r.profit - r.paid
  }))
}

/** A party's total on a lot (purchases for 'paid', sales for 'received') and what's been paid against it. */
export function lotTotal(
  db: Database.Database,
  partyId: number,
  lotNo: number,
  direction: PaymentDirection,
  excludeId?: number
): LotTotal {
  const r = db
    .prepare(
      `SELECT
         COALESCE((SELECT SUM(amount_inc_gst_paisa) FROM trade_entries
                   WHERE party_id = @partyId AND lot_no = @lotNo AND kind = @kind), 0) AS total,
         COALESCE((SELECT SUM(amount_paisa) FROM payments
                   WHERE party_id = @partyId AND against_lot_no = @lotNo AND direction = @direction AND account = 'trade'
                     AND id <> @excludeId), 0) AS paid`
    )
    .get({ partyId, lotNo, direction, kind: direction === 'paid' ? 'purchase' : 'sale', excludeId: excludeId ?? 0 }) as {
    total: number
    paid: number
  }
  return { totalPaisa: r.total, paidPaisa: r.paid }
}

export function deletePayment(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM payments WHERE id = ?').run(id)
}
