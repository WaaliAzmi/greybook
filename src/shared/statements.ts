/**
 * Financial statements, worked out the same way by the desktop app and GreyBook Cloud: each
 * backend fetches the totals below from its database and these functions build the statements.
 *
 * Amounts are without GST in the P&L; GST shows on the balance sheet as payable (output on sales
 * more than input on purchases) or recoverable. Stock is valued by valueStock: a sale takes from
 * its "Stock from" purchase, its lot, the supplier its Remarks name, else the oldest stock of its
 * quality; cost is without GST.
 */
import { partyNamedIn, remarkNamesParty } from './partyMatch'
import { BALANCE_ACCOUNTS, BALANCE_ACCOUNT_LABEL } from './types'
import type {
  AssetSale,
  BeyondStockLine,
  FixedAsset,
  OtherKind,
  Side,
  StockMatch,
  TradeKind,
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

/**
 * One purchase or sale, for valuing stock. Purchases: net meters and cost without GST (0 while
 * unrated). Sales: meters (as on the Lot Report); cost 0.
 */
export interface StockMove {
  id: number
  kind: TradeKind
  date: string
  lotNo: number | null
  qualityId: number | null
  quality: string | null
  partyName: string
  metersCm: number
  costPaisa: number
  /** purchases: who it was bought for; sales: the supplier it came from (both free-typed) */
  remarks?: string | null
  /** sales: the purchase set as its "Stock from" */
  stockFromId?: number | null
}

/** Stock on hand and what was sold beyond it, as of a date. */
export interface StockValuation {
  /** one line per lot, plus one per quality for purchases without a Lot No.; only what is unsold */
  lines: StockLine[]
  valuePaisa: number
  remainingCm: number
  byQuality: QualityStock[]
  /** sales (or the part of a sale) with no stock of their quality left: costed at the quality's average rate */
  beyond: BeyondStockLine[]
  /** stock sales took by their "Stock from" or Remarks */
  matches: StockMatch[]
}

/** a × b ÷ c, rounded to the nearest whole unit (BigInt: the product can pass 2^53) */
function mulDiv(a: number, b: number, c: number): number {
  if (a <= 0 || b <= 0 || c <= 0) return 0
  const num = BigInt(a) * BigInt(b)
  const den = BigInt(c)
  return Number((num * 2n + den) / (den * 2n))
}

/** Stock bought together: one lot of one quality, or one purchase without a Lot No. */
interface Pool {
  lotNo: number | null
  qualityKey: string
  quality: string | null
  /** the party of its (first) purchase */
  supplier: string
  /** its purchases' Remarks: who the cloth was bought for */
  boughtFor: string[]
  purchases: { id: number; date: string; cm: number }[]
  inCm: number
  inCost: number
  outCm: number
  remCm: number
  remCost: number
}

const NO_QUALITY = 'No quality'
/** 'YYYY-MM-DD' n days earlier */
const daysBefore = (iso: string, n: number): string => new Date(Date.parse(iso + 'T00:00:00Z') - n * 86400000).toISOString().slice(0, 10)
/**
 * Quality names that differ only in spaces, dots, other punctuation or capital letters are one quality
 * ("30.30.76.64.102 PC AL", "30.30.76.64.102.PC AL" and "30.30.76.64.102pc al" are the same cloth).
 */
export const sameQualityKey = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const qualityKeyOf = (m: { qualityId: number | null; quality: string | null }): string =>
  m.quality !== null && sameQualityKey(m.quality) !== ''
    ? 'q:' + sameQualityKey(m.quality)
    : m.qualityId === null
      ? '-'
      : 'id:' + String(m.qualityId)

/**
 * Values stock as of a date, going through purchases and sales in date order (purchases first on
 * a day). Each pool of stock keeps its own average cost. A sale takes, as far as each has stock:
 *  1. its "Stock from" purchase (whatever its quality);
 *  2. its lot (its own quality first);
 *  3. when its Remarks name a supplier: that supplier's purchase of the same meters (within 1 m)
 *     made up to 30 days before (whatever its quality), then that supplier's oldest stock of the quality;
 *  4. the oldest stock of its quality (first in, first out), cloth whose purchase Remarks name this
 *     customer first; purchases without a Lot No. included.
 *  - A purchase picked as a sale's "Stock from" is held back for that sale: other sales, earlier
 *    ones included, can't take the meters it needs (only the rest of the purchase).
 *  - Meters with no stock of their quality left are costed at the average rate of that quality's
 *    purchases so far (of all purchases if none) and listed in `beyond`.
 * Pass every move, not only those up to the date: the holds come from all "Stock from" sales, so a
 * report up to a date agrees with one that runs past it. Apart from the holds, only what happened up
 * to the date counts.
 */
export function valueStock(moves: StockMove[], asOf: string): StockValuation {
  const list = moves
    .filter((m) => m.date <= asOf)
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.kind !== b.kind ? (a.kind === 'purchase' ? -1 : 1) : a.id - b.id))
  const pools: Pool[] = []
  const lotPools = new Map<number, Pool[]>()
  const qualityPools = new Map<string, Pool[]>()
  const bought = new Map<string, { cm: number; cost: number }>()
  const all = { cm: 0, cost: 0 }
  const beyond: BeyondStockLine[] = []

  // meters of each purchase held back for the "Stock from" sales not yet gone through
  const held = new Map<number, number>()
  for (const m of moves) {
    if (m.kind === 'sale' && m.stockFromId) held.set(m.stockFromId, (held.get(m.stockFromId) ?? 0) + m.metersCm)
  }
  /** what other sales may take from a pool: its stock less what is held back */
  const free = (p: Pool): number => Math.max(0, p.remCm - p.purchases.reduce((n, x) => n + (held.get(x.id) ?? 0), 0))

  const take = (p: Pool, want: number, limit = p.remCm): { cm: number; cost: number } => {
    const cm = Math.min(want, limit)
    if (cm <= 0) return { cm: 0, cost: 0 }
    const cost = cm === p.remCm ? p.remCost : mulDiv(p.remCost, cm, p.remCm)
    p.remCm -= cm
    p.remCost -= cost
    p.outCm += cm
    return { cm, cost }
  }

  const byPurchase = new Map<number, Pool>()
  const suppliers = new Set<string>()
  const matches = new Map<string, StockMatch>()
  const boughtForCustomer = new Map<string, boolean>()
  const forCustomer = (p: Pool, customer: string): boolean => {
    const key = `${pools.indexOf(p)}|${customer}`
    let v = boughtForCustomer.get(key)
    if (v === undefined) boughtForCustomer.set(key, (v = p.boughtFor.some((r) => remarkNamesParty(r, customer))))
    return v
  }

  for (const m of list) {
    const qk = qualityKeyOf(m)
    if (m.kind === 'purchase') {
      if (m.metersCm <= 0) continue
      let p = m.lotNo !== null ? lotPools.get(m.lotNo)?.find((x) => x.qualityKey === qk) : undefined
      if (!p) {
        p = {
          lotNo: m.lotNo,
          qualityKey: qk,
          quality: m.quality,
          supplier: m.partyName,
          boughtFor: [],
          purchases: [],
          inCm: 0,
          inCost: 0,
          outCm: 0,
          remCm: 0,
          remCost: 0
        }
        pools.push(p)
        if (m.lotNo !== null) lotPools.set(m.lotNo, [...(lotPools.get(m.lotNo) ?? []), p])
        qualityPools.set(qk, [...(qualityPools.get(qk) ?? []), p])
      }
      const cost = Math.max(0, m.costPaisa)
      p.inCm += m.metersCm
      p.inCost += cost
      p.remCm += m.metersCm
      p.remCost += cost
      p.purchases.push({ id: m.id, date: m.date, cm: m.metersCm })
      if (m.remarks && m.remarks.trim()) p.boughtFor.push(m.remarks)
      byPurchase.set(m.id, p)
      suppliers.add(m.partyName)
      const b = bought.get(qk) ?? { cm: 0, cost: 0 }
      b.cm += m.metersCm
      b.cost += cost
      bought.set(qk, b)
      all.cm += m.metersCm
      all.cost += cost
      continue
    }
    let left = m.metersCm
    const takeFrom = (p: Pool, how?: StockMatch['how'], purchase?: { id: number; date: string }): void => {
      const cm = take(p, left, free(p)).cm
      left -= cm
      if (!how || cm <= 0) return
      const key = `${m.id}|${how}|${purchase?.id ?? p.supplier}`
      const x = matches.get(key) ?? {
        entryId: m.id,
        date: m.date,
        partyName: m.partyName,
        quality: m.quality,
        metersCm: 0,
        supplier: p.supplier,
        purchaseId: purchase?.id ?? null,
        purchaseDate: purchase?.date ?? null,
        how
      }
      x.metersCm += cm
      matches.set(key, x)
    }
    // 1. its "Stock from" purchase, held back for it until now
    if (m.stockFromId) {
      held.set(m.stockFromId, Math.max(0, (held.get(m.stockFromId) ?? 0) - m.metersCm))
      const from = byPurchase.get(m.stockFromId)
      if (from) takeFrom(from, 'stockFrom', from.purchases.find((x) => x.id === m.stockFromId))
    }
    // 2. its lot
    if (m.lotNo !== null) {
      const lot = lotPools.get(m.lotNo) ?? []
      for (const p of [...lot.filter((x) => x.qualityKey === qk), ...lot.filter((x) => x.qualityKey !== qk)]) {
        if (left <= 0) break
        takeFrom(p)
      }
    }
    // 3. the supplier its Remarks name
    const supplier = left > 0 ? partyNamedIn(m.remarks, suppliers) : null
    if (supplier !== null) {
      if (left === m.metersCm) {
        const since = daysBefore(m.date, 30)
        let best: { p: Pool; purchase: { id: number; date: string } } | null = null
        for (const p of pools) {
          if (p.supplier !== supplier || free(p) <= 0) continue
          for (const x of p.purchases) {
            if (Math.abs(x.cm - m.metersCm) > 100 || x.date < since) continue
            // its own quality first, then the latest purchase
            const own = p.qualityKey === qk
            const bestOwn = best?.p.qualityKey === qk
            const better = !best || (own && !bestOwn) || (own === bestOwn && x.date > best.purchase.date)
            if (better) best = { p, purchase: x }
          }
        }
        if (best) takeFrom(best.p, 'sameMeters', best.purchase)
      }
      for (const p of qualityPools.get(qk) ?? []) {
        if (left <= 0) break
        if (p.supplier === supplier) takeFrom(p, 'supplierNamed')
      }
    }
    // 4. the oldest stock of its quality, cloth bought for this customer first
    if (left > 0) {
      const same = qualityPools.get(qk) ?? []
      for (const p of [...same.filter((x) => forCustomer(x, m.partyName)), ...same.filter((x) => !forCustomer(x, m.partyName))]) {
        if (left <= 0) break
        takeFrom(p)
      }
    }
    if (left > 0) {
      const b = bought.get(qk)
      const basis = b && b.cm > 0 ? b : all
      beyond.push({
        entryId: m.id,
        date: m.date,
        lotNo: m.lotNo,
        quality: m.quality,
        partyName: m.partyName,
        metersCm: left,
        ratePaisa: mulDiv(basis.cost, 100, basis.cm),
        costPaisa: mulDiv(basis.cost, left, basis.cm)
      })
    }
  }

  // lines: one per lot (its qualities together), one per quality for purchases without a Lot No.
  const lines = new Map<string, StockLine & { names: Set<string> }>()
  for (const p of pools) {
    const key = p.lotNo !== null ? `L${p.lotNo}` : `Q${p.qualityKey}`
    const l = lines.get(key) ?? {
      lotNo: p.lotNo,
      quality: null,
      purchasedNetCm: 0,
      soldCm: 0,
      remainingCm: 0,
      costPaisa: 0,
      valuePaisa: 0,
      names: new Set<string>()
    }
    l.purchasedNetCm += p.inCm
    l.soldCm += p.outCm
    l.remainingCm += p.remCm
    l.costPaisa += p.inCost
    l.valuePaisa += p.remCost
    l.names.add(p.quality ?? NO_QUALITY)
    lines.set(key, l)
  }
  const stockLines = [...lines.values()]
    .filter((l) => l.remainingCm > 0)
    .map(({ names, ...l }): StockLine => ({ ...l, quality: [...names].sort().join(' / ') }))
    .sort((a, b) =>
      a.lotNo !== null && b.lotNo !== null
        ? a.lotNo - b.lotNo
        : a.lotNo !== null
          ? -1
          : b.lotNo !== null
            ? 1
            : (a.quality ?? '').localeCompare(b.quality ?? '')
    )

  const by = new Map<string, QualityStock>()
  for (const p of pools) {
    if (p.remCm <= 0) continue
    const q = by.get(p.qualityKey) ?? { quality: p.quality ?? NO_QUALITY, remainingCm: 0, valuePaisa: 0 }
    q.remainingCm += p.remCm
    q.valuePaisa += p.remCost
    by.set(p.qualityKey, q)
  }
  return {
    lines: stockLines,
    valuePaisa: stockLines.reduce((n, l) => n + l.valuePaisa, 0),
    remainingCm: stockLines.reduce((n, l) => n + l.remainingCm, 0),
    byQuality: [...by.values()].sort((a, b) => b.valuePaisa - a.valuePaisa || a.quality.localeCompare(b.quality)),
    beyond,
    matches: [...matches.values()]
  }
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
  /** Other entries in the period (otherBook) */
  otherIncomePaisa: number
  otherExpensesPaisa: number
  assetSales: AssetSale[]
  /** fixed assets held at the end of the period, at cost */
  fixedAssets: FixedAsset[]
}

