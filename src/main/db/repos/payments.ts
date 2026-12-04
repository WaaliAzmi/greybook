import type Database from 'better-sqlite3'
import type { PageOf, PageQuery, Payment, PaymentDirection, PaymentFilter, PaymentInput, PaymentMode, PaymentTotals } from '@shared/types'
import { cleanPageQuery } from '@shared/validation'

interface PaymentRow {
  id: number
  direction: PaymentDirection
  date: string
  party_id: number
  party_name: string
  amount_paisa: number
  mode: PaymentMode
  reference: string | null
  against_lot_no: number | null
  remarks: string | null
  created_at: string
  updated_at: string
}

export const mapPayment = (r: PaymentRow): Payment => ({
  id: r.id,
  direction: r.direction,
  date: r.date,
  partyId: r.party_id,
  partyName: r.party_name,
  amountPaisa: r.amount_paisa,
  mode: r.mode,
  reference: r.reference,
  againstLotNo: r.against_lot_no,
  remarks: r.remarks,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

const SELECT = `SELECT y.*, p.name AS party_name FROM payments y JOIN parties p ON p.id = y.party_id`

function paymentWhere(f: PaymentFilter): { sql: string; params: Record<string, unknown> } {
  const where: string[] = []
  if (f.direction) where.push('y.direction = @direction')
  if (f.from) where.push('y.date >= @from')
  if (f.to) where.push('y.date <= @to')
  if (f.partyId) where.push('y.party_id = @partyId')
  if (f.mode) where.push('y.mode = @mode')
  return {
    sql: where.length ? 'WHERE ' + where.join(' AND ') : '',
    params: {
      direction: f.direction ?? null,
      from: f.from ?? null,
      to: f.to ?? null,
      partyId: f.partyId ?? null,
      mode: f.mode ?? null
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
  date: p.date,
  partyId: p.partyId,
  amountPaisa: p.amountPaisa,
  mode: p.mode,
  reference: p.reference,
  againstLotNo: p.againstLotNo,
  remarks: p.remarks
})

export function insertPayment(db: Database.Database, p: PaymentInput, userId: number | null): Payment {
  const info = db
    .prepare(
      `INSERT INTO payments (direction, date, party_id, amount_paisa, mode, reference, against_lot_no, remarks, created_by)
       VALUES (@direction, @date, @partyId, @amountPaisa, @mode, @reference, @againstLotNo, @remarks, @userId)`
    )
    .run({ ...params(p), userId })
  return getPayment(db, Number(info.lastInsertRowid))!
}

export function updatePayment(db: Database.Database, id: number, p: PaymentInput): Payment {
  db.prepare(
    `UPDATE payments SET date=@date, party_id=@partyId, amount_paisa=@amountPaisa, mode=@mode, reference=@reference,
       against_lot_no=@againstLotNo, remarks=@remarks, updated_at=datetime('now','localtime')
     WHERE id=@id AND direction=@direction`
  ).run({ ...params(p), id })
  return getPayment(db, id)!
}

export function deletePayment(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM payments WHERE id = ?').run(id)
}
