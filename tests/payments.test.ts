/**
 * "Paid" / "Received" tags (a lot paid or received in full), the paid filter, a payment's percent
 * of a lot, and investor payments paid against a payment received.
 */
import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { accountFor, partyInput, type TestType } from './partyInput'
import { configure, migrate, MIGRATIONS, SCHEMA_VERSION } from '../src/main/db/migrate'
import * as records from '../src/main/services/records'
import * as reports from '../src/main/services/reports'
import { getEntry, listEntries, listEntriesPage } from '../src/main/db/repos/entries'
import { listPayments } from '../src/main/db/repos/payments'
import type { PaymentInput, TradeEntryInput } from '@shared/types'

let db: Database.Database
let quality: number

const party = (name: string, type: TestType): number =>
  records.createParty(db, partyInput(name, type)).id

/** 1000 m at Rs 100 = Rs 100,000 (no GST unless asked) */
const entry = (kind: 'sale' | 'purchase', partyId: number, lotNo: number | null, over: Partial<TradeEntryInput> = {}) =>
  records.createEntry(
    db,
    {
      kind,
      date: '2026-04-01',
      lotNo,
      po: null,
      partyId,
      qualityId: quality,
      metersCm: 100000,
      lShortCm: 0,
      rejectionCm: 0,
      ratePaisa: 10000,
      gstApplicable: false,
      gstRateBp: 0,
      remarks: null,
      ...over
    },
    null
  )

const pay = (direction: 'received' | 'paid', partyId: number, amountPaisa: number, over: Partial<PaymentInput> = {}) =>
  records.createPayment(
    db,
    {
      direction,
      account: accountFor(db, partyId),
      date: '2026-04-10',
      partyId,
      amountPaisa,
      mode: 'bank',
      reference: null,
      againstLotNo: null,
      remarks: null,
      ...over
    },
    null
  )

const paid = (id: number): boolean => getEntry(db, id)!.paidInFull

beforeEach(() => {
  db = new Database(':memory:')
  configure(db)
  migrate(db)
  quality = records.createQuality(db, { name: 'Cotton 1/4' }).id
})

describe('paid in full', () => {
  it('a purchase is "paid" only once payments paid against its lot reach its total with GST', () => {
    const s = party('Mill', 'supplier')
    const e = entry('purchase', s, 7, { gstApplicable: true, gstRateBp: 500 }) // Rs 105,000 with GST
    expect(paid(e.id)).toBe(false)
    pay('paid', s, 10000000, { againstLotNo: 7 }) // Rs 100,000: the amount without GST is not enough
    expect(paid(e.id)).toBe(false)
    pay('paid', s, 500000, { againstLotNo: 7 }) // + Rs 5,000
    expect(paid(e.id)).toBe(true)
  })

  it('counts only that party, that lot and the right direction', () => {
    const s = party('Mill', 'supplier')
    const other = party('Other Mill', 'supplier')
    const c = party('Shop', 'both')
    const e = entry('purchase', s, 7)
    pay('paid', other, 10000000, { againstLotNo: 7 }) // another supplier
    pay('paid', s, 10000000, { againstLotNo: 8 }) // another lot
    pay('paid', s, 10000000) // no lot
    expect(paid(e.id)).toBe(false)

    const sale = entry('sale', c, 9)
    pay('paid', c, 10000000, { againstLotNo: 9 }) // paid out to a customer is not money received
    expect(paid(sale.id)).toBe(false)
    pay('received', c, 10000000, { againstLotNo: 9 })
    expect(paid(sale.id)).toBe(true)
  })

  it('several entries of one party under one lot share the tag', () => {
    const s = party('Mill', 'supplier')
    const a = entry('purchase', s, 7)
    const b = entry('purchase', s, 7, { date: '2026-04-05' })
    pay('paid', s, 15000000, { againstLotNo: 7 }) // Rs 150,000 of Rs 200,000
    expect([paid(a.id), paid(b.id)]).toEqual([false, false])
    pay('paid', s, 5000000, { againstLotNo: 7 })
    expect([paid(a.id), paid(b.id)]).toEqual([true, true])
  })

  it('an entry without a Lot No. is never "paid"', () => {
    const s = party('Mill', 'supplier')
    const e = entry('purchase', s, null)
    pay('paid', s, 99999999)
    expect(paid(e.id)).toBe(false)
  })

  it('filters lists, pages and totals by paid / not paid in full', () => {
    const s = party('Mill', 'supplier')
    const a = entry('purchase', s, 1)
    const b = entry('purchase', s, 2)
    entry('purchase', s, null)
    pay('paid', s, 10000000, { againstLotNo: 1 })
    expect(listEntries(db, { kind: 'purchase', paid: 'full' }).map((e) => e.id)).toEqual([a.id])
    expect(listEntries(db, { kind: 'purchase', paid: 'notFull' }).map((e) => e.id)).not.toContain(a.id)
    expect(listEntries(db, { kind: 'purchase', paid: 'notFull' }).map((e) => e.id)).toContain(b.id)
    const page = listEntriesPage(db, { kind: 'purchase', paid: 'notFull', page: 1, pageSize: 25, sort: 'asc' })
    expect(page.total).toBe(2)
    expect(page.totals.amountIncGstPaisa).toBe(20000000)
  })

  it('tags the payment, the ledger, the lot report and the investor statement', () => {
    const s = party('Mill', 'supplier')
    const i = party('Investor', 'investor')
    const e = entry('purchase', s, 7)
    records.attachInvestments(db, { investorId: i, items: [{ entryId: e.id, shareBp: 5000 }] })
    const y = pay('paid', s, 10000000, { againstLotNo: 7 })
    expect(listPayments(db, {}).find((p) => p.id === y.id)!.lotPaidInFull).toBe(true)
    const ledger = reports.partyLedger(db, s, undefined, undefined)
    expect(ledger.rows.map((r) => r.lotPaid)).toEqual([true, true])
    expect(ledger.from).toBeNull()
    expect(ledger.to).toBeNull()
    expect(reports.lotReport(db, 7).purchases[0]!.paidInFull).toBe(true)
    expect(reports.investorReport(db, i, undefined, undefined).purchases[0]!.paidInFull).toBe(true)
  })
})

