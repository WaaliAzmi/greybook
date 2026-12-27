/**
 * Financial statements for the desktop app: the totals come from SQLite, the statements are built
 * by @shared/statements (the same code GreyBook Cloud uses).
 */
import type Database from 'better-sqlite3'
import { dayBefore, financialYearStart, monthStart } from '@shared/dates'
import { outstandingRow } from '@shared/ledger'
import {
  buildBalanceSheet,
  buildCashBook,
  buildDashboard,
  buildGstSummary,
  buildProfitLoss,
  buildTrialBalance,
  inBook,
  otherBook,
  valueStock,
  type BookTotals,
  type StockMove
} from '@shared/statements'
import { PAYMENT_ACCOUNT_LABEL, type PaymentAccount } from '@shared/types'
import type {
  BalanceSheetReport,
  CashBookKind,
  CashBookReport,
  CashBookRow,
  DashboardReport,
  ExpenseReport,
  GstSummaryReport,
  PaymentMode,
  ProfitLossReport,
  TrialBalanceReport
} from '@shared/types'
import { isIsoDate } from '@shared/validation'
import { AppError } from '../errors'
import { getSettings } from '../db/repos/settings'
import { getCategory, listExpenses } from '../db/repos/expenses'
import { listOthers, otherMoves } from '../db/repos/others'
import { checkDates, otherInfo, partyTotals } from './reports'

const BEGINNING = '0000-01-01'
const END = '9999-12-31'

function checkAsOf(asOf: string): void {
  if (!isIsoDate(asOf)) throw new AppError('Select a valid date.')
}

/** Every purchase and sale, for valueStock (which needs them all for the "Stock from" holds). */
export function stockMoves(db: Database.Database): StockMove[] {
  return (
    db
      .prepare(
        `SELECT e.id, e.kind, e.date, e.lot_no, e.quality_id, q.name AS quality, p.name AS party,
           CASE WHEN e.kind='purchase' THEN e.net_meters_cm ELSE e.meters_cm END AS cm,
           CASE WHEN e.kind='purchase' THEN COALESCE(e.amount_ex_gst_paisa, 0) ELSE 0 END AS cost,
           e.remarks, CASE WHEN e.kind='sale' THEN e.stock_from_entry_id END AS stock_from
         FROM trade_entries e JOIN parties p ON p.id = e.party_id LEFT JOIN qualities q ON q.id = e.quality_id
`
      )
      .all() as {
      id: number
      kind: 'purchase' | 'sale'
      date: string
      lot_no: number | null
      quality_id: number | null
      quality: string | null
      party: string
      cm: number
      cost: number
      remarks: string | null
      stock_from: number | null
    }[]
  ).map((r) => ({
    id: r.id,
    kind: r.kind,
    date: r.date,
    lotNo: r.lot_no,
    qualityId: r.quality_id,
    quality: r.quality,
    partyName: r.party,
    metersCm: r.cm,
    costPaisa: r.cost,
    remarks: r.remarks,
    stockFromId: r.stock_from
  }))
}

/** Sales, purchases, GST, expenses, brokerage, investors' profit and Other entries between two dates. */
export function bookTotals(db: Database.Database, from: string, to: string): BookTotals {
  const t = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN kind='sale' THEN amount_ex_gst_paisa ELSE 0 END), 0) AS s_ex,
         COALESCE(SUM(CASE WHEN kind='sale' THEN gst_amount_paisa ELSE 0 END), 0) AS s_gst,
         COALESCE(SUM(CASE WHEN kind='purchase' THEN amount_ex_gst_paisa ELSE 0 END), 0) AS p_ex,
         COALESCE(SUM(CASE WHEN kind='purchase' THEN gst_amount_paisa ELSE 0 END), 0) AS p_gst
       FROM trade_entries WHERE date BETWEEN @from AND @to`
    )
    .get({ from, to }) as { s_ex: number; s_gst: number; p_ex: number; p_gst: number }
  const expenses = db
    .prepare(
      `SELECT c.name, SUM(e.amount_paisa) AS amount FROM expenses e JOIN expense_categories c ON c.id = e.category_id
       WHERE e.date BETWEEN @from AND @to GROUP BY c.id`
    )
    .all({ from, to }) as { name: string; amount: number }[]
  const other = db
    .prepare(
      `SELECT
         COALESCE((SELECT SUM(amount_paisa) FROM payments WHERE account='broker' AND date BETWEEN @from AND @to), 0) AS brokerage,
         COALESCE((SELECT SUM(amount_paisa) FROM investor_profits WHERE date BETWEEN @from AND @to), 0) AS profit`
    )
    .get({ from, to }) as { brokerage: number; profit: number }
  return {
    salesExGstPaisa: t.s_ex,
    outputGstPaisa: t.s_gst,
    purchasesExGstPaisa: t.p_ex,
    inputGstPaisa: t.p_gst,
    expenses: expenses.map((e) => ({ name: e.name, amountPaisa: e.amount })),
    brokeragePaisa: other.brokerage,
    investorProfitPaisa: other.profit,
    ...otherBook(otherMoves(db), from, to)
  }
}

/** Purchases and sales between two dates with no rate yet (their meters count, their value is 0). */
export function unratedCount(db: Database.Database, from: string, to: string): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS n FROM trade_entries WHERE rate_paisa IS NULL AND date BETWEEN @from AND @to')
      .get({ from, to }) as { n: number }
  ).n
}

/** Waves still waiting for their original slip on a date. */
export function awaitingSlips(db: Database.Database, asOf: string): DashboardReport['awaiting'] {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN kind='purchase' THEN 1 ELSE 0 END), 0) AS p,
         COALESCE(SUM(CASE WHEN kind='sale' THEN 1 ELSE 0 END), 0) AS s, MIN(temp_slip_date) AS oldest
       FROM trade_entries WHERE original_slip_date IS NULL AND temp_slip_date <= @asOf`
    )
    .get({ asOf }) as { p: number; s: number; oldest: string | null }
  return { purchases: r.p, sales: r.s, oldestTempSlipDate: r.oldest }
}

