import type Database from 'better-sqlite3'
import { shareOf } from '@shared/calc'
import { PAID_IN_FULL } from './entries'
import type { InvestmentRow, InvestorShareInput, PurchaseInvestor } from '@shared/types'

/** Investors of each of these purchases (amounts from each purchase's total with GST). */
export function investorsForEntries(
  db: Database.Database,
  entries: { id: number; amountIncGstPaisa: number }[]
): Map<number, PurchaseInvestor[]> {
  const out = new Map<number, PurchaseInvestor[]>()
  if (entries.length === 0) return out
  const amount = new Map(entries.map((e) => [e.id, e.amountIncGstPaisa]))
  const rows = db
    .prepare(
      `SELECT pi.entry_id, pi.investor_id, pi.share_bp, p.name AS investor_name
       FROM purchase_investors pi JOIN parties p ON p.id = pi.investor_id
       WHERE pi.entry_id IN (SELECT value FROM json_each(?))
       ORDER BY pi.id`
    )
    .all(JSON.stringify(entries.map((e) => e.id))) as {
    entry_id: number
    investor_id: number
    share_bp: number
    investor_name: string
  }[]
  for (const r of rows) {
    const list = out.get(r.entry_id) ?? []
    list.push({
      investorId: r.investor_id,
      investorName: r.investor_name,
      shareBp: r.share_bp,
      amountPaisa: shareOf(amount.get(r.entry_id) ?? 0, r.share_bp)
    })
    out.set(r.entry_id, list)
  }
  return out
}

/** Replace all investors of a purchase. */
export function setEntryInvestors(db: Database.Database, entryId: number, shares: InvestorShareInput[]): void {
  db.prepare('DELETE FROM purchase_investors WHERE entry_id = ?').run(entryId)
  const ins = db.prepare('INSERT INTO purchase_investors (entry_id, investor_id, share_bp) VALUES (?, ?, ?)')
  for (const s of shares) ins.run(entryId, s.investorId, s.shareBp)
}

/** Add an investor to a purchase, or change their share. */
export function upsertShare(db: Database.Database, entryId: number, investorId: number, shareBp: number): void {
  db.prepare(
    `INSERT INTO purchase_investors (entry_id, investor_id, share_bp) VALUES (?, ?, ?)
     ON CONFLICT (entry_id, investor_id)
     DO UPDATE SET share_bp = excluded.share_bp, updated_at = datetime('now','localtime')`
  ).run(entryId, investorId, shareBp)
}

export function removeShare(db: Database.Database, entryId: number, investorId: number): boolean {
  return db.prepare('DELETE FROM purchase_investors WHERE entry_id = ? AND investor_id = ?').run(entryId, investorId).changes > 0
}

/** Shares of one purchase held by investors other than `investorId`. */
export function otherShares(db: Database.Database, entryId: number, investorId: number): number {
  const r = db
    .prepare('SELECT COALESCE(SUM(share_bp), 0) AS bp FROM purchase_investors WHERE entry_id = ? AND investor_id <> ?')
    .get(entryId, investorId) as { bp: number }
  return r.bp
}

export function sharesOfEntry(db: Database.Database, entryId: number): InvestorShareInput[] {
  return (
    db.prepare('SELECT investor_id, share_bp FROM purchase_investors WHERE entry_id = ? ORDER BY id').all(entryId) as {
      investor_id: number
      share_bp: number
    }[]
  ).map((r) => ({ investorId: r.investor_id, shareBp: r.share_bp }))
}

/** The purchases an investor has a share in, oldest first; optionally within dates. */
export function investmentsOf(db: Database.Database, investorId: number, from: string | null, to: string): InvestmentRow[] {
  const rows = db
    .prepare(
      `SELECT e.id, e.date, e.lot_no, p.name AS supplier_name, q.name AS quality_name, e.net_meters_cm,
              e.amount_inc_gst_paisa, pi.share_bp,
              (SELECT SUM(share_bp) FROM purchase_investors x WHERE x.entry_id = e.id) AS total_bp,
              ${PAID_IN_FULL} AS paid_in_full
       FROM purchase_investors pi
       JOIN trade_entries e ON e.id = pi.entry_id
       JOIN parties p ON p.id = e.party_id
       LEFT JOIN qualities q ON q.id = e.quality_id
       WHERE pi.investor_id = @investorId AND (@from IS NULL OR e.date >= @from) AND e.date <= @to
       ORDER BY e.date, e.id`
    )
    .all({ investorId, from, to }) as {
    id: number
    date: string
    lot_no: number | null
    supplier_name: string
    quality_name: string | null
    net_meters_cm: number
    amount_inc_gst_paisa: number
    share_bp: number
    total_bp: number
    paid_in_full: number
  }[]
  return rows.map((r) => ({
    entryId: r.id,
    date: r.date,
    lotNo: r.lot_no,
    supplierName: r.supplier_name,
    qualityName: r.quality_name,
    netMetersCm: r.net_meters_cm,
    purchasePaisa: r.amount_inc_gst_paisa,
    shareBp: r.share_bp,
    amountPaisa: shareOf(r.amount_inc_gst_paisa, r.share_bp),
    totalShareBp: r.total_bp,
    paidInFull: r.paid_in_full === 1
  }))
}
