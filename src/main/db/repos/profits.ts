import type Database from 'better-sqlite3'
import type { InvestorProfit, InvestorProfitInput } from '@shared/types'

interface ProfitRow {
  id: number
  date: string
  investor_id: number
  investor_name: string
  amount_paisa: number
  percent_bp: number | null
  against_payment_id: number | null
  ap_date: string | null
  ap_amount_paisa: number | null
  ap_remarks: string | null
  remarks: string | null
  created_at: string
  updated_at: string
}

const map = (r: ProfitRow): InvestorProfit => ({
  id: r.id,
  date: r.date,
  investorId: r.investor_id,
  investorName: r.investor_name,
  amountPaisa: r.amount_paisa,
  percentBp: r.percent_bp,
  againstPaymentId: r.against_payment_id,
  againstPayment:
    r.against_payment_id && r.ap_date !== null && r.ap_amount_paisa !== null
      ? { date: r.ap_date, amountPaisa: r.ap_amount_paisa, remarks: r.ap_remarks }
      : null,
  remarks: r.remarks,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

const SELECT = `SELECT x.*, p.name AS investor_name,
    ap.date AS ap_date, ap.amount_paisa AS ap_amount_paisa, ap.remarks AS ap_remarks
  FROM investor_profits x JOIN parties p ON p.id = x.investor_id
  LEFT JOIN payments ap ON ap.id = x.against_payment_id`

/** An investor's profit owed records in a period (either end optional), by date. */
export function listProfits(db: Database.Database, investorId: number, from?: string | null, to?: string | null): InvestorProfit[] {
  return (
    db
      .prepare(
        `${SELECT} WHERE x.investor_id = @id AND (@from IS NULL OR x.date >= @from) AND (@to IS NULL OR x.date <= @to)
         ORDER BY x.date, x.id`
      )
      .all({ id: investorId, from: from ?? null, to: to ?? null }) as ProfitRow[]
  ).map(map)
}

export function getProfit(db: Database.Database, id: number): InvestorProfit | null {
  const r = db.prepare(`${SELECT} WHERE x.id = ?`).get(id) as ProfitRow | undefined
  return r ? map(r) : null
}

const params = (p: InvestorProfitInput) => ({
  date: p.date,
  investorId: p.investorId,
  amountPaisa: p.amountPaisa,
  percentBp: p.percentBp ?? null,
  againstPaymentId: p.againstPaymentId ?? null,
  remarks: p.remarks
})

export function insertProfit(db: Database.Database, p: InvestorProfitInput, userId: number | null): InvestorProfit {
  const info = db
    .prepare(
      `INSERT INTO investor_profits (date, investor_id, amount_paisa, percent_bp, against_payment_id, remarks, created_by)
       VALUES (@date, @investorId, @amountPaisa, @percentBp, @againstPaymentId, @remarks, @userId)`
    )
    .run({ ...params(p), userId })
  return getProfit(db, Number(info.lastInsertRowid))!
}

export function updateProfit(db: Database.Database, id: number, p: InvestorProfitInput): InvestorProfit {
  db.prepare(
    `UPDATE investor_profits SET date=@date, investor_id=@investorId, amount_paisa=@amountPaisa, percent_bp=@percentBp,
       against_payment_id=@againstPaymentId, remarks=@remarks, updated_at=datetime('now','localtime')
     WHERE id=@id`
  ).run({ ...params(p), id })
  return getProfit(db, id)!
}

export function deleteProfit(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM investor_profits WHERE id = ?').run(id)
}