/** An Other entry, as both backends fetch them for otherBook. */
export interface OtherMove {
  id: number
  date: string
  /** null: no party (paid or received at once) */
  partyName: string | null
  side: Side
  kind: OtherKind
  assetEntryId: number | null
  amountPaisa: number
  description: string
}

/**
 * What the Other entries add to the books between two dates:
 *   other income (other, Dr) and other expenses (other, Cr) dated in the period;
 *   fixed assets sold in the period (asset, Dr): the price less the cost of the asset bought;
 *   fixed assets held on `to`: bought (asset, Cr) on or before it and not sold by then.
 */
export function otherBook(
  moves: OtherMove[],
  from: string,
  to: string
): Pick<BookTotals, 'otherIncomePaisa' | 'otherExpensesPaisa' | 'assetSales' | 'fixedAssets'> {
  const inPeriod = moves.filter((m) => m.date >= from && m.date <= to)
  const byId = new Map(moves.map((m) => [m.id, m]))
  const soldBy = new Map(moves.filter((m) => m.kind === 'asset' && m.side === 'Dr' && m.assetEntryId).map((m) => [m.assetEntryId!, m]))
  const sum = (list: OtherMove[]): number => list.reduce((n, m) => n + m.amountPaisa, 0)
  const assetSales = inPeriod
    .filter((m) => m.kind === 'asset' && m.side === 'Dr')
    .map((m): AssetSale => {
      const bought = m.assetEntryId ? byId.get(m.assetEntryId) : undefined
      return {
        entryId: m.id,
        date: m.date,
        description: bought?.description ?? m.description,
        partyName: m.partyName,
        pricePaisa: m.amountPaisa,
        costPaisa: bought?.amountPaisa ?? 0
      }
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.entryId - b.entryId))
  const fixedAssets = moves
    .filter((m) => m.kind === 'asset' && m.side === 'Cr' && m.date <= to)
    .filter((m) => {
      const sale = soldBy.get(m.id)
      return !sale || sale.date > to
    })
    .map((m): FixedAsset => ({ entryId: m.id, date: m.date, description: m.description, partyName: m.partyName, costPaisa: m.amountPaisa }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.entryId - b.entryId))
  return {
    otherIncomePaisa: sum(inPeriod.filter((m) => m.kind === 'other' && m.side === 'Dr')),
    otherExpensesPaisa: sum(inPeriod.filter((m) => m.kind === 'other' && m.side === 'Cr')),
    assetSales,
    fixedAssets
  }
}

