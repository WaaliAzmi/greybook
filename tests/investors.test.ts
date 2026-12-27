/**
 * Investors (a party type with shares in purchases) and the optional Lot No.,
 * against a real in-memory SQLite database with the production schema.
 */
import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { accountFor, partyInput, type TestType } from './partyInput'
import { configure, migrate, MIGRATIONS, SCHEMA_VERSION } from '../src/main/db/migrate'
import * as records from '../src/main/services/records'
import * as reports from '../src/main/services/reports'
import { listEntries, getEntry } from '../src/main/db/repos/entries'
import { listParties } from '../src/main/db/repos/parties'
import type { InvestorShareInput, PartyInput, TradeEntryInput } from '@shared/types'

let db: Database.Database
let quality: number

const party = (name: string, type: TestType, opening = 0, side: 'Dr' | 'Cr' = 'Dr'): number =>
  records.createParty(db, partyInput(name, type, opening, side)).id

/** 1000 m at Rs 100 = Rs 100,000 (10,000,000 paisa), no GST, unless overridden */
const input = (kind: 'sale' | 'purchase', partyId: number, over: Partial<TradeEntryInput> = {}): TradeEntryInput => ({
  kind,
  date: '2026-03-10',
  lotNo: 101,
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
})
const purchase = (supplier: number, over: Partial<TradeEntryInput> = {}) =>
  records.createEntry(db, input('purchase', supplier, over), null)
const shares = (...list: [number, number][]): InvestorShareInput[] =>
  list.map(([investorId, shareBp]) => ({ investorId, shareBp }))
const pay = (direction: 'received' | 'paid', partyId: number, date: string, amountPaisa: number) =>
  records.createPayment(
    db,
    { direction, account: accountFor(db, partyId), date, partyId, amountPaisa, mode: 'bank', reference: null, againstLotNo: null, remarks: null },
    null
  )

beforeEach(() => {
  db = new Database(':memory:')
  configure(db)
  migrate(db)
  quality = records.createQuality(db, { name: '40 40 76 86 90" Cotton 1/4 Auto-Jet' }).id
})

