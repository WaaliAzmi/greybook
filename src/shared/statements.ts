/**
 * Financial statements, worked out the same way by the desktop app and GreyBook Cloud: each
 * backend fetches the totals below from its database and these functions build the statements.
 *
 * Amounts are without GST in the P&L; GST shows on the balance sheet as payable (output on sales
 * more than input on purchases) or recoverable. Stock is valued per lot: purchased net meters −
 * sold meters, at the lot's purchase rate without GST; purchases without a Lot No. count as used.
 */
import { ACCOUNT_TYPES, PARTY_TYPE_LABEL } from './types'
import type {
  BalanceSheetReport,
  DashboardParty,
  DashboardReport,
  QualityStock,
  CashBookKind,
  CashBookReport,
  CashBookRow,
  GstMonth,
  GstSummaryReport,
  OutstandingRow,
  ProfitLossReport,
  StockLine,
  TrialBalanceLine,
  TrialBalanceReport
} from './types'

/** One lot's purchases and sales up to a date. */
export interface LotStockInput {
  lotNo: number
  purchasedNetCm: number
  /** purchases of the lot without GST */
  purchasedExGstPaisa: number
  /** sold meters (gross), as on the Lot Report */
  soldCm: number
}

/** cost × remaining ÷ purchased, rounded to the paisa (BigInt: the product can pass 2^53). */
function valueOf(costPaisa: number, remainingCm: number, purchasedCm: number): number {
  if (remainingCm <= 0 || purchasedCm <= 0 || costPaisa <= 0) return 0
  const num = BigInt(costPaisa) * BigInt(remainingCm)
  const den = BigInt(purchasedCm)
  return Number((num * 2n + den) / (den * 2n))
}

export function stockOf(lots: LotStockInput[]): { lines: StockLine[]; valuePaisa: number } {
  const lines = lots
    .map((l): StockLine => {
      const remainingCm = Math.max(0, l.purchasedNetCm - l.soldCm)
      return {
        lotNo: l.lotNo,
        purchasedNetCm: l.purchasedNetCm,
        soldCm: l.soldCm,
        remainingCm,
        costPaisa: l.purchasedExGstPaisa,
        valuePaisa: valueOf(l.purchasedExGstPaisa, remainingCm, l.purchasedNetCm)
      }
    })
    .filter((l) => l.remainingCm > 0)
    .sort((a, b) => a.lotNo - b.lotNo)
  return { lines, valuePaisa: lines.reduce((n, l) => n + l.valuePaisa, 0) }
}

/** What happened in a period (or up to a date), without GST. */
export interface BookTotals {
  salesExGstPaisa: number
  outputGstPaisa: number
  purchasesExGstPaisa: number
  inputGstPaisa: number
  /** by category, any order */
  expenses: { name: string; amountPaisa: number }[]
  brokeragePaisa: number
  investorProfitPaisa: number
}

const byName = <T extends { name: string }>(list: T[]): T[] => [...list].sort((a, b) => a.name.localeCompare(b.name))
const total = (list: { amountPaisa: number }[]): number => list.reduce((n, x) => n + x.amountPaisa, 0)

export function buildProfitLoss(
  from: string | null,
  to: string | null,
  t: BookTotals,
  openingStockPaisa: number,
  closingStockPaisa: number,
  unratedCount = 0
): ProfitLossReport {
  const costOfSalesPaisa = openingStockPaisa + t.purchasesExGstPaisa - closingStockPaisa
  const grossProfitPaisa = t.salesExGstPaisa - costOfSalesPaisa
  const expenses = byName(t.expenses.filter((e) => e.amountPaisa !== 0))
  const expensesPaisa = total(expenses)
  return {
    from,
    to,
    salesPaisa: t.salesExGstPaisa,
    openingStockPaisa,
    purchasesPaisa: t.purchasesExGstPaisa,
    closingStockPaisa,
    costOfSalesPaisa,
    grossProfitPaisa,
    expenses,
    expensesPaisa,
    brokeragePaisa: t.brokeragePaisa,
    investorProfitPaisa: t.investorProfitPaisa,
    netProfitPaisa: grossProfitPaisa - expensesPaisa - t.brokeragePaisa - t.investorProfitPaisa,
    unratedCount
  }
}

