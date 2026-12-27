/**
 * Check books: possible double entries, and the books' figures worked out again from the saved
 * records and compared with what the reports show. Both apps fetch the records and reports, and
 * this code (the same in both) does the checking.
 */
import { calculateTrade } from './calc'
import { formatDate } from './dates'
import { accountsOf, buildLedger, otherDebitCredit, paymentAccountOf, paymentDebitCredit, tradeDebitCredit, type LedgerTxn } from './ledger'
import { formatMeters, formatRs } from './money'
import type { StockValuation } from './statements'
import {
  BALANCE_ACCOUNT_LABEL,
  PAYMENT_MODE_LABEL,
  type BalanceAccount,
  type BalanceSheetReport,
  type BookCheck,
  type BookCheckItem,
  type BookCheckReport,
  type OtherKind,
  type OutstandingRow,
  type PaymentAccount,
  type PaymentMode,
  type Side,
  type PaymentDirection,
  type ProfitLossReport,
  type TradeKind,
  type TrialBalanceReport
} from './types'

export interface CheckEntry {
  id: number
  kind: TradeKind
  date: string
  partyId: number
  partyName: string
  qualityId: number | null
  quality: string | null
  lotNo: number | null
  metersCm: number
  lShortCm: number
  rejectionCm: number
  netMetersCm: number
  ratePaisa: number | null
  gstApplicable: boolean
  gstRateBp: number
  amountExGstPaisa: number
  gstAmountPaisa: number
  amountIncGstPaisa: number
}

export interface CheckPayment {
  id: number
  date: string
  direction: PaymentDirection
  account: PaymentAccount
  partyId: number
  partyName: string
  amountPaisa: number
}

export interface CheckExpense {
  id: number
  date: string
  categoryId: number
  category: string
  amountPaisa: number
}

/** An Other entry (an amount that is not for cloth); no party = paid or received at once. */
export interface CheckOther {
  id: number
  date: string
  partyId: number | null
  partyName: string | null
  mode: PaymentMode | null
  side: Side
  kind: OtherKind
  assetEntryId: number | null
  amountPaisa: number
  description: string
}

/** Profit owed to an investor. */
export interface CheckProfit {
  id: number
  date: string
  investorId: number
  amountPaisa: number
}

export interface BookCheckInput {
  asOf: string
  /** every record (any date: those after asOf are left out here) */
  entries: CheckEntry[]
  payments: CheckPayment[]
  expenses: CheckExpense[]
  profits: CheckProfit[]
  others: CheckOther[]
  /** every party's balances as of asOf, as the Outstanding Summary and the statements total them */
  parties: OutstandingRow[]
  trialBalance: TrialBalanceReport
  balanceSheet: BalanceSheetReport
  /** from the beginning to asOf */
  profitLoss: ProfitLossReport
  stock: StockValuation
}

const KIND_LABEL: Record<TradeKind, string> = { purchase: 'Purchase', sale: 'Sale' }

/** "Purchase · 12 Dec 2026 · Demo Traders · 60x60 · Lot 12 · 5,000.00 m · Rs 1,000,000.00" */
export function entryText(e: Pick<CheckEntry, 'kind' | 'date' | 'partyName' | 'quality' | 'lotNo' | 'metersCm' | 'amountIncGstPaisa'>): string {
  return [
    KIND_LABEL[e.kind],
    formatDate(e.date),
    e.partyName,
    e.quality ?? 'no quality',
    e.lotNo !== null ? `Lot ${e.lotNo}` : 'no Lot No.',
    `${formatMeters(e.metersCm)} m`,
    formatRs(e.amountIncGstPaisa)
  ].join(' · ')
}

export function paymentText(p: Pick<CheckPayment, 'direction' | 'account' | 'date' | 'partyName' | 'amountPaisa'>): string {
  const what = p.direction === 'received' ? 'Received from' : 'Paid to'
  const account = p.account === 'trade' ? '' : ` (${p.account})`
  return `Payment · ${formatDate(p.date)} · ${what} ${p.partyName}${account} · ${formatRs(p.amountPaisa)}`
}

export function expenseText(x: Pick<CheckExpense, 'date' | 'category' | 'amountPaisa'>): string {
  return `Expense · ${formatDate(x.date)} · ${x.category} · ${formatRs(x.amountPaisa)}`
}

