import type Database from 'better-sqlite3'
import type { Payment, PaymentDirection, PaymentFilter, PaymentInput, PaymentMode } from '@shared/types'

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

export function listPayments(db: Database.Database, f: PaymentFilter): Payment[] {
  const where: string[] = []
  if (f.direction) where.push('y.direction = @direction')
  if (f.from) where.push('y.date >= @from')
  if (f.to) where.push('y.date <= @to')
  if (f.partyId) where.push('y.party_id = @partyId')
  if (f.mode) where.push('y.mode = @mode')
  const rows = db
    .prepare(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY y.date, y.id`)
    .all({
      direction: f.direction ?? null,
      from: f.from ?? null,
      to: f.to ?? null,
      partyId: f.partyId ?? null,
      mode: f.mode ?? null
    })
  return (rows as PaymentRow[]).map(mapPayment)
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