const dr = (n: number): number => (n > 0 ? n : 0)
const cr = (n: number): number => (n < 0 ? -n : 0)
const sumOf = (rows: OutstandingRow[], f: (r: OutstandingRow) => number): number => rows.reduce((n, r) => n + f(r), 0)

/** `rows`: every party's account balances as of the date (Outstanding Summary). */
export function buildBalanceSheet(
  asOf: string,
  rows: OutstandingRow[],
  stock: { lines: StockLine[]; valuePaisa: number },
  gst: { outputGstPaisa: number; inputGstPaisa: number },
  unratedCount = 0
): BalanceSheetReport {
  const netGst = gst.outputGstPaisa - gst.inputGstPaisa
  const r = {
    receivableFromCustomersPaisa: sumOf(rows, (x) => dr(x.balances.customer)),
    advancesToSuppliersPaisa: sumOf(rows, (x) => dr(x.balances.supplier)),
    dueFromInvestorsPaisa: sumOf(rows, (x) => dr(x.balances.investor)),
    gstRecoverablePaisa: cr(netGst),
    payableToSuppliersPaisa: sumOf(rows, (x) => cr(x.balances.supplier)),
    advancesFromCustomersPaisa: sumOf(rows, (x) => cr(x.balances.customer)),
    investorFundsPaisa: sumOf(rows, (x) => cr(x.balances.investor)),
    gstPayablePaisa: dr(netGst)
  }
  const totalAssetsPaisa =
    stock.valuePaisa + r.receivableFromCustomersPaisa + r.advancesToSuppliersPaisa + r.dueFromInvestorsPaisa + r.gstRecoverablePaisa
  const totalLiabilitiesPaisa = r.payableToSuppliersPaisa + r.advancesFromCustomersPaisa + r.investorFundsPaisa + r.gstPayablePaisa
  return {
    asOf,
    stockPaisa: stock.valuePaisa,
    stock: stock.lines,
    ...r,
    totalAssetsPaisa,
    totalLiabilitiesPaisa,
    balancingPaisa: totalAssetsPaisa - totalLiabilitiesPaisa,
    unratedCount
  }
}

/**
 * Trial balance up to a date: every party account, sales, purchases, GST, expenses, cash and bank.
 * The party openings and the opening cash / bank are not matched by anything recorded, so their
 * total shows as "Opening balances (capital)" and the two columns agree.
 */
export function buildTrialBalance(
  asOf: string,
  rows: OutstandingRow[],
  t: BookTotals,
  cash: { openingCashPaisa: number; openingBankPaisa: number; cashPaisa: number; bankPaisa: number }
): TrialBalanceReport {
  const lines: TrialBalanceLine[] = []
  const add = (group: string, account: string, signed: number): void => {
    if (signed !== 0) lines.push({ group, account, debitPaisa: dr(signed), creditPaisa: cr(signed) })
  }
  for (const r of [...rows].sort((a, b) => a.name.localeCompare(b.name))) {
    for (const a of ACCOUNT_TYPES) add('Parties', `${r.name} (${PARTY_TYPE_LABEL[a]})`, r.balances[a])
  }
  add('Trading', 'Sales (without GST)', -t.salesExGstPaisa)
  add('Trading', 'Purchases (without GST)', t.purchasesExGstPaisa)
  add('GST', 'GST on sales (output)', -t.outputGstPaisa)
  add('GST', 'GST on purchases (input)', t.inputGstPaisa)
  for (const e of byName(t.expenses)) add('Expenses', e.name, e.amountPaisa)
  add('Expenses', 'Brokerage', t.brokeragePaisa)
  add('Expenses', "Investors' profit", t.investorProfitPaisa)
  add('Cash & bank', 'Cash in hand', cash.cashPaisa)
  add('Cash & bank', 'Bank', cash.bankPaisa)
  const openings = sumOf(rows, (r) => r.openingPaisa) + cash.openingCashPaisa + cash.openingBankPaisa
  add('Capital', 'Opening balances (capital)', -openings)
  return {
    asOf,
    lines,
    totalDebitPaisa: lines.reduce((n, l) => n + l.debitPaisa, 0),
    totalCreditPaisa: lines.reduce((n, l) => n + l.creditPaisa, 0)
  }
}

