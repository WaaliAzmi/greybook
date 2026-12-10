import type { PaymentDirection, Side, TradeKind } from './types'

/**
 * Party ledger, from the business's point of view:
 *   Sale              → Debit  (customer owes us)
 *   Purchase          → Credit (we owe the supplier)
 *   Payment received  → Credit
 *   Payment paid      → Debit
 * Running balance = opening + Σ debit − Σ credit.  Positive = Dr, negative = Cr.
 */

export type LedgerType = 'Sale' | 'Purchase' | 'Payment'

export interface LedgerTxn {
  /** 'trade' rows sort before 'payment' rows on the same date */
  source: 'trade' | 'payment'
  id: number
  date: string
  type: LedgerType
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

/** Order: date, then sales/purchases before payments, then entry order. */
export function compareLedgerTxns(a: LedgerTxn, b: LedgerTxn): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  if (a.source !== b.source) return a.source === 'trade' ? -1 : 1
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
