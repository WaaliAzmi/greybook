/**
 * Double entries and Check books for the desktop app: the records and reports come from SQLite,
 * the checking is done by @shared/checks (the same code GreyBook Cloud uses).
 */
import type Database from 'better-sqlite3'
import {
  buildBookCheck,
  entryText,
  expenseText,
  otherText,
  paymentText,
  type CheckEntry,
  type CheckExpense,
  type CheckOther,
  type CheckPayment,
  type CheckProfit
} from '@shared/checks'
import { outstandingRow } from '@shared/ledger'
import { valueStock } from '@shared/statements'
import type { BookCheckReport, SimilarQuery, SimilarRecord } from '@shared/types'
import { firstIssue, isIsoDate, similarQuerySchema } from '@shared/validation'
import { AppError } from '../errors'
import { partyTotals } from './reports'
import { balanceSheet, profitLoss, stockMoves, trialBalance } from './statements'

interface EntryRow {
  id: number
  kind: 'purchase' | 'sale'
  date: string
  party_id: number
  party_name: string
  quality_id: number | null
  quality_name: string | null
  lot_no: number | null
  meters_cm: number
  l_short_cm: number
  rejection_cm: number
  net_meters_cm: number
  rate_paisa: number | null
  gst_applicable: number
  gst_rate_bp: number
  amount_ex_gst_paisa: number | null
  gst_amount_paisa: number | null
  amount_inc_gst_paisa: number | null
}

const ENTRY_SQL = `SELECT e.id, e.kind, e.date, e.party_id, p.name AS party_name, e.quality_id, q.name AS quality_name, e.lot_no,
    e.meters_cm, e.l_short_cm, e.rejection_cm, e.net_meters_cm, e.rate_paisa, e.gst_applicable, e.gst_rate_bp,
    e.amount_ex_gst_paisa, e.gst_amount_paisa, e.amount_inc_gst_paisa
  FROM trade_entries e JOIN parties p ON p.id = e.party_id LEFT JOIN qualities q ON q.id = e.quality_id`

const mapEntry = (r: EntryRow): CheckEntry => ({
  id: r.id,
  kind: r.kind,
  date: r.date,
  partyId: r.party_id,
  partyName: r.party_name,
  qualityId: r.quality_id,
  quality: r.quality_name,
  lotNo: r.lot_no,
  metersCm: r.meters_cm,
  lShortCm: r.l_short_cm,
  rejectionCm: r.rejection_cm,
  netMetersCm: r.net_meters_cm,
  ratePaisa: r.rate_paisa,
  gstApplicable: r.gst_applicable === 1,
  gstRateBp: r.gst_rate_bp,
  amountExGstPaisa: r.amount_ex_gst_paisa ?? 0,
  gstAmountPaisa: r.gst_amount_paisa ?? 0,
  amountIncGstPaisa: r.amount_inc_gst_paisa ?? 0
})

const PAYMENT_SQL = `SELECT y.id, y.date, y.direction, y.account, y.party_id AS partyId, p.name AS partyName, y.amount_paisa AS amountPaisa
  FROM payments y JOIN parties p ON p.id = y.party_id`
const EXPENSE_SQL = `SELECT x.id, x.date, x.category_id AS categoryId, c.name AS category, x.amount_paisa AS amountPaisa
  FROM expenses x JOIN expense_categories c ON c.id = x.category_id`
const OTHER_SQL = `SELECT o.id, o.date, o.party_id AS partyId, p.name AS partyName, o.mode, o.side, o.kind, o.asset_entry_id AS assetEntryId,
    o.amount_paisa AS amountPaisa, o.description
  FROM other_entries o LEFT JOIN parties p ON p.id = o.party_id`

/** Saved records that look like a new one: Save shows them and asks before saving another. */
export function similar(db: Database.Database, input: SimilarQuery): SimilarRecord[] {
  const parsed = similarQuerySchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  const q = parsed.data
  if (q.kind === 'entry') {
    const rows = db
      .prepare(`${ENTRY_SQL} WHERE e.kind = ? AND e.party_id = ? AND e.quality_id = ? AND e.meters_cm = ? AND e.date = ? ORDER BY e.id`)
      .all(q.entryKind, q.partyId, q.qualityId, q.metersCm, q.date) as EntryRow[]
    return rows.map(mapEntry).map((e) => ({ id: e.id, date: e.date, text: entryText(e) }))
  }
  if (q.kind === 'payment') {
    const rows = db
      .prepare(`${PAYMENT_SQL} WHERE y.direction = ? AND y.account = ? AND y.party_id = ? AND y.amount_paisa = ? AND y.date = ? ORDER BY y.id`)
      .all(q.direction, q.account, q.partyId, q.amountPaisa, q.date) as CheckPayment[]
    return rows.map((p) => ({ id: p.id, date: p.date, text: paymentText(p) }))
  }
  if (q.kind === 'other') {
    const rows = db
      .prepare(`${OTHER_SQL} WHERE o.side = ? AND o.party_id IS ? AND o.amount_paisa = ? AND o.date = ? ORDER BY o.id`)
      .all(q.side, q.partyId, q.amountPaisa, q.date) as CheckOther[]
    return rows.map((o) => ({ id: o.id, date: o.date, text: otherText(o) }))
  }
  const rows = db
    .prepare(`${EXPENSE_SQL} WHERE x.category_id = ? AND x.amount_paisa = ? AND x.date = ? ORDER BY x.id`)
    .all(q.categoryId, q.amountPaisa, q.date) as CheckExpense[]
  return rows.map((x) => ({ id: x.id, date: x.date, text: expenseText(x) }))
}

export function checkBooks(db: Database.Database, asOf: string): BookCheckReport {
  if (!isIsoDate(asOf)) throw new AppError('Select a valid date.')
  return buildBookCheck({
    asOf,
    entries: (db.prepare(ENTRY_SQL).all() as EntryRow[]).map(mapEntry),
    payments: db.prepare(PAYMENT_SQL).all() as CheckPayment[],
    expenses: db.prepare(EXPENSE_SQL).all() as CheckExpense[],
    profits: db
      .prepare('SELECT id, date, investor_id AS investorId, amount_paisa AS amountPaisa FROM investor_profits')
      .all() as CheckProfit[],
    others: db.prepare(OTHER_SQL).all() as CheckOther[],
    parties: partyTotals(db, asOf).map(outstandingRow),
    trialBalance: trialBalance(db, asOf),
    balanceSheet: balanceSheet(db, asOf),
    profitLoss: profitLoss(db, undefined, asOf),
    stock: valueStock(stockMoves(db), asOf)
  })
}