/** "Other entry · 19 Nov 2026 · We owe Demo Traders · Tucson car · Rs 6,200,000.00" ("Paid (cash)" with no party) */
export function otherText(o: Pick<CheckOther, 'date' | 'side' | 'partyName' | 'mode' | 'description' | 'amountPaisa'>): string {
  const how = o.mode ? ` (${PAYMENT_MODE_LABEL[o.mode].toLowerCase()})` : ''
  const who =
    o.partyName === null ? `${o.side === 'Dr' ? 'Received' : 'Paid'}${how}` : o.side === 'Dr' ? `${o.partyName} owes us` : `We owe ${o.partyName}`
  return `Other entry · ${formatDate(o.date)} · ${who} · ${o.description} · ${formatRs(o.amountPaisa)}`
}

/** Records with the same key, in groups of two or more (oldest first). */
function groupsOf<T extends { id: number }>(rows: T[], key: (r: T) => string): T[][] {
  const by = new Map<string, T[]>()
  for (const r of rows) {
    const k = key(r)
    by.set(k, [...(by.get(k) ?? []), r])
  }
  return [...by.values()].filter((g) => g.length > 1).map((g) => [...g].sort((a, b) => a.id - b.id))
}

/** Same kind, party, quality, meters and date; payments: same direction, account, party, amount and date. */
export const entryKey = (e: Pick<CheckEntry, 'kind' | 'partyId' | 'qualityId' | 'metersCm' | 'date'>): string =>
  `${e.kind}|${e.partyId}|${e.qualityId ?? '-'}|${e.metersCm}|${e.date}`
export const paymentKey = (p: Pick<CheckPayment, 'direction' | 'account' | 'partyId' | 'amountPaisa' | 'date'>): string =>
  `${p.direction}|${p.account}|${p.partyId}|${p.amountPaisa}|${p.date}`
export const expenseKey = (x: Pick<CheckExpense, 'categoryId' | 'amountPaisa' | 'date'>): string =>
  `${x.categoryId}|${x.amountPaisa}|${x.date}`
/** Other entries: same side, party (or none), amount and date. */
export const otherKey = (o: Pick<CheckOther, 'side' | 'partyId' | 'amountPaisa' | 'date'>): string =>
  `${o.side}|${o.partyId ?? '-'}|${o.amountPaisa}|${o.date}`

function doublesCheck(i: BookCheckInput): BookCheck {
  const items: BookCheckItem[] = []
  let group = 0
  const add = <T extends { id: number }>(groups: T[][], text: (r: T) => string, kind: 'entry' | 'payment' | 'expense' | 'other'): void => {
    for (const g of groups) {
      group++
      for (const r of g) items.push({ group, text: text(r), ref: { kind, id: r.id } })
    }
  }
  add(groupsOf(i.entries, entryKey), entryText, 'entry')
  add(groupsOf(i.payments, paymentKey), paymentText, 'payment')
  add(groupsOf(i.expenses, expenseKey), expenseText, 'expense')
  add(groupsOf(i.others, otherKey), otherText, 'other')
  return {
    key: 'doubles',
    title: 'Possible double entries',
    ok: group === 0,
    summary:
      group === 0
        ? `No two records look the same (${i.entries.length} purchases and sales, ${i.payments.length} payments, ${i.expenses.length} expenses, ${i.others.length} Other entries).`
        : `${group} ${group === 1 ? 'set' : 'sets'} of records look the same. Open each one (double-click) and delete the extra copy, or leave both if they are real.`,
    items,
    notes: []
  }
}

function amountsCheck(i: BookCheckInput): BookCheck {
  const items: BookCheckItem[] = []
  for (const e of i.entries) {
    const c = calculateTrade(e)
    const wrong: string[] = []
    if (c.netMetersCm !== e.netMetersCm) wrong.push(`net meters ${formatMeters(e.netMetersCm)}, should be ${formatMeters(c.netMetersCm)}`)
    if (c.amountExGstPaisa !== e.amountExGstPaisa) wrong.push(`amount ${formatRs(e.amountExGstPaisa)}, should be ${formatRs(c.amountExGstPaisa)}`)
    if (c.gstAmountPaisa !== e.gstAmountPaisa) wrong.push(`GST ${formatRs(e.gstAmountPaisa)}, should be ${formatRs(c.gstAmountPaisa)}`)
    if (c.amountIncGstPaisa !== e.amountIncGstPaisa) {
      wrong.push(`total ${formatRs(e.amountIncGstPaisa)}, should be ${formatRs(c.amountIncGstPaisa)}`)
    }
    if (wrong.length) items.push({ text: `${entryText(e)}: ${wrong.join('; ')}`, ref: { kind: 'entry', id: e.id } })
  }
  return {
    key: 'amounts',
    title: 'Entry amounts',
    ok: items.length === 0,
    summary: items.length
      ? `${items.length} of ${i.entries.length} purchases and sales have figures that differ from net meters × rate + GST. Open and save each to correct it.`
      : `All ${i.entries.length} purchases and sales: net meters, amount, GST and total agree with meters, L-short, rejection, rate and GST %.`,
    items,
    notes: []
  }
}