/** Is a payment / expense in this mode part of this book? Cash = cash; bank = bank, cheque, online. */
export const inBook = (book: CashBookKind, mode: string): boolean =>
  book === 'all' || (book === 'cash' ? mode === 'cash' : mode !== 'cash')

/** Rows in date order (payments before expenses on a day), with a running balance. */
export function buildCashBook(
  from: string | null,
  to: string | null,
  book: CashBookKind,
  openingPaisa: number,
  movements: Omit<CashBookRow, 'balancePaisa'>[]
): CashBookReport {
  const sorted = [...movements].sort(
    (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.source !== b.source ? (a.source === 'payment' ? -1 : 1) : a.id - b.id)
  )
  let balance = openingPaisa
  let totalInPaisa = 0
  let totalOutPaisa = 0
  const rows = sorted.map((m): CashBookRow => {
    balance += m.inPaisa - m.outPaisa
    totalInPaisa += m.inPaisa
    totalOutPaisa += m.outPaisa
    return { ...m, balancePaisa: balance }
  })
  return { from, to, book, openingPaisa, rows, totalInPaisa, totalOutPaisa, closingPaisa: balance }
}

export function buildGstSummary(
  from: string | null,
  to: string | null,
  months: Omit<GstMonth, 'netPaisa'>[]
): GstSummaryReport {
  const list = [...months]
    .sort((a, b) => (a.month < b.month ? -1 : 1))
    .map((m): GstMonth => ({ ...m, netPaisa: m.outputGstPaisa - m.inputGstPaisa }))
  const sum = (f: (m: GstMonth) => number): number => list.reduce((n, m) => n + f(m), 0)
  return {
    from,
    to,
    months: list,
    totals: {
      salesExGstPaisa: sum((m) => m.salesExGstPaisa),
      outputGstPaisa: sum((m) => m.outputGstPaisa),
      purchasesExGstPaisa: sum((m) => m.purchasesExGstPaisa),
      inputGstPaisa: sum((m) => m.inputGstPaisa),
      netPaisa: sum((m) => m.netPaisa)
    }
  }
}

/* ---------- Dashboard ---------- */

/** One lot's purchases and sales of one quality up to a date. */
export interface QualityLotInput extends LotStockInput {
  quality: string | null
}

const NO_QUALITY = 'No quality'

/** Share `total` out by `weights` in whole units, the rounding left on the largest share. */
function shareOut(total: number, weights: number[]): number[] {
  const sum = weights.reduce((n, w) => n + w, 0)
  if (sum <= 0) return weights.map(() => 0)
  const parts = weights.map((w) => Math.floor((total * w) / sum))
  const left = total - parts.reduce((n, p) => n + p, 0)
  const big = weights.indexOf(Math.max(...weights))
  parts[big]! += left
  return parts
}

/**
 * Stock by quality. Each lot is valued as on the Balance Sheet (stockOf); its unsold meters and value
 * are then shared among its qualities by what is left of each (purchased − sold), so the qualities
 * add up to the Balance Sheet's stock. (A lot with stock always has a quality with some left.)
 */
