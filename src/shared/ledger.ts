import type { AccountAmounts, Openings, OutstandingRow, PartyType, PaymentDirection, Side, TradeKind } from './types'

/**
 * Party ledger, from the business's point of view:
 *   Sale              → Debit  (customer owes us)
 *   Purchase          → Credit (we owe the supplier)
 *   Payment received  → Credit
 *   Payment paid      → Debit
 *   Profit owed       → Credit (investors: adds to what we owe them)
 * Running balance = opening + Σ debit − Σ credit.  Positive = Dr, negative = Cr.
 */

export type LedgerType = 'Sale' | 'Purchase' | 'Payment' | 'Profit owed'

export interface LedgerTxn {
  /** on the same date: sales/purchases, then profit owed, then payments */
  source: 'trade' | 'profit' | 'payment'
  id: number
  date: string
  type: LedgerType
  /** sales/purchases: the contract no. */
  reference: string | null
  lotNo: number | null
  /** the party's lot is paid (purchase) or received (sale) in full; see TradeEntry.paidInFull */
  lotPaid: boolean
  po: string | null
  quality: string | null
  metersCm: number | null
  lShortCm: number | null
  rejectionCm: number | null
  netMetersCm: number | null
  ratePaisa: number | null
  amountExGstPaisa: number | null
  gstAmountPaisa: number | null
  amountIncGstPaisa: number | null
  paymentInfo: string | null
  debitPaisa: number
  creditPaisa: number
}

export interface LedgerRow extends LedgerTxn {
  /** signed running balance after this row (+ Dr, − Cr) */
  balancePaisa: number
}

export interface LedgerTotals {
  metersCm: number
  lShortCm: number
  rejectionCm: number
  netMetersCm: number
  amountExGstPaisa: number
  gstAmountPaisa: number
  amountIncGstPaisa: number
  debitPaisa: number
  creditPaisa: number
}

export interface LedgerResult {
  openingPaisa: number
  rows: LedgerRow[]
  totals: LedgerTotals
  closingPaisa: number
}

export function signedOpening(amountPaisa: number, side: Side): number {
  return side === 'Dr' ? amountPaisa : -amountPaisa
}

export function tradeDebitCredit(kind: TradeKind, amountIncGstPaisa: number): { debitPaisa: number; creditPaisa: number } {
  return kind === 'sale'
    ? { debitPaisa: amountIncGstPaisa, creditPaisa: 0 }
    : { debitPaisa: 0, creditPaisa: amountIncGstPaisa }
}

export function paymentDebitCredit(direction: PaymentDirection, amountPaisa: number): { debitPaisa: number; creditPaisa: number } {
  return direction === 'paid'
    ? { debitPaisa: amountPaisa, creditPaisa: 0 }
    : { debitPaisa: 0, creditPaisa: amountPaisa }
}

const SOURCE_ORDER: Record<LedgerTxn['source'], number> = { trade: 0, profit: 1, payment: 2 }

/** Order: date, then sales/purchases, profit owed, payments, then entry order. */
export function compareLedgerTxns(a: LedgerTxn, b: LedgerTxn): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  if (a.source !== b.source) return SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source]
  return a.id - b.id
}

export function emptyTotals(): LedgerTotals {
  return {
    metersCm: 0,
    lShortCm: 0,
    rejectionCm: 0,
    netMetersCm: 0,
    amountExGstPaisa: 0,
    gstAmountPaisa: 0,
    amountIncGstPaisa: 0,
    debitPaisa: 0,
    creditPaisa: 0
  }
}

export function buildLedger(openingPaisa: number, txns: LedgerTxn[]): LedgerResult {
  const sorted = [...txns].sort(compareLedgerTxns)
  const totals = emptyTotals()
  let balance = openingPaisa
  const rows: LedgerRow[] = sorted.map((t) => {
    balance += t.debitPaisa - t.creditPaisa
    totals.metersCm += t.metersCm ?? 0
    totals.lShortCm += t.lShortCm ?? 0
    totals.rejectionCm += t.rejectionCm ?? 0
    totals.netMetersCm += t.netMetersCm ?? 0
    totals.amountExGstPaisa += t.amountExGstPaisa ?? 0
    totals.gstAmountPaisa += t.gstAmountPaisa ?? 0
    totals.amountIncGstPaisa += t.amountIncGstPaisa ?? 0
    totals.debitPaisa += t.debitPaisa
    totals.creditPaisa += t.creditPaisa
    return { ...t, balancePaisa: balance }
  })
  return { openingPaisa, rows, totals, closingPaisa: balance }
}

/** A party's totals up to a date, as both backends fetch them for the Outstanding Summary. */
export interface PartyTotals {
  partyId: number
  name: string
  types: PartyType[]
  phone: string | null
  openings: Openings
  salesPaisa: number
  purchasesPaisa: number
  /** trade payments */
  receivedPaisa: number
  paidPaisa: number
  investorReceivedPaisa: number
  investorPaidPaisa: number
  profitOwedPaisa: number
  investedPaisa: number
  brokerPaidPaisa: number
}

/**
 * Each account's balance (+ Dr, − Cr):
 *   supplier: opening − purchases + paid to them (trade)
 *   customer: opening + sales − received from them (trade)
 *   investor: opening + paid to them − received from them − profit owed to them
 * A broker's payments are brokerage (an expense), so a broker has no balance.
 */
export function outstandingRow(t: PartyTotals): OutstandingRow {
  const o = (a: keyof AccountAmounts): number => {
    const x = t.openings[a]
    return x ? signedOpening(x.amountPaisa, x.side) : 0
  }
  const openings: AccountAmounts = { supplier: o('supplier'), customer: o('customer'), investor: o('investor') }
  const balances: AccountAmounts = {
    supplier: openings.supplier - t.purchasesPaisa + t.paidPaisa,
    customer: openings.customer + t.salesPaisa - t.receivedPaisa,
    investor: openings.investor + t.investorPaidPaisa - t.investorReceivedPaisa - t.profitOwedPaisa
  }
  return {
    partyId: t.partyId,
    name: t.name,
    types: t.types,
    phone: t.phone,
    openings,
    openingPaisa: openings.supplier + openings.customer + openings.investor,
    salesPaisa: t.salesPaisa,
    purchasesPaisa: t.purchasesPaisa,
    receivedPaisa: t.receivedPaisa,
    paidPaisa: t.paidPaisa,
    investorReceivedPaisa: t.investorReceivedPaisa,
    profitOwedPaisa: t.profitOwedPaisa,
    investorPaidPaisa: t.investorPaidPaisa,
    investedPaisa: t.investedPaisa,
    brokerPaidPaisa: t.brokerPaidPaisa,
    balances,
    balancePaisa: balances.supplier + balances.customer + balances.investor
  }
}

/** The signed opening of one account (0 when the party has none). */
export function openingOf(openings: Openings, account: keyof AccountAmounts): number {
  const x = openings[account]
  return x ? signedOpening(x.amountPaisa, x.side) : 0
}