type Account = BalanceAccount

/** One party account's balance as the Outstanding Summary has it, and as its ledger closes. */
interface CheckBalance {
  partyName: string
  /** an Other account (not a trading party): on its own lines on the Balance Sheet */
  isAccount: boolean
  account: Account
  summaryPaisa: number
  ledgerPaisa: number
}

const blankTxn: Omit<LedgerTxn, 'source' | 'id' | 'date' | 'type' | 'debitPaisa' | 'creditPaisa'> = {
  reference: null,
  lotNo: null,
  lotPaid: false,
  po: null,
  quality: null,
  metersCm: null,
  lShortCm: null,
  rejectionCm: null,
  netMetersCm: null,
  ratePaisa: null,
  amountExGstPaisa: null,
  gstAmountPaisa: null,
  amountIncGstPaisa: null,
  paymentInfo: null
}

/**
 * Each account's ledger built line by line from the records (as the Party Ledger builds it: the
 * opening, then purchases or sales, payments and profit owed, each Dr or Cr), next to the balance
 * the Outstanding Summary and the statements total in one sum.
 */
function ledgerBalances(i: BookCheckInput): CheckBalance[] {
  const upTo = <T extends { date: string }>(rows: T[]): T[] => rows.filter((r) => r.date <= i.asOf)
  const entries = upTo(i.entries)
  const payments = upTo(i.payments)
  const profits = upTo(i.profits)
  const others = upTo(i.others)
  const out: CheckBalance[] = []
  for (const row of i.parties) {
    const shown = accountsOf(row)
    for (const account of ['supplier', 'customer', 'investor', 'other'] as const) {
      // an account the party shows, or one with a balance left from before (it counts on the Balance Sheet)
      if (!shown.includes(account) && row.balances[account] === 0) continue
      const kind: TradeKind | null = account === 'supplier' ? 'purchase' : account === 'customer' ? 'sale' : null
      const txns: LedgerTxn[] = [
        ...entries
          .filter((e) => e.partyId === row.partyId && e.kind === kind)
          .map((e): LedgerTxn => ({ ...blankTxn, source: 'trade', id: e.id, date: e.date, type: e.kind === 'sale' ? 'Sale' : 'Purchase', ...tradeDebitCredit(e.kind, e.amountIncGstPaisa) })),
        ...payments
          .filter((p) => p.partyId === row.partyId && paymentAccountOf(p) === account)
          .map((p): LedgerTxn => ({ ...blankTxn, source: 'payment', id: p.id, date: p.date, type: 'Payment', ...paymentDebitCredit(p.direction, p.amountPaisa) })),
        ...(account === 'investor' ? profits.filter((x) => x.investorId === row.partyId) : []).map(
          (x): LedgerTxn => ({ ...blankTxn, source: 'profit', id: x.id, date: x.date, type: 'Profit owed', debitPaisa: 0, creditPaisa: x.amountPaisa })
        ),
        ...(account === 'other' ? others.filter((o) => o.partyId === row.partyId) : []).map(
          (o): LedgerTxn => ({ ...blankTxn, source: 'other', id: o.id, date: o.date, type: 'Other entry', ...otherDebitCredit(o.side, o.amountPaisa) })
        )
      ]
      out.push({
        partyName: row.name,
        isAccount: row.types.includes('account'),
        account,
        summaryPaisa: row.balances[account],
        ledgerPaisa: buildLedger(row.openings[account], txns).closingPaisa
      })
    }
  }
  return out
}

function balancesCheck(i: BookCheckInput, balances: CheckBalance[]): BookCheck {
  const items = balances
    .filter((b) => b.summaryPaisa !== b.ledgerPaisa)
    .map((b) => ({
      text: `${b.partyName} (${BALANCE_ACCOUNT_LABEL[b.account]}): Outstanding Summary ${formatRs(b.summaryPaisa)}, ledger ${formatRs(b.ledgerPaisa)}`
    }))
  return {
    key: 'balances',
    title: 'Party balances',
    ok: items.length === 0,
    summary: items.length
      ? `${items.length} of ${balances.length} party accounts: the ledger added up line by line closes on a different balance from the Outstanding Summary.`
      : `All ${balances.length} party accounts: each ledger, added up line by line, closes on the balance the Outstanding Summary and the statements show (as of ${formatDate(i.asOf)}).`,
    items,
    notes: []
  }
}