const byName = <T extends { name: string }>(list: T[]): T[] => [...list].sort((a, b) => a.name.localeCompare(b.name))
const total = (list: { amountPaisa: number }[]): number => list.reduce((n, x) => n + x.amountPaisa, 0)

export function buildProfitLoss(
  from: string | null,
  to: string | null,
  t: BookTotals,
  openingStockPaisa: number,
  closingStockPaisa: number,
  unratedCount = 0,
  /** sales in the period beyond the recorded stock of their quality (valueStock's `beyond`) */
  beyond: BeyondStockLine[] = [],
  /** sales in the period that took stock by their "Stock from" or Remarks (valueStock's `matches`) */
  stockMatches: StockMatch[] = []
): ProfitLossReport {
  const beyondStockPaisa = beyond.reduce((n, b) => n + b.costPaisa, 0)
  const costOfSalesPaisa = openingStockPaisa + t.purchasesExGstPaisa - closingStockPaisa + beyondStockPaisa
  const grossProfitPaisa = t.salesExGstPaisa - costOfSalesPaisa
  const expenses = byName(t.expenses.filter((e) => e.amountPaisa !== 0))
  const expensesPaisa = total(expenses)
  const assetGainPaisa = assetGainOf(t.assetSales)
  return {
    from,
    to,
    salesPaisa: t.salesExGstPaisa,
    openingStockPaisa,
    purchasesPaisa: t.purchasesExGstPaisa,
    closingStockPaisa,
    beyondStockPaisa,
    beyondStockCm: beyond.reduce((n, b) => n + b.metersCm, 0),
    stockMatches,
    costOfSalesPaisa,
    grossProfitPaisa,
    expenses,
    expensesPaisa,
    brokeragePaisa: t.brokeragePaisa,
    investorProfitPaisa: t.investorProfitPaisa,
    otherIncomePaisa: t.otherIncomePaisa,
    otherExpensesPaisa: t.otherExpensesPaisa,
    assetSales: t.assetSales,
    assetGainPaisa,
    netProfitPaisa:
      grossProfitPaisa - expensesPaisa - t.brokeragePaisa - t.investorProfitPaisa + t.otherIncomePaisa - t.otherExpensesPaisa + assetGainPaisa,
    unratedCount
  }
}

