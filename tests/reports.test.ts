/**
 * Ledger and report queries against a real (in-memory) SQLite database
 * with the production schema.
 */
import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { configure, migrate, SCHEMA_VERSION } from '../src/main/db/migrate'
import * as records from '../src/main/services/records'
import * as reports from '../src/main/services/reports'
import { getSettings, saveSettings } from '../src/main/db/repos/settings'
import { listEntries } from '../src/main/db/repos/entries'
import type { PartyInput, TradeEntryInput } from '@shared/types'

let db: Database.Database
let defaultQuality: number

const party = (name: string, type: PartyInput['type'], opening = 0, side: 'Dr' | 'Cr' = 'Dr'): number =>
  records.createParty(db, {
    name,
    type,
    phone: null,
    address: null,
    ntnGst: null,
    openingBalancePaisa: opening,
    openingSide: side,
    isActive: true
  }).id

const entry = (kind: 'sale' | 'purchase', partyId: number, date: string, over: Partial<TradeEntryInput> = {}) =>
  records.createEntry(
    db,
    {
      kind,
      date,
      lotNo: 101,
      po: null,
      partyId,
      qualityId: defaultQuality,
      metersCm: 100000, // 1000 m
      lShortCm: 0,
      rejectionCm: 0,
      ratePaisa: 10000, // Rs 100
      gstApplicable: false,
      gstRateBp: 0,
      remarks: null,
      ...over
    },
    null
  )

const pay = (direction: 'received' | 'paid', partyId: number, date: string, amountPaisa: number) =>
  records.createPayment(
    db,
    { direction, date, partyId, amountPaisa, mode: 'cash', reference: null, againstLotNo: null, remarks: null },
    null
  )

beforeEach(() => {
  db = new Database(':memory:')
  configure(db)
  migrate(db)
  defaultQuality = records.createQuality(db, { name: "40 40 76 86 90\" Cotton 1/4 Auto-Jet" }).id
})

describe('schema', () => {
  it('migrates to the latest version and enforces net meters / GST consistency', () => {
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)
    const c = party('C', 'customer')
    expect(() =>
      db
        .prepare(
          `INSERT INTO trade_entries (kind,date,lot_no,party_id,meters_cm,net_meters_cm,rate_paisa,amount_ex_gst_paisa,amount_inc_gst_paisa)
           VALUES ('sale','2026-01-01',1,?,1000,999,100,100,100)`
        )
        .run(c)
    ).toThrow(/CHECK/)
  })
})

describe('records', () => {
  it('recomputes totals on save (screen values are not trusted)', () => {
    const c = party('Customer A', 'customer')
    const e = entry('sale', c, '2026-01-01', {
      lShortCm: 1250,
      rejectionCm: 750,
      ratePaisa: 14550,
      gstApplicable: true,
      gstRateBp: 500,
      po: 'PO-9'
    })
    expect(e.netMetersCm).toBe(98000)
    expect(e.amountExGstPaisa).toBe(14259000)
    expect(e.gstAmountPaisa).toBe(712950)
    expect(e.amountIncGstPaisa).toBe(14971950)
    expect(e.po).toBe('PO-9')
  })

  it('rejects a sale to a supplier-only party and a purchase from a customer-only party', () => {
    const s = party('Mill', 'supplier')
    const c = party('Shop', 'customer')
    expect(() => entry('sale', s, '2026-01-01')).toThrow(/not set up as a customer/)
    expect(() => entry('purchase', c, '2026-01-01')).toThrow(/not set up as a supplier/)
    expect(() => pay('received', s, '2026-01-01', 100)).toThrow(/not set up as a customer/)
  })

  it('rejects L-Short + Rejection >= Meters', () => {
    const c = party('C', 'customer')
    expect(() => entry('sale', c, '2026-01-01', { lShortCm: 60000, rejectionCm: 40000 })).toThrow(/less than Meters/)
  })

  it('will not delete a party with transactions', () => {
    const c = party('C', 'customer')
    entry('sale', c, '2026-01-01')
    expect(() => records.deleteParty(db, c)).toThrow(/cannot be deleted/)
  })
})