export function profitLoss(db: Database.Database, from: string | undefined, to: string | undefined): ProfitLossReport {
  checkDates(from, to)
  const moves = stockMoves(db)
  const opening = from ? valueStock(moves, dayBefore(from)).valuePaisa : 0
  const closing = valueStock(moves, to ?? END)
  return buildProfitLoss(
    from ?? null,
    to ?? null,
    bookTotals(db, from ?? BEGINNING, to ?? END),
    opening,
    closing.valuePaisa,
    unratedCount(db, from ?? BEGINNING, to ?? END),
    closing.beyond.filter((b) => !from || b.date >= from),
    closing.matches.filter((x) => !from || x.date >= from)
  )
}

export function balanceSheet(db: Database.Database, asOf: string): BalanceSheetReport {
  checkAsOf(asOf)
  const t = bookTotals(db, BEGINNING, asOf)
  return buildBalanceSheet(
    asOf,
    partyTotals(db, asOf).map(outstandingRow),
    valueStock(stockMoves(db), asOf),
    t,
    unratedCount(db, BEGINNING, asOf)
  )
}

/** Every payment (any account), expense and Other entry paid at once (no party) between two dates, as money in / out. */
export function cashMovements(db: Database.Database, from: string, to: string): Omit<CashBookRow, 'balancePaisa'>[] {
  const pays = db
    .prepare(
      `SELECT y.id, y.date, y.direction, y.account, y.amount_paisa, y.mode, y.reference, p.name AS party_name
       FROM payments y JOIN parties p ON p.id = y.party_id WHERE y.date BETWEEN @from AND @to`
    )
    .all({ from, to }) as {
    id: number
    date: string
    direction: 'received' | 'paid'
    account: PaymentAccount
    amount_paisa: number
    mode: PaymentMode
    reference: string | null
    party_name: string
  }[]
  const exps = db
    .prepare(
      `SELECT e.id, e.date, e.amount_paisa, e.mode, e.reference, e.remarks, c.name AS category
       FROM expenses e JOIN expense_categories c ON c.id = e.category_id WHERE e.date BETWEEN @from AND @to`
    )
    .all({ from, to }) as { id: number; date: string; amount_paisa: number; mode: PaymentMode; reference: string | null; remarks: string | null; category: string }[]
  const oths = listOthers(db, { from, to }).filter((o) => o.partyId === null && o.mode !== null)
  return [
    ...pays.map((y) => ({
      date: y.date,
      source: 'payment' as const,
      id: y.id,
      description: `${y.direction === 'received' ? 'Received from' : 'Paid to'} ${y.party_name}${
        y.account === 'trade' ? '' : ` (${PAYMENT_ACCOUNT_LABEL[y.account].toLowerCase()})`
      }`,
      mode: y.mode,
      reference: y.reference,
      inPaisa: y.direction === 'received' ? y.amount_paisa : 0,
      outPaisa: y.direction === 'paid' ? y.amount_paisa : 0
    })),
    ...exps.map((e) => ({
      date: e.date,
      source: 'expense' as const,
      id: e.id,
      description: `Expense: ${e.category}${e.remarks ? ` · ${e.remarks}` : ''}`,
      mode: e.mode,
      reference: e.reference,
      inPaisa: 0,
      outPaisa: e.amount_paisa
    })),
    ...oths.map((o) => ({
      date: o.date,
      source: 'other' as const,
      id: o.id,
      description: otherInfo(o),
      mode: o.mode!,
      reference: null,
      inPaisa: o.side === 'Dr' ? o.amountPaisa : 0,
      outPaisa: o.side === 'Cr' ? o.amountPaisa : 0
    }))
  ]
}

const net = (rows: { inPaisa: number; outPaisa: number }[]): number => rows.reduce((n, r) => n + r.inPaisa - r.outPaisa, 0)