/** Gain (+) or loss (−) on the fixed assets sold. */
export const assetGainOf = (sales: AssetSale[]): number => sales.reduce((n, s) => n + s.pricePaisa - s.costPaisa, 0)

const dr = (n: number): number => (n > 0 ? n : 0)
const cr = (n: number): number => (n < 0 ? -n : 0)
const sumOf = (rows: OutstandingRow[], f: (r: OutstandingRow) => number): number => rows.reduce((n, r) => n + f(r), 0)

const isAccountRow = (r: OutstandingRow): boolean => r.types.includes('account')

/**
 * `rows`: every party's account balances as of the date (Outstanding Summary). Each party's
 * accounts are netted into one balance (balancePaisa): Dr = receivable, Cr = payable. The Other
 * accounts (not trading parties) are shown on their own lines.
 */
export function buildBalanceSheet(
  asOf: string,
  rows: OutstandingRow[],
  stock: { lines: StockLine[]; valuePaisa: number },
  t: Pick<BookTotals, 'outputGstPaisa' | 'inputGstPaisa' | 'fixedAssets'>,
  unratedCount = 0
): BalanceSheetReport {
  const netGst = t.outputGstPaisa - t.inputGstPaisa
  const fixedAssetsPaisa = total(t.fixedAssets.map((a) => ({ amountPaisa: a.costPaisa })))
  const parties = rows.filter((x) => !isAccountRow(x))
  const accounts = rows.filter(isAccountRow)
  const r = {
    fixedAssetsPaisa,
    fixedAssets: t.fixedAssets,
    receivablePaisa: sumOf(parties, (x) => dr(x.balancePaisa)),
    payablePaisa: sumOf(parties, (x) => cr(x.balancePaisa)),
    receivableCount: parties.filter((x) => x.balancePaisa > 0).length,
    payableCount: parties.filter((x) => x.balancePaisa < 0).length,
    accountsReceivablePaisa: sumOf(accounts, (x) => dr(x.balancePaisa)),
    accountsPayablePaisa: sumOf(accounts, (x) => cr(x.balancePaisa)),
    accountsReceivableCount: accounts.filter((x) => x.balancePaisa > 0).length,
    accountsPayableCount: accounts.filter((x) => x.balancePaisa < 0).length,
    gstRecoverablePaisa: cr(netGst),
    gstPayablePaisa: dr(netGst)
  }
  const totalAssetsPaisa = stock.valuePaisa + fixedAssetsPaisa + r.receivablePaisa + r.accountsReceivablePaisa + r.gstRecoverablePaisa
  const totalLiabilitiesPaisa = r.payablePaisa + r.accountsPayablePaisa + r.gstPayablePaisa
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
    for (const a of BALANCE_ACCOUNTS) add('Parties', `${r.name} (${BALANCE_ACCOUNT_LABEL[a]})`, r.balances[a])
  }
  for (const a of t.fixedAssets) add('Fixed assets', a.description, a.costPaisa)
  add('Trading', 'Sales (without GST)', -t.salesExGstPaisa)
  add('Trading', 'Purchases (without GST)', t.purchasesExGstPaisa)
  add('GST', 'GST on sales (output)', -t.outputGstPaisa)
  add('GST', 'GST on purchases (input)', t.inputGstPaisa)
  for (const e of byName(t.expenses)) add('Expenses', e.name, e.amountPaisa)
  add('Expenses', 'Brokerage', t.brokeragePaisa)
  add('Expenses', "Investors' profit", t.investorProfitPaisa)
  add('Other', 'Other income', -t.otherIncomePaisa)
  add('Other', 'Other expenses', t.otherExpensesPaisa)
  add('Other', 'Gain (loss) on assets sold', -assetGainOf(t.assetSales))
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

const top = (rows: OutstandingRow[], amount: (r: OutstandingRow) => number): DashboardParty[] =>
  rows
    .filter((r) => !isAccountRow(r))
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
    receivablePaisa: bs.receivablePaisa,
    payablePaisa: bs.payablePaisa,
    receivableCount: bs.receivableCount,
    payableCount: bs.payableCount,
    accountsReceivablePaisa: bs.accountsReceivablePaisa,
    accountsPayablePaisa: bs.accountsPayablePaisa,
    accountsReceivableCount: bs.accountsReceivableCount,
    accountsPayableCount: bs.accountsPayableCount,
    topReceivable: top(rows, (r) => dr(r.balancePaisa)),
    topPayable: top(rows, (r) => cr(r.balancePaisa)),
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