const sum = <T>(rows: T[], f: (r: T) => number): number => rows.reduce((n, r) => n + f(r), 0)
const dr = (n: number): number => (n > 0 ? n : 0)
const cr = (n: number): number => (n < 0 ? -n : 0)

function statementsCheck(i: BookCheckInput, balances: CheckBalance[]): BookCheck {
  const items: BookCheckItem[] = []
  let compared = 0
  const same = (what: string, shown: number, worked: number): void => {
    compared++
    if (shown !== worked) items.push({ text: `${what}: shown ${formatRs(shown)}, worked out ${formatRs(worked)}` })
  }
  const upTo = <T extends { date: string }>(rows: T[]): T[] => rows.filter((r) => r.date <= i.asOf)
  const entries = upTo(i.entries)
  const sales = entries.filter((e) => e.kind === 'sale')
  const purchases = entries.filter((e) => e.kind === 'purchase')
  const pl = i.profitLoss
  const bs = i.balanceSheet
  const tb = i.trialBalance

  same('Trial Balance: debits and credits', tb.totalDebitPaisa, tb.totalCreditPaisa)

  same('Profit & Loss: sales (without GST)', pl.salesPaisa, sum(sales, (e) => e.amountExGstPaisa))
  same('Profit & Loss: purchases (without GST)', pl.purchasesPaisa, sum(purchases, (e) => e.amountExGstPaisa))
  same('Profit & Loss: expenses', pl.expensesPaisa, sum(upTo(i.expenses), (x) => x.amountPaisa))
  same(
    'Profit & Loss: brokerage',
    pl.brokeragePaisa,
    sum(upTo(i.payments).filter((p) => p.account === 'broker'), (p) => p.amountPaisa)
  )
  same(
    'Profit & Loss: cost of goods sold',
    pl.costOfSalesPaisa,
    pl.openingStockPaisa + pl.purchasesPaisa - pl.closingStockPaisa + pl.beyondStockPaisa
  )
  same('Profit & Loss: gross profit', pl.grossProfitPaisa, pl.salesPaisa - pl.costOfSalesPaisa)
  // Other entries: other income / expenses, fixed assets sold (price − cost) and held (at cost)
  const others = upTo(i.others)
  const byId = new Map(i.others.map((o) => [o.id, o]))
  const sales_ = others.filter((o) => o.kind === 'asset' && o.side === 'Dr')
  same('Profit & Loss: other income', pl.otherIncomePaisa, sum(others.filter((o) => o.kind === 'other' && o.side === 'Dr'), (o) => o.amountPaisa))
  same('Profit & Loss: other expenses', pl.otherExpensesPaisa, sum(others.filter((o) => o.kind === 'other' && o.side === 'Cr'), (o) => o.amountPaisa))
  same(
    'Profit & Loss: gain (loss) on assets sold',
    pl.assetGainPaisa,
    sum(sales_, (o) => o.amountPaisa - (o.assetEntryId ? (byId.get(o.assetEntryId)?.amountPaisa ?? 0) : 0))
  )
  same(
    'Profit & Loss: net profit',
    pl.netProfitPaisa,
    pl.grossProfitPaisa - pl.expensesPaisa - pl.brokeragePaisa - pl.investorProfitPaisa + pl.otherIncomePaisa - pl.otherExpensesPaisa + pl.assetGainPaisa
  )
  same('Balance Sheet stock and Profit & Loss closing stock', bs.stockPaisa, pl.closingStockPaisa)
  const soldIds = new Set(sales_.map((o) => o.assetEntryId))
  same(
    'Balance Sheet: fixed assets (at cost)',
    bs.fixedAssetsPaisa,
    sum(others.filter((o) => o.kind === 'asset' && o.side === 'Cr' && !soldIds.has(o.id)), (o) => o.amountPaisa)
  )

  // the Balance Sheet's party figures, from each party's own ledgers netted into one balance
  const netOf = (accounts: boolean): number[] => {
    const net = new Map<string, number>()
    for (const b of balances.filter((x) => x.isAccount === accounts)) net.set(b.partyName, (net.get(b.partyName) ?? 0) + b.ledgerPaisa)
    return [...net.values()]
  }
  same('Balance Sheet: receivable from parties', bs.receivablePaisa, sum(netOf(false), dr))
  same('Balance Sheet: payable to parties', bs.payablePaisa, sum(netOf(false), cr))
  same('Balance Sheet: receivable from Other accounts', bs.accountsReceivablePaisa, sum(netOf(true), dr))
  same('Balance Sheet: payable to Other accounts', bs.accountsPayablePaisa, sum(netOf(true), cr))
  const netGst = sum(sales, (e) => e.gstAmountPaisa) - sum(purchases, (e) => e.gstAmountPaisa)
  same('Balance Sheet: GST payable less recoverable', bs.gstPayablePaisa - bs.gstRecoverablePaisa, netGst)
  same(
    'Balance Sheet: total assets',
    bs.totalAssetsPaisa,
    bs.stockPaisa + bs.fixedAssetsPaisa + bs.receivablePaisa + bs.accountsReceivablePaisa + bs.gstRecoverablePaisa
  )
  same('Balance Sheet: total liabilities', bs.totalLiabilitiesPaisa, bs.payablePaisa + bs.accountsPayablePaisa + bs.gstPayablePaisa)
  return {
    key: 'statements',
    title: 'Statements tie out',
    ok: items.length === 0,
    summary: items.length
      ? `${items.length} of ${compared} figures on the statements differ from the records.`
      : `All ${compared} figures agree: the Trial Balance balances, the Profit & Loss adds up from the records (beginning to ${formatDate(i.asOf)}), and the Balance Sheet's party figures match the ledgers.`,
    items,
    notes: []
  }
}