describe('upgrading an existing database to schema 4', () => {
  it('keeps every party, entry and payment, then allows investors and entries without a lot', () => {
    const old = new Database(':memory:')
    old.exec(MIGRATIONS[0]!)
    old.exec(MIGRATIONS[1]!)
    old.pragma('user_version = 2')
    old.exec(`INSERT INTO parties (id, name, type, opening_balance_paisa, opening_side) VALUES (7, 'Ali Traders', 'supplier', 5000, 'Cr')`)
    old.exec(`INSERT INTO qualities (id, name) VALUES (3, 'Q')`)
    old.exec(
      `INSERT INTO trade_entries (id, kind, date, lot_no, party_id, quality_id, meters_cm, net_meters_cm, rate_paisa,
         amount_ex_gst_paisa, amount_inc_gst_paisa, remarks)
       VALUES (42, 'purchase', '2026-01-05', 55, 7, 3, 1000, 1000, 100, 1000, 1000, 'kept')`
    )
    old.exec(`INSERT INTO payments (id, direction, date, party_id, amount_paisa, mode) VALUES (9, 'paid', '2026-01-06', 7, 500, 'cash')`)

    configure(old)
    migrate(old)
    expect(old.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)
    expect(old.pragma('foreign_keys', { simple: true })).toBe(1)
    const e = getEntry(old, 42)!
    expect(e).toMatchObject({ lotNo: 55, partyId: 7, qualityId: 3, remarks: 'kept', partyName: 'Ali Traders', investors: [] })
    // schema 6 keeps the opening on the supplier account
    expect(old.prepare('SELECT account, amount_paisa, side FROM party_openings WHERE party_id = 7').get()).toEqual({
      account: 'supplier',
      amount_paisa: 5000,
      side: 'Cr'
    })
    expect(old.prepare('SELECT party_id FROM payments WHERE id = 9').get()).toEqual({ party_id: 7 })

    // new rules hold, and foreign keys still point at the rebuilt tables
    old.exec(`INSERT INTO parties (name, is_investor) VALUES ('Investor A', 1)`)
    old.exec(`UPDATE trade_entries SET lot_no = NULL WHERE id = 42`)
    expect(() => old.exec(`DELETE FROM parties WHERE id = 7`)).toThrow(/FOREIGN KEY/)
    expect(() =>
      old.exec(
        `INSERT INTO trade_entries (kind, date, original_slip_date, party_id, meters_cm, net_meters_cm, rate_paisa, amount_ex_gst_paisa, amount_inc_gst_paisa)
         VALUES ('sale', '2026-01-07', '2026-01-07', 999, 1, 1, 1, 1, 1)`
      )
    ).toThrow(/FOREIGN KEY/)
    const indexes = (old.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'trade_entries'`).all() as { name: string }[]).map((r) => r.name)
    expect(indexes).toEqual(expect.arrayContaining(['ix_trade_party_date', 'ix_trade_kind_date', 'ix_trade_lot', 'ix_trade_quality']))
  })
})

describe('optional Lot No.', () => {
  it('saves purchases and sales without a lot, finds them, and takes the lot later', () => {
    const s = party('Supplier', 'supplier')
    const c = party('Customer', 'customer')
    const p = purchase(s, { lotNo: null })
    records.createEntry(db, input('sale', c, { lotNo: null }), null)
    purchase(s, { lotNo: 7 })
    expect(p.lotNo).toBeNull()
    expect(listEntries(db, { kind: 'purchase', noLot: true }).map((e) => e.id)).toEqual([p.id])
    expect(listEntries(db, { kind: 'sale', noLot: true })).toHaveLength(1)

    const updated = records.updateEntry(db, p.id, input('purchase', s, { lotNo: 88 }))
    expect(updated.lotNo).toBe(88)
    expect(listEntries(db, { kind: 'purchase', noLot: true })).toHaveLength(0)
    expect(reports.lotReport(db, 88).purchases.map((e) => e.id)).toEqual([p.id])
  })

  it('still rejects a lot that is not a positive whole number', () => {
    const s = party('Supplier', 'supplier')
    expect(() => purchase(s, { lotNo: 0 })).toThrow(/positive/)
    expect(() => purchase(s, { lotNo: 1.5 })).toThrow(/whole number/)
  })
})

describe('investor parties', () => {
  it('lists each type on its own; a party with two types is in both lists', () => {
    party('Supplier', 'supplier')
    party('Both', 'both')
    const i = party('Investor A', 'investor')
    const si = records.createParty(db, { ...partyInput('Mill & Investor', 'supplier'), types: ['supplier', 'investor'] }).id
    expect(listParties(db, { usage: 'investor' }).map((p) => p.id)).toEqual([i, si])
    expect(listParties(db, { usage: 'supplier' }).map((p) => p.name)).toEqual(['Both', 'Mill & Investor', 'Supplier'])
  })

  it('an investor-only party cannot be the supplier or customer of an entry', () => {
    const i = party('Investor A', 'investor')
    expect(() => purchase(i)).toThrow(/not set up as a supplier/)
    expect(() => records.createEntry(db, input('sale', i), null)).toThrow(/not set up as a customer/)
  })

  it('takes payments both ways: capital received is Cr, paying back is Dr', () => {
    const i = party('Investor A', 'investor', 100000, 'Cr')
    pay('received', i, '2026-03-01', 5000000)
    pay('paid', i, '2026-03-20', 1000000)
    const ledger = reports.partyLedger(db, i, '2026-03-01', '2026-03-31')
    expect(ledger.openingPaisa).toBe(-100000)
    expect(ledger.closingPaisa).toBe(-100000 - 5000000 + 1000000)
    const row = reports.outstanding(db, '2026-03-31').rows.find((r) => r.partyId === i)!
    expect(row).toMatchObject({ types: ['investor'], investorReceivedPaisa: 5000000, investorPaidPaisa: 1000000, balancePaisa: -4100000 })
    expect(row.balances).toEqual({ supplier: 0, customer: 0, investor: -4100000, other: 0 })
  })

  it('guards type changes and deletion', () => {
    const s = party('Supplier', 'supplier')
    const i = party('Investor A', 'investor')
    const fresh = party('Fresh', 'customer')
    const as = (name: string, types: PartyInput['types']): PartyInput => ({ ...partyInput(name, 'supplier'), types })
    purchase(s)
    // a supplier with purchases can become an investor too, but can't stop being a supplier
    expect(records.updateParty(db, s, as('Supplier', ['supplier', 'investor'])).types).toEqual(['supplier', 'investor'])
    expect(() => records.updateParty(db, s, as('Supplier', ['investor']))).toThrow(/must stay a Supplier/)
    expect(records.updateParty(db, fresh, as('Fresh', ['investor'])).types).toEqual(['investor'])
    // a broker only on its own
    expect(() => records.updateParty(db, fresh, as('Fresh', ['investor', 'broker']))).toThrow(/broker cannot also be/)

    pay('received', i, '2026-03-01', 100)
    expect(() => records.updateParty(db, i, as('Investor A', ['customer']))).toThrow(/must stay an Investor/)
    expect(() => records.deleteParty(db, i)).toThrow(/cannot be deleted/)
  })
})

describe("investors' shares in purchases", () => {
  it('saves investors with a purchase and works out each amount from the total with GST', () => {
    const s = party('Supplier', 'supplier')
    const a = party('Investor A', 'investor')
    const b = party('Investor B', 'investor')
    // Rs 100,000 + 18% GST = Rs 118,000
    const p = purchase(s, { gstApplicable: true, gstRateBp: 1800, investors: shares([a, 6000], [b, 2550]) })
    expect(p.amountIncGstPaisa).toBe(11800000)
    expect(p.investors).toEqual([
      { investorId: a, investorName: 'Investor A', shareBp: 6000, amountPaisa: 7080000 },
      { investorId: b, investorName: 'Investor B', shareBp: 2550, amountPaisa: 3009000 }
    ])
    expect(listEntries(db, { kind: 'purchase' })[0]!.investors).toHaveLength(2)
  })

  it('rejects shares over 100%, the same investor twice, non-investors and investors on sales', () => {
    const s = party('Supplier', 'supplier')
    const c = party('Customer', 'customer')
    const a = party('Investor A', 'investor')
    const b = party('Investor B', 'investor')
    expect(() => purchase(s, { investors: shares([a, 6000], [b, 4001]) })).toThrow(/more than 100%/)
    expect(() => purchase(s, { investors: shares([a, 3000], [a, 3000]) })).toThrow(/only once/)
    expect(() => purchase(s, { investors: shares([c, 3000]) })).toThrow(/not set up as an investor/)
    expect(() => purchase(s, { investors: shares([a, 0]) })).toThrow(/greater than 0/)
    expect(() => records.createEntry(db, input('sale', c, { investors: shares([a, 1000]) }), null)).toThrow(/purchases only/)
    expect(listEntries(db, { kind: 'purchase' })).toHaveLength(0)
  })

  it('keeps investors when an update leaves them out, and replaces them when given', () => {
    const s = party('Supplier', 'supplier')
    const a = party('Investor A', 'investor')
    const b = party('Investor B', 'investor')
    const p = purchase(s, { investors: shares([a, 5000]) })
    expect(records.updateEntry(db, p.id, input('purchase', s, { ratePaisa: 20000 })).investors).toMatchObject([
      { investorId: a, shareBp: 5000, amountPaisa: 10000000 }
    ])
    expect(records.updateEntry(db, p.id, input('purchase', s, { investors: shares([b, 2500]) })).investors).toMatchObject([
      { investorId: b, shareBp: 2500 }
    ])
    expect(records.updateEntry(db, p.id, input('purchase', s, { investors: [] })).investors).toEqual([])
  })

  it('attaches purchases separately, changes a share, and keeps each purchase within 100%', () => {
    const s = party('Supplier', 'supplier')
    const c = party('Customer', 'customer')
    const a = party('Investor A', 'investor')
    const b = party('Investor B', 'investor')
    const p1 = purchase(s, { investors: shares([b, 7000]) })
    const p2 = purchase(s, { lotNo: null })
    const sale = records.createEntry(db, input('sale', c), null)

    expect(() => records.attachInvestments(db, { investorId: a, items: [{ entryId: p1.id, shareBp: 3001 }] })).toThrow(
      /Only 30% of Lot 101/
    )
    records.attachInvestments(db, {
      investorId: a,
      items: [
        { entryId: p1.id, shareBp: 3000 },
        { entryId: p2.id, shareBp: 10000 }
      ]
    })
    expect(listEntries(db, { kind: 'purchase', investorId: a }).map((e) => e.id)).toEqual([p1.id, p2.id])
    expect(listEntries(db, { kind: 'purchase', unfunded: true })).toHaveLength(0)

    // ticking a purchase the investor already has changes the share
    records.attachInvestments(db, { investorId: a, items: [{ entryId: p1.id, shareBp: 1000 }] })
    expect(getEntry(db, p1.id)!.investors.find((i) => i.investorId === a)!.shareBp).toBe(1000)
    expect(listEntries(db, { kind: 'purchase', unfunded: true }).map((e) => e.id)).toEqual([p1.id])

    expect(() => records.attachInvestments(db, { investorId: a, items: [{ entryId: sale.id, shareBp: 1000 }] })).toThrow(
      /only be attached to purchases/
    )
    expect(() => records.attachInvestments(db, { investorId: s, items: [{ entryId: p1.id, shareBp: 1000 }] })).toThrow(
      /Select an investor/
    )
    // all-or-nothing: one bad item leaves the others unchanged
    expect(() =>
      records.attachInvestments(db, {
        investorId: a,
        items: [
          { entryId: p1.id, shareBp: 2000 },
          { entryId: 99999, shareBp: 1000 }
        ]
      })
    ).toThrow(/not found/)
    expect(getEntry(db, p1.id)!.investors.find((i) => i.investorId === a)!.shareBp).toBe(1000)

    records.detachInvestment(db, { investorId: a, entryId: p2.id })
    expect(getEntry(db, p2.id)!.investors).toEqual([])
    expect(() => records.detachInvestment(db, { investorId: a, entryId: p2.id })).toThrow(/not attached/)
  })

  it('an inactive investor keeps existing shares but cannot take new purchases', () => {
    const s = party('Supplier', 'supplier')
    const a = party('Investor A', 'investor')
    const p1 = purchase(s, { investors: shares([a, 5000]) })
    const p2 = purchase(s)
    records.updateParty(db, a, partyInput('Investor A', 'investor', 0, 'Cr', { isActive: false }))
    expect(records.updateEntry(db, p1.id, input('purchase', s, { investors: shares([a, 4000]) })).investors[0]!.shareBp).toBe(4000)
    expect(() => records.attachInvestments(db, { investorId: a, items: [{ entryId: p2.id, shareBp: 1000 }] })).toThrow(/inactive/)
    expect(() => purchase(s, { investors: shares([a, 1000]) })).toThrow(/inactive/)
  })

  it('deleting a purchase removes its shares; the investor stays', () => {
    const s = party('Supplier', 'supplier')
    const a = party('Investor A', 'investor')
    const p = purchase(s, { investors: shares([a, 5000]) })
    records.deleteEntry(db, p.id)
    expect(db.prepare('SELECT COUNT(*) AS n FROM purchase_investors').get()).toEqual({ n: 0 })
    expect(reports.investorReport(db, a, undefined, '2026-12-31').purchases).toEqual([])
  })
})

describe('investor statement', () => {
  it('lists funded purchases in the period and the account with opening, capital and returns', () => {
    const s = party('Supplier', 'supplier')
    const a = party('Investor A', 'investor', 200000, 'Cr')
    const b = party('Investor B', 'investor')
    purchase(s, { date: '2026-02-01', investors: shares([a, 2500]) })
    purchase(s, { date: '2026-03-05', lotNo: null, investors: shares([a, 5000], [b, 5000]) })
    purchase(s, { date: '2026-03-06' })
    pay('received', a, '2026-02-10', 3000000)
    pay('received', a, '2026-03-02', 1000000)
    pay('paid', a, '2026-03-25', 400000)

    const r = reports.investorReport(db, a, '2026-03-01', '2026-03-31')
    expect(r.purchases).toMatchObject([
      { date: '2026-03-05', lotNo: null, supplierName: 'Supplier', shareBp: 5000, amountPaisa: 5000000, totalShareBp: 10000 }
    ])
    expect(r.investedPaisa).toBe(5000000)
    expect(r.openingPaisa).toBe(-200000 - 3000000)
    expect(r).toMatchObject({ receivedPaisa: 1000000, paidPaisa: 400000, closingPaisa: -200000 - 3000000 - 1000000 + 400000 })

    const all = reports.investorReport(db, a, undefined, '2026-03-31')
    expect(all.from).toBeNull()
    expect(all.purchases).toHaveLength(2)
    expect(all.investedPaisa).toBe(2500000 + 5000000)
    expect(all.openingPaisa).toBe(-200000)
    expect(all.closingPaisa).toBe(r.closingPaisa)

    expect(() => reports.investorReport(db, s, undefined, '2026-03-31')).toThrow(/Select an investor/)
  })
})