describe('party ledger', () => {
  it('starts from the opening balance, runs Dr/Cr, ends at the closing balance', () => {
    const c = party('Customer A', 'customer', 500000, 'Dr') // Rs 5,000 Dr
    entry('sale', c, '2026-01-10') // Rs 100,000
    pay('received', c, '2026-01-15', 4000000) // Rs 40,000
    entry('sale', c, '2026-01-20', { metersCm: 50000 }) // Rs 50,000

    const r = reports.partyLedger(db, c, '2026-01-01', '2026-01-31')
    expect(r.openingPaisa).toBe(500000)
    expect(r.rows.map((x) => [x.type, x.debitPaisa, x.creditPaisa, x.balancePaisa])).toEqual([
      ['Sale', 10000000, 0, 10500000],
      ['Payment', 0, 4000000, 6500000],
      ['Sale', 5000000, 0, 11500000]
    ])
    expect(r.closingPaisa).toBe(11500000)
    expect(r.totals.debitPaisa).toBe(15000000)
    expect(r.totals.creditPaisa).toBe(4000000)
  })

  it('brings everything before the From date into the opening line', () => {
    const c = party('Customer B', 'customer', 100000, 'Cr') // Rs 1,000 Cr (advance)
    entry('sale', c, '2025-12-15') // +100,000
    pay('received', c, '2025-12-20', 3000000) // −30,000
    entry('sale', c, '2026-01-05') // +100,000 (in range)

    const r = reports.partyLedger(db, c, '2026-01-01', '2026-01-31')
    expect(r.openingPaisa).toBe(-100000 + 10000000 - 3000000)
    expect(r.rows).toHaveLength(1)
    expect(r.closingPaisa).toBe(r.openingPaisa + 10000000)
  })

  it('opening of a later range equals closing of the earlier range', () => {
    const c = party('Customer C', 'customer', 0)
    entry('sale', c, '2026-01-10')
    pay('received', c, '2026-01-31', 2500000)
    entry('sale', c, '2026-02-01')
    const jan = reports.partyLedger(db, c, '2026-01-01', '2026-01-31')
    const feb = reports.partyLedger(db, c, '2026-02-01', '2026-02-28')
    expect(feb.openingPaisa).toBe(jan.closingPaisa)
  })

  it('supplier ledger: purchases credit, payments paid debit', () => {
    const s = party('Mill', 'supplier', 0)
    entry('purchase', s, '2026-01-02', { gstApplicable: true, gstRateBp: 500 }) // 100,000 + 5,000
    pay('paid', s, '2026-01-03', 5000000)
    const r = reports.partyLedger(db, s, '2026-01-01', '2026-01-31')
    expect(r.rows.map((x) => x.balancePaisa)).toEqual([-10500000, -5500000])
    expect(r.rows[1]!.paymentInfo).toBe('Cash')
  })

  it('same-date rows: sales before payments', () => {
    const c = party('Same Day', 'customer', 0)
    pay('received', c, '2026-01-05', 100)
    entry('sale', c, '2026-01-05')
    const r = reports.partyLedger(db, c, '2026-01-01', '2026-01-31')
    expect(r.rows.map((x) => x.type)).toEqual(['Sale', 'Payment'])
  })

  it('rejects a reversed date range', () => {
    const c = party('X', 'customer')
    expect(() => reports.partyLedger(db, c, '2026-02-01', '2026-01-01')).toThrow()
  })
})

describe('GST rate changes in Settings', () => {
  it('apply to new entries only; saved entries and balances do not change', () => {
    const c = party('GST Cust', 'customer')
    saveSettings(db, { ...getSettings(db), defaultGstBp: 500 })
    const old = entry('sale', c, '2026-01-01', { gstApplicable: true, gstRateBp: getSettings(db).defaultGstBp })
    const before = reports.partyLedger(db, c, '2026-01-01', '2026-12-31').closingPaisa

    saveSettings(db, { ...getSettings(db), defaultGstBp: 1800 })
    const fresh = entry('sale', c, '2026-02-01', { gstApplicable: true, gstRateBp: getSettings(db).defaultGstBp })
    const overridden = entry('sale', c, '2026-03-01', { gstApplicable: true, gstRateBp: 1200 })

    const list = listEntries(db, { kind: 'sale', partyId: c })
    const byId = (id: number) => list.find((e) => e.id === id)!
    expect(byId(old.id).gstRateBp).toBe(500)
    expect(byId(old.id).gstAmountPaisa).toBe(500000) // Rs 100,000 × 5%
    expect(byId(fresh.id).gstRateBp).toBe(1800)
    expect(byId(fresh.id).gstAmountPaisa).toBe(1800000)
    expect(byId(overridden.id).gstRateBp).toBe(1200)
    expect(reports.partyLedger(db, c, '2026-01-01', '2026-01-31').closingPaisa).toBe(before)
  })
})

describe('outstanding summary', () => {
  it('computes balances as of a date, receivable (Dr) and payable (Cr)', () => {
    const c = party('Cust', 'customer', 100000, 'Dr')
    const s = party('Supp', 'supplier', 0)
    const b = party('Both', 'both', 0)
    entry('sale', c, '2026-01-01')
    pay('received', c, '2026-01-02', 2000000)
    entry('sale', c, '2026-03-01') // after asOf
    entry('purchase', s, '2026-01-01')
    entry('sale', b, '2026-01-01')
    entry('purchase', b, '2026-01-02', { metersCm: 150000 })

    const rows = reports.outstanding(db, '2026-02-01').rows
    const by = (n: string) => rows.find((r) => r.name === n)!
    expect(by('Cust').balancePaisa).toBe(100000 + 10000000 - 2000000)
    expect(by('Supp').balancePaisa).toBe(-10000000)
    expect(by('Both').balancePaisa).toBe(10000000 - 15000000)
  })
})

describe('lot report', () => {
  it('collects purchase, sales and payments for a lot', () => {
    const s = party('Mill', 'supplier')
    const c = party('Shop', 'customer')
    entry('purchase', s, '2026-01-01', { lotNo: 77 })
    entry('sale', c, '2026-01-05', { lotNo: 77, metersCm: 40000 })
    entry('sale', c, '2026-01-06', { lotNo: 77, metersCm: 50000 })
    entry('sale', c, '2026-01-06', { lotNo: 78 })
    records.createPayment(
      db,
      { direction: 'received', date: '2026-01-07', partyId: c, amountPaisa: 100, mode: 'bank', reference: 'TT1', againstLotNo: 77, remarks: null },
      null
    )
    const r = reports.lotReport(db, 77)
    expect(r.purchases).toHaveLength(1)
    expect(r.sales).toHaveLength(2)
    expect(r.payments).toHaveLength(1)
  })
})