describe('percent of a lot', () => {
  it('gives the lot total with GST and what is already paid (leaving out the payment being edited)', () => {
    const s = party('Mill', 'supplier')
    entry('purchase', s, 7, { gstApplicable: true, gstRateBp: 500 })
    const y = pay('paid', s, 2100000, { againstLotNo: 7, percentBp: 2000 })
    expect(records.paymentLotTotal(db, { partyId: s, lotNo: 7, direction: 'paid' })).toEqual({
      totalPaisa: 10500000,
      paidPaisa: 2100000
    })
    expect(records.paymentLotTotal(db, { partyId: s, lotNo: 7, direction: 'paid', excludeId: y.id }).paidPaisa).toBe(0)
    expect(y.percentBp).toBe(2000)
  })

  it('keeps the percent, and needs a lot (or a received payment) for it', () => {
    const s = party('Mill', 'supplier')
    expect(() => pay('paid', s, 100, { percentBp: 1000 })).toThrow(/Lot No\. or a received payment/)
    expect(() => pay('paid', s, 100, { againstLotNo: 7, percentBp: 0 })).toThrow()
    expect(() => pay('paid', s, 100, { againstLotNo: 7, percentBp: 100001 })).toThrow(/cannot exceed 1000/)
    const y = pay('paid', s, 100, { againstLotNo: 7, percentBp: 1234 })
    const u = records.updatePayment(db, y.id, { ...y, percentBp: 2500 })
    expect(u.percentBp).toBe(2500)
  })
})

describe('investor payments', () => {
  it('a payment paid to an investor can be a percent of one received from them', () => {
    const i = party('Investor', 'investor')
    const capital = pay('received', i, 50000000, { remarks: 'Capital for Lot 12' })
    const back = pay('paid', i, 5000000, { againstPaymentId: capital.id, percentBp: 1000, remarks: 'Profit share' })
    expect(back.againstPaymentId).toBe(capital.id)
    expect(back.againstPayment).toEqual({ date: '2026-04-10', amountPaisa: 50000000, remarks: 'Capital for Lot 12' })
    expect(back.percentBp).toBe(1000)
  })

  it('only against a payment received from the same investor, and not with a lot as well', () => {
    const i = party('Investor', 'investor')
    const j = party('Investor B', 'investor')
    const c = party('Shop', 'customer')
    const s = party('Mill', 'supplier')
    const fromI = pay('received', i, 1000)
    const fromJ = pay('received', j, 1000)
    const fromShop = pay('received', c, 1000)
    const paidOut = pay('paid', i, 10)
    expect(() => pay('paid', i, 10, { againstPaymentId: fromJ.id })).toThrow(/received from Investor\b/)
    expect(() => pay('paid', i, 10, { againstPaymentId: fromShop.id })).toThrow(/received from Investor\b/)
    expect(() => pay('paid', i, 10, { againstPaymentId: paidOut.id })).toThrow(/received from Investor\b/)
    expect(() => pay('paid', i, 10, { againstPaymentId: 99999 })).toThrow(/from the list/)
    expect(() => pay('paid', s, 10, { againstPaymentId: fromI.id })).toThrow(/payment to an investor/)
    expect(() => pay('received', i, 10, { againstPaymentId: fromI.id })).toThrow(/Only a payment paid/)
    expect(() => pay('paid', i, 10, { againstPaymentId: fromI.id, againstLotNo: 3 })).toThrow(/not both/)
  })

  it('a received payment with payments against it cannot be deleted or moved to another party', () => {
    const i = party('Investor', 'investor')
    const j = party('Investor B', 'investor')
    const capital = pay('received', i, 1000)
    const back = pay('paid', i, 100, { againstPaymentId: capital.id, percentBp: 1000 })
    expect(() => records.deletePayment(db, capital.id)).toThrow(/for this payment/)
    expect(() => records.updatePayment(db, capital.id, { ...capital, partyId: j })).toThrow(/party cannot change/)
    records.deletePayment(db, back.id)
    records.deletePayment(db, capital.id)
    expect(listPayments(db, { partyId: i })).toEqual([])
  })

  it('finds payments by remarks or reference', () => {
    const i = party('Investor', 'investor')
    pay('received', i, 1000, { remarks: 'Capital for Lot 12' })
    pay('received', i, 1000, { reference: 'CHQ-55' })
    pay('received', i, 1000, { remarks: '100% sure' })
    expect(listPayments(db, { search: 'lot 12' })).toHaveLength(1)
    expect(listPayments(db, { search: 'chq' })).toHaveLength(1)
    expect(listPayments(db, { search: '100%' })).toHaveLength(1) // % is matched as text, not a wildcard
  })
})