/** Cash in hand and bank up to a date, from the opening in Settings. */
function cashAndBank(
  db: Database.Database,
  asOf: string
): { openingCashPaisa: number; openingBankPaisa: number; cashPaisa: number; bankPaisa: number } {
  const s = getSettings(db)
  const moves = cashMovements(db, BEGINNING, asOf)
  return {
    openingCashPaisa: s.openingCashPaisa,
    openingBankPaisa: s.openingBankPaisa,
    cashPaisa: s.openingCashPaisa + net(moves.filter((m) => inBook('cash', m.mode))),
    bankPaisa: s.openingBankPaisa + net(moves.filter((m) => inBook('bank', m.mode)))
  }
}

export function trialBalance(db: Database.Database, asOf: string): TrialBalanceReport {
  checkAsOf(asOf)
  return buildTrialBalance(asOf, partyTotals(db, asOf).map(outstandingRow), bookTotals(db, BEGINNING, asOf), cashAndBank(db, asOf))
}

/** The home page: this month's and this financial year's profit, balances and stock, as of a date. */
export function dashboard(db: Database.Database, asOf: string): DashboardReport {
  checkAsOf(asOf)
  const rows = partyTotals(db, asOf).map(outstandingRow)
  const t = bookTotals(db, BEGINNING, asOf)
  const stock = valueStock(stockMoves(db), asOf)
  const bs = buildBalanceSheet(asOf, rows, stock, t)
  return buildDashboard(
    asOf,
    profitLoss(db, monthStart(asOf), asOf),
    profitLoss(db, financialYearStart(asOf), asOf),
    bs,
    rows,
    cashAndBank(db, asOf),
    stock,
    { unratedCount: unratedCount(db, BEGINNING, asOf), awaiting: awaitingSlips(db, asOf) }
  )
}

/** Cash in hand (mode Cash), bank (Bank, Cheque, Online) or both, with the opening from Settings. */
export function cashBook(db: Database.Database, from: string | undefined, to: string | undefined, book: CashBookKind): CashBookReport {
  checkDates(from, to)
  if (book !== 'all' && book !== 'cash' && book !== 'bank') throw new AppError('Select Cash, Bank or both.')
  const s = getSettings(db)
  const start = book === 'cash' ? s.openingCashPaisa : book === 'bank' ? s.openingBankPaisa : s.openingCashPaisa + s.openingBankPaisa
  const before = from ? cashMovements(db, BEGINNING, dayBefore(from)).filter((m) => inBook(book, m.mode)) : []
  const rows = cashMovements(db, from ?? BEGINNING, to ?? END).filter((m) => inBook(book, m.mode))
  return buildCashBook(from ?? null, to ?? null, book, start + net(before), rows)
}

export function gstSummary(db: Database.Database, from: string | undefined, to: string | undefined): GstSummaryReport {
  checkDates(from, to)
  const months = db
    .prepare(
      `SELECT substr(date, 1, 7) AS month,
         SUM(CASE WHEN kind='sale' THEN amount_ex_gst_paisa ELSE 0 END) AS s_ex,
         SUM(CASE WHEN kind='sale' THEN gst_amount_paisa ELSE 0 END) AS s_gst,
         SUM(CASE WHEN kind='purchase' THEN amount_ex_gst_paisa ELSE 0 END) AS p_ex,
         SUM(CASE WHEN kind='purchase' THEN gst_amount_paisa ELSE 0 END) AS p_gst
       FROM trade_entries WHERE date BETWEEN @from AND @to GROUP BY substr(date, 1, 7)`
    )
    .all({ from: from ?? BEGINNING, to: to ?? END }) as { month: string; s_ex: number; s_gst: number; p_ex: number; p_gst: number }[]
  return buildGstSummary(
    from ?? null,
    to ?? null,
    months.map((m) => ({
      month: m.month,
      salesExGstPaisa: m.s_ex,
      outputGstPaisa: m.s_gst,
      purchasesExGstPaisa: m.p_ex,
      inputGstPaisa: m.p_gst
    }))
  )
}

export function expenseReport(
  db: Database.Database,
  from: string | undefined,
  to: string | undefined,
  categoryId: number | undefined
): ExpenseReport {
  checkDates(from, to)
  let categoryName: string | null = null
  if (categoryId) {
    const c = getCategory(db, categoryId)
    if (!c) throw new AppError('Category not found.')
    categoryName = c.name
  }
  const expenses = listExpenses(db, { from, to, categoryId })
  const by = new Map<string, { name: string; count: number; amountPaisa: number }>()
  for (const e of expenses) {
    const x = by.get(e.categoryName) ?? { name: e.categoryName, count: 0, amountPaisa: 0 }
    x.count += 1
    x.amountPaisa += e.amountPaisa
    by.set(e.categoryName, x)
  }
  return {
    from: from ?? null,
    to: to ?? null,
    categoryName,
    byCategory: [...by.values()].sort((a, b) => a.name.localeCompare(b.name)),
    expenses,
    totalPaisa: expenses.reduce((n, e) => n + e.amountPaisa, 0)
  }
}