export function stockByQuality(rows: QualityLotInput[]): { remainingCm: number; valuePaisa: number; byQuality: QualityStock[] } {
  const lots = new Map<number, QualityLotInput[]>()
  for (const r of rows) lots.set(r.lotNo, [...(lots.get(r.lotNo) ?? []), r])
  const stock = stockOf(
    [...lots.entries()].map(([lotNo, rs]) => ({
      lotNo,
      purchasedNetCm: rs.reduce((n, r) => n + r.purchasedNetCm, 0),
      purchasedExGstPaisa: rs.reduce((n, r) => n + r.purchasedExGstPaisa, 0),
      soldCm: rs.reduce((n, r) => n + r.soldCm, 0)
    }))
  )
  const by = new Map<string, QualityStock>()
  for (const line of stock.lines) {
    const rs = lots.get(line.lotNo)!
    const weights = rs.map((r) => Math.max(0, r.purchasedNetCm - r.soldCm))
    const cm = shareOut(line.remainingCm, weights)
    const value = shareOut(line.valuePaisa, weights)
    rs.forEach((r, i) => {
      const name = r.quality ?? NO_QUALITY
      const q = by.get(name) ?? { quality: name, remainingCm: 0, valuePaisa: 0 }
      q.remainingCm += cm[i]!
      q.valuePaisa += value[i]!
      by.set(name, q)
    })
  }
  return {
    remainingCm: stock.lines.reduce((n, l) => n + l.remainingCm, 0),
    valuePaisa: stock.valuePaisa,
    byQuality: [...by.values()]
      .filter((q) => q.remainingCm > 0 || q.valuePaisa > 0)
      .sort((a, b) => b.valuePaisa - a.valuePaisa || a.quality.localeCompare(b.quality))
  }
}

const top = (rows: OutstandingRow[], amount: (r: OutstandingRow) => number): DashboardParty[] =>
  rows
    .map((r) => ({ partyId: r.partyId, name: r.name, amountPaisa: amount(r) }))
    .filter((p) => p.amountPaisa > 0)
    .sort((a, b) => b.amountPaisa - a.amountPaisa || a.name.localeCompare(b.name))
    .slice(0, 5)

/** `rows`: every party's balances as of the date; `bs`: the Balance Sheet as of the date. */
export function buildDashboard(
  asOf: string,
  month: ProfitLossReport,
  year: ProfitLossReport,
  bs: BalanceSheetReport,
  rows: OutstandingRow[],
  cash: { cashPaisa: number; bankPaisa: number },
  stock: { remainingCm: number; valuePaisa: number; byQuality: QualityStock[] },
  pending: { unratedCount: number; awaiting: DashboardReport['awaiting'] } = {
    unratedCount: 0,
    awaiting: { purchases: 0, sales: 0, oldestTempSlipDate: null }
  }
): DashboardReport {
  return {
    asOf,
    month,
    year,
    receivablePaisa: bs.receivableFromCustomersPaisa,
    payablePaisa: bs.payableToSuppliersPaisa,
    investorsPaisa: bs.investorFundsPaisa,
    topReceivable: top(rows, (r) => dr(r.balances.customer)),
    topPayable: top(rows, (r) => cr(r.balances.supplier)),
    topInvestors: top(rows, (r) => cr(r.balances.investor)),
    cashPaisa: cash.cashPaisa,
    bankPaisa: cash.bankPaisa,
    gstNetPaisa: bs.gstPayablePaisa - bs.gstRecoverablePaisa,
    stockCm: stock.remainingCm,
    stockPaisa: stock.valuePaisa,
    stockByQuality: stock.byQuality,
    unratedCount: pending.unratedCount,
    awaiting: pending.awaiting
  }
}

/** Average days from temporary to original slip, to one decimal; null when there is nothing to average. */
export const averageDays = (totalDays: number, count: number): number | null =>
  count > 0 ? Math.round((totalDays * 10) / count) / 10 : null