function stockCheck(i: BookCheckInput): BookCheck {
  const items: BookCheckItem[] = []
  const entries = i.entries.filter((e) => e.date <= i.asOf)
  const bought = sum(entries.filter((e) => e.kind === 'purchase'), (e) => e.netMetersCm)
  const sold = sum(entries.filter((e) => e.kind === 'sale'), (e) => e.metersCm)
  const beyond = sum(i.stock.beyond, (b) => b.metersCm)
  if (bought - sold !== i.stock.remainingCm - beyond) {
    items.push({
      text: `Bought ${formatMeters(bought)} m − sold ${formatMeters(sold)} m = ${formatMeters(bought - sold)} m, but stock left ${formatMeters(i.stock.remainingCm)} m − sold beyond stock ${formatMeters(beyond)} m = ${formatMeters(i.stock.remainingCm - beyond)} m`
    })
  }
  for (const l of i.stock.lines) {
    const where = `${l.lotNo !== null ? `Lot ${l.lotNo}` : 'No Lot No.'} · ${l.quality ?? 'no quality'}`
    if (l.purchasedNetCm - l.soldCm !== l.remainingCm || l.remainingCm < 0) {
      items.push({
        text: `${where}: bought ${formatMeters(l.purchasedNetCm)} m − sold ${formatMeters(l.soldCm)} m, but ${formatMeters(l.remainingCm)} m left`
      })
    }
    if (l.valuePaisa < 0) items.push({ text: `${where}: stock value ${formatRs(l.valuePaisa)} is below zero` })
  }
  // sold beyond stock: not an error in the arithmetic, but stock or purchases may be missing
  const by = new Map<string, number>()
  for (const b of i.stock.beyond) by.set(b.quality ?? 'no quality', (by.get(b.quality ?? 'no quality') ?? 0) + b.metersCm)
  const notes = [...by.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([quality, cm]) => ({ text: `${quality}: ${formatMeters(cm)} m sold beyond the stock recorded (a purchase or opening stock may be missing)` }))
  return {
    key: 'stock',
    title: 'Stock meters',
    ok: items.length === 0,
    summary: items.length
      ? `${items.length} stock ${items.length === 1 ? 'figure does' : 'figures do'} not add up.`
      : `Bought ${formatMeters(bought)} m − sold ${formatMeters(sold)} m = stock left ${formatMeters(i.stock.remainingCm)} m − sold beyond stock ${formatMeters(beyond)} m, and every lot adds up.`,
    items,
    notes
  }
}

export function buildBookCheck(i: BookCheckInput): BookCheckReport {
  const balances = ledgerBalances(i)
  return {
    asOf: i.asOf,
    checks: [doublesCheck(i), amountsCheck(i), balancesCheck(i, balances), statementsCheck(i, balances), stockCheck(i)]
  }
}
