import { describe, expect, it } from 'vitest'
import {
  buildLedger,
  paymentDebitCredit,
  signedOpening,
  tradeDebitCredit,
  type LedgerTxn
} from '@shared/ledger'

let nextId = 1
function trade(date: string, kind: 'sale' | 'purchase', amount: number, id = nextId++): LedgerTxn {
  return {
    source: 'trade',
    id,
    date,
    type: kind === 'sale' ? 'Sale' : 'Purchase',
    lotNo: 1,
    reference: null,
    lotPaid: false,
    po: null,
    quality: null,
    metersCm: 1000,
    lShortCm: 0,
    rejectionCm: 0,
    netMetersCm: 1000,
    ratePaisa: amount / 10,
    amountExGstPaisa: amount,
    gstAmountPaisa: 0,
    amountIncGstPaisa: amount,
    paymentInfo: null,
    ...tradeDebitCredit(kind, amount)
  }
}
function payment(date: string, direction: 'received' | 'paid', amount: number, id = nextId++): LedgerTxn {
  return {
    source: 'payment',
    id,
    date,
    type: 'Payment',
    lotNo: null,
    reference: null,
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
    paymentInfo: 'Cash',
    ...paymentDebitCredit(direction, amount)
  }
}

describe('debit / credit sides', () => {
  it('sale is debit, purchase is credit', () => {
    expect(tradeDebitCredit('sale', 500)).toEqual({ debitPaisa: 500, creditPaisa: 0 })
    expect(tradeDebitCredit('purchase', 500)).toEqual({ debitPaisa: 0, creditPaisa: 500 })
  })
  it('payment received is credit, payment paid is debit', () => {
    expect(paymentDebitCredit('received', 500)).toEqual({ debitPaisa: 0, creditPaisa: 500 })
    expect(paymentDebitCredit('paid', 500)).toEqual({ debitPaisa: 500, creditPaisa: 0 })
  })
  it('opening Dr is positive, Cr negative', () => {
    expect(signedOpening(1000, 'Dr')).toBe(1000)
    expect(signedOpening(1000, 'Cr')).toBe(-1000)
  })
})

describe('buildLedger — customer', () => {
  it('runs the balance from the opening balance through sales and receipts', () => {
    const r = buildLedger(signedOpening(100000, 'Dr'), [
      trade('2026-01-05', 'sale', 500000),
      payment('2026-01-10', 'received', 300000),
      trade('2026-01-12', 'sale', 200000),
      payment('2026-01-20', 'received', 600000)
    ])
    expect(r.rows.map((x) => x.balancePaisa)).toEqual([600000, 300000, 500000, -100000])
    expect(r.totals.debitPaisa).toBe(700000)
    expect(r.totals.creditPaisa).toBe(900000)
    expect(r.closingPaisa).toBe(-100000) // customer overpaid → Cr (advance)
    expect(r.closingPaisa).toBe(r.openingPaisa + r.totals.debitPaisa - r.totals.creditPaisa)
  })
})

describe('buildLedger — supplier', () => {
  it('purchases push the balance to Cr, payments paid bring it back', () => {
    const r = buildLedger(signedOpening(50000, 'Cr'), [
      trade('2026-02-01', 'purchase', 1000000),
      payment('2026-02-03', 'paid', 400000),
      payment('2026-02-09', 'paid', 650000)
    ])
    expect(r.rows.map((x) => x.balancePaisa)).toEqual([-1050000, -650000, 0])
    expect(r.closingPaisa).toBe(0)
  })
})

describe('buildLedger — ordering', () => {
  it('sorts by date, then trades before payments on the same date, then entry order', () => {
    const r = buildLedger(0, [
      payment('2026-03-02', 'received', 100, 10),
      trade('2026-03-02', 'sale', 1000, 20),
      trade('2026-03-01', 'sale', 1000, 30),
      trade('2026-03-02', 'sale', 1000, 5)
    ])
    expect(r.rows.map((x) => `${x.date}:${x.source}:${x.id}`)).toEqual([
      '2026-03-01:trade:30',
      '2026-03-02:trade:5',
      '2026-03-02:trade:20',
      '2026-03-02:payment:10'
    ])
    expect(r.rows.map((x) => x.balancePaisa)).toEqual([1000, 2000, 3000, 2900])
  })

  it('does not mutate the input array', () => {
    const input = [trade('2026-03-02', 'sale', 1), trade('2026-03-01', 'sale', 1)]
    const before = input.map((t) => t.id)
    buildLedger(0, input)
    expect(input.map((t) => t.id)).toEqual(before)
  })
})

describe('buildLedger — totals', () => {
  it('sums meters and amounts only from trade rows', () => {
    const r = buildLedger(0, [trade('2026-01-01', 'sale', 1000), payment('2026-01-02', 'received', 400)])
    expect(r.totals.metersCm).toBe(1000)
    expect(r.totals.netMetersCm).toBe(1000)
    expect(r.totals.amountIncGstPaisa).toBe(1000)
  })
  it('empty ledger closes at the opening balance', () => {
    const r = buildLedger(-12345, [])
    expect(r.rows).toEqual([])
    expect(r.closingPaisa).toBe(-12345)
  })
})