describe('reports without dates', () => {
  it('the ledger and payments ledger cover everything when no dates are given', () => {
    const c = party('Shop', 'customer')
    entry('sale', c, 1, { date: '2020-01-01' })
    entry('sale', c, 2, { date: '2099-01-01' })
    pay('received', c, 500, { date: '2099-02-01' })
    const l = reports.partyLedger(db, c, undefined, undefined)
    expect(l.rows).toHaveLength(3)
    expect(l.closingPaisa).toBe(20000000 - 500)
    const p = reports.paymentsLedger(db, {})
    expect([p.from, p.to, p.payments.length]).toEqual([null, null, 1])
    // the Party Ledger list's balance is the same closing balance
    const row = reports.outstanding(db, '9999-12-31').rows.find((r) => r.partyId === c)!
    expect(row.balancePaisa).toBe(l.closingPaisa)
  })
})

describe('schema 5', () => {
  it('upgrades a schema 4 book, keeping its payments', () => {
    const old = new Database(':memory:')
    configure(old)
    for (const m of MIGRATIONS.slice(0, 4)) old.exec(m)
    old.pragma('user_version = 4')
    old.exec(`INSERT INTO parties (name, type) VALUES ('Shop', 'customer')`)
    old.exec(`INSERT INTO payments (direction, date, party_id, amount_paisa, mode) VALUES ('received', '2026-01-01', 1, 100, 'cash')`)
    migrate(old)
    expect(old.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(5)
    const [p] = listPayments(old, {})
    expect(p).toMatchObject({ amountPaisa: 100, percentBp: null, againstPaymentId: null, againstPayment: null })
    expect(() => old.exec(`UPDATE payments SET percent_bp = 0`)).toThrow(/CHECK/)
  })
})

describe('party activity (the party lists)', () => {
  it('counts each party\'s purchases, sales and payments, with net meters and last payment dates', () => {
    const s = party('Mill', 'supplier')
    const b = party('Both Co', 'both')
    party('Idle', 'customer')
    entry('purchase', s, 1)
    entry('purchase', s, 2, { lShortCm: 500 })
    entry('purchase', b, 3)
    entry('sale', b, 4, { date: '2026-04-02' })
    pay('paid', s, 5000, { date: '2026-04-05' })
    pay('paid', s, 5000, { date: '2026-04-20' })
    pay('received', b, 7000, { date: '2026-04-11' })

    const rows = reports.partyActivity(db)
    expect(rows.map((r) => r.partyId)).toEqual([s, b]) // a party with nothing is left out
    expect(rows[0]).toEqual({
      partyId: s,
      purchaseCount: 2,
      purchaseNetMetersCm: 100000 + 99500,
      saleCount: 0,
      saleNetMetersCm: 0,
      receivedCount: 0,
      lastReceivedDate: null,
      paidCount: 2,
      lastPaidDate: '2026-04-20',
      investorPaymentCount: 0,
      profitCount: 0,
      investmentCount: 0,
      brokerPaidCount: 0,
      lastBrokerPaidDate: null,
      allPaymentCount: 2,
      lastPaymentDate: '2026-04-20',
      purchaseAwaitingCount: 0,
      purchaseAvgSlipDays: null,
      saleAwaitingCount: 0,
      saleAvgSlipDays: null
    })
    expect(rows[1]).toMatchObject({
      purchaseCount: 1,
      saleCount: 1,
      saleNetMetersCm: 100000,
      receivedCount: 1,
      lastReceivedDate: '2026-04-11',
      paidCount: 0,
      lastPaidDate: null
    })
  })
})
