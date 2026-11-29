import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { configure, migrate, MIGRATIONS, SCHEMA_VERSION } from '../src/main/db/migrate'
import * as records from '../src/main/services/records'
import * as reports from '../src/main/services/reports'
import { listEntries } from '../src/main/db/repos/entries'
import { listQualities } from '../src/main/db/repos/qualities'
import type { TradeEntryInput } from '@shared/types'

let db: Database.Database
let customer: number

const Q1 = '40 40 76 86 90" Cotton 1/4 Auto-Jet'

const sale = (over: Partial<TradeEntryInput> = {}) =>
  records.createEntry(
    db,
    {
      kind: 'sale',
      date: '2026-01-10',
      lotNo: 101,
      po: null,
      partyId: customer,
      qualityId: null,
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

beforeEach(() => {
  db = new Database(':memory:')
  configure(db)
  migrate(db)
  db.exec("DELETE FROM qualities") // these tests start from an empty list; the starter list is tested below
  customer = records.createParty(db, {
    name: 'Shop',
    type: 'customer',
    phone: null,
    address: null,
    ntnGst: null,
    openingBalancePaisa: 0,
    openingSide: 'Dr',
    isActive: true
  }).id
})

describe('saving qualities', () => {
  it('keeps names exactly, including inches mark and fractions', () => {
    const q = records.createQuality(db, { name: Q1 })
    expect(q.name).toBe(Q1)
    expect(listQualities(db).map((x) => x.name)).toEqual([Q1])
  })

  it('tidies extra spaces and refuses duplicates regardless of case or spacing', () => {
    const q = records.createQuality(db, { name: '  40 40   76 86 90" Cotton 1/4 Auto-Jet ' })
    expect(q.name).toBe(Q1)
    expect(() => records.createQuality(db, { name: '40 40 76 86 90" COTTON 1/4 auto-jet' })).toThrow(/already exists/)
  })

  it('rejects an empty name', () => {
    expect(() => records.createQuality(db, { name: '   ' })).toThrow(/required/)
  })

  it('re-adding a hidden quality brings it back instead of duplicating', () => {
    const q = records.createQuality(db, { name: Q1 })
    records.updateQuality(db, q.id, { name: Q1, isActive: false })
    const again = records.createQuality(db, { name: Q1 })
    expect(again.id).toBe(q.id)
    expect(again.isActive).toBe(true)
  })
})

describe('qualities on entries', () => {
  it('saves the quality on a sale and shows its name', () => {
    const q = records.createQuality(db, { name: Q1 })
    const e = sale({ qualityId: q.id })
    expect(e.qualityId).toBe(q.id)
    expect(e.qualityName).toBe(Q1)
  })

  it('quality is required on new purchases and sales', () => {
    expect(() => sale()).toThrow(/Select a quality/)
    expect(() => sale({ qualityId: 999 })).toThrow(/Select a quality from the list/)
  })

  it('an old entry saved before qualities existed must get a quality when edited', () => {
    const q = records.createQuality(db, { name: Q1 })
    const e = sale({ qualityId: q.id })
    db.prepare('UPDATE trade_entries SET quality_id = NULL WHERE id = ?').run(e.id) // simulate a pre-v2 entry
    const { id, partyName: _p, qualityName: _q, netMetersCm: _n, amountExGstPaisa: _a, gstAmountPaisa: _g,
      amountIncGstPaisa: _i, createdAt: _c, updatedAt: _u, ...input } = e
    expect(() => records.updateEntry(db, id, { ...input, qualityId: null })).toThrow(/Select a quality/)
    expect(records.updateEntry(db, id, { ...input, qualityId: q.id }).qualityName).toBe(Q1)
  })

  it('renaming a quality updates every entry that uses it', () => {
    const q = records.createQuality(db, { name: 'Cotton 1/4' })
    sale({ qualityId: q.id })
    records.updateQuality(db, q.id, { name: Q1, isActive: true })
    expect(listEntries(db, { kind: 'sale' })[0]!.qualityName).toBe(Q1)
  })

  it('cannot delete a quality in use; can delete an unused one', () => {
    const used = records.createQuality(db, { name: Q1 })
    const unused = records.createQuality(db, { name: 'Lawn 60x60' })
    sale({ qualityId: used.id })
    expect(() => records.deleteQuality(db, used.id)).toThrow(/used on 1 entry/)
    records.deleteQuality(db, unused.id)
    expect(listQualities(db, { includeInactive: true }).map((x) => x.name)).toEqual([Q1])
  })

  it('an inactive quality cannot be picked for a new entry, but old entries keep it', () => {
    const q = records.createQuality(db, { name: Q1 })
    const e = sale({ qualityId: q.id })
    records.updateQuality(db, q.id, { name: Q1, isActive: false })
    expect(() => sale({ qualityId: q.id })).toThrow(/inactive/)
    const { id, partyName: _p, qualityName: _q, netMetersCm: _n, amountExGstPaisa: _a, gstAmountPaisa: _g,
      amountIncGstPaisa: _i, createdAt: _c, updatedAt: _u, ...input } = e
    expect(records.updateEntry(db, id, { ...input, metersCm: 90000 }).qualityName).toBe(Q1)
  })

  it('register filters by quality; ledger rows carry the quality', () => {
    const a = records.createQuality(db, { name: Q1 })
    const b = records.createQuality(db, { name: 'Lawn 60x60' })
    sale({ qualityId: a.id })
    sale({ qualityId: b.id, lotNo: 102 })
    expect(listEntries(db, { kind: 'sale', qualityId: b.id }).map((e) => e.lotNo)).toEqual([102])
    const ledger = reports.partyLedger(db, customer, '2026-01-01', '2026-01-31')
    expect(ledger.rows.map((r) => r.quality)).toEqual([Q1, 'Lawn 60x60'])
  })
})

describe('party ledger quality filter', () => {
  it('lists only that quality, without payments or opening balance; unfiltered ledger is unchanged', () => {
    db.prepare('UPDATE parties SET opening_balance_paisa = 50000 WHERE id = ?').run(customer)
    const a = records.createQuality(db, { name: Q1 })
    const b = records.createQuality(db, { name: 'Lawn 60x60' })
    sale({ qualityId: a.id, date: '2026-01-05' }) // Rs 100,000
    sale({ qualityId: b.id, date: '2026-01-06', metersCm: 50000 }) // Rs 50,000
    sale({ qualityId: a.id, date: '2026-01-07', metersCm: 20000 }) // Rs 20,000
    records.createPayment(db, { direction: 'received', date: '2026-01-08', partyId: customer, amountPaisa: 3000000,
      mode: 'cash', reference: null, againstLotNo: null, remarks: null }, null)

    const full = reports.partyLedger(db, customer, '2026-01-01', '2026-01-31')
    expect(full.qualityName).toBeNull()
    expect(full.rows.map((r) => r.type)).toEqual(['Sale', 'Sale', 'Sale', 'Payment'])
    expect(full.openingPaisa).toBe(50000)
    expect(full.closingPaisa).toBe(50000 + 17000000 - 3000000)

    const onlyA = reports.partyLedger(db, customer, '2026-01-01', '2026-01-31', a.id)
    expect(onlyA.qualityName).toBe(Q1)
    expect(onlyA.rows.map((r) => r.quality)).toEqual([Q1, Q1])
    expect(onlyA.rows.some((r) => r.type === 'Payment')).toBe(false)
    expect(onlyA.openingPaisa).toBe(0)
    expect(onlyA.totals.metersCm).toBe(120000)
    expect(onlyA.totals.debitPaisa).toBe(12000000)

    expect(() => reports.partyLedger(db, customer, '2026-01-01', '2026-01-31', 999)).toThrow(/Quality not found/)
  })
})

describe('outstanding summary quality filter', () => {
  it('gives per-party billing in that quality up to the date; unfiltered summary unchanged', () => {
    const a = records.createQuality(db, { name: Q1 })
    const b = records.createQuality(db, { name: 'Lawn 60x60' })
    sale({ qualityId: a.id, date: '2026-01-05' }) // 1000 m, Rs 100,000
    sale({ qualityId: a.id, date: '2026-01-06', metersCm: 20000, gstApplicable: true, gstRateBp: 500 }) // 200 m, 20,000 + 1,000
    sale({ qualityId: b.id, date: '2026-01-07', metersCm: 50000 })
    sale({ qualityId: a.id, date: '2026-03-01' }) // after asOf
    records.createPayment(db, { direction: 'received', date: '2026-01-08', partyId: customer, amountPaisa: 3000000,
      mode: 'cash', reference: null, againstLotNo: null, remarks: null }, null)

    const full = reports.outstanding(db, '2026-02-01')
    expect(full.qualityName).toBeNull()
    expect(full.qualityRows).toEqual([])
    expect(full.rows.find((r) => r.partyId === customer)!.balancePaisa).toBe(17100000 - 3000000)

    const onlyA = reports.outstanding(db, '2026-02-01', a.id)
    expect(onlyA.qualityName).toBe(Q1)
    expect(onlyA.rows).toEqual([])
    expect(onlyA.qualityRows).toHaveLength(1)
    expect(onlyA.qualityRows[0]).toMatchObject({
      partyId: customer,
      salesNetMetersCm: 120000,
      salesExGstPaisa: 12000000,
      salesPaisa: 12100000,
      purchasesPaisa: 0
    })
    expect(reports.outstanding(db, '2026-02-01', records.createQuality(db, { name: 'Unused' }).id).qualityRows).toEqual([])
    expect(() => reports.outstanding(db, '2026-02-01', 999)).toThrow(/Quality not found/)
  })
})

describe('lot report quality filter', () => {
  it('narrows purchases and sales of a lot to one quality; payments stay lot-wide', () => {
    const a = records.createQuality(db, { name: Q1 })
    const b = records.createQuality(db, { name: 'Lawn 60x60' })
    const mill = records.createParty(db, {
      name: 'Mill',
      type: 'supplier',
      phone: null,
      address: null,
      ntnGst: null,
      openingBalancePaisa: 0,
      openingSide: 'Cr',
      isActive: true
    }).id
    records.createEntry(db, { kind: 'purchase', date: '2026-01-01', lotNo: 300, po: null, partyId: mill, qualityId: a.id,
      metersCm: 100000, lShortCm: 0, rejectionCm: 0, ratePaisa: 10000, gstApplicable: false, gstRateBp: 0, remarks: null }, null)
    sale({ lotNo: 300, qualityId: a.id })
    sale({ lotNo: 300, qualityId: b.id })
    sale({ lotNo: 301, qualityId: a.id })
    records.createPayment(db, { direction: 'received', date: '2026-01-11', partyId: customer, amountPaisa: 500,
      mode: 'cash', reference: null, againstLotNo: 300, remarks: null }, null)

    const all = reports.lotReport(db, 300)
    expect(all.qualityName).toBeNull()
    expect([all.purchases.length, all.sales.length, all.payments.length]).toEqual([1, 2, 1])

    const onlyA = reports.lotReport(db, 300, a.id)
    expect(onlyA.qualityName).toBe(Q1)
    expect([onlyA.purchases.length, onlyA.sales.length, onlyA.payments.length]).toEqual([1, 1, 1])
    expect(onlyA.sales.every((e) => e.qualityId === a.id)).toBe(true)

    const onlyB = reports.lotReport(db, 300, b.id)
    expect([onlyB.purchases.length, onlyB.sales.length]).toEqual([0, 1])

    expect(() => reports.lotReport(db, 300, 999)).toThrow(/Quality not found/)
  })
})

describe('upgrading an existing v1 database', () => {
  it('keeps old entries (with no quality) when the qualities migration runs', () => {
    const old = new Database(':memory:')
    configure(old)
    old.exec(MIGRATIONS[0]!)
    old.pragma('user_version = 1')
    old.exec(`INSERT INTO parties (name, type) VALUES ('Shop', 'customer');
      INSERT INTO trade_entries (kind,date,lot_no,party_id,meters_cm,net_meters_cm,rate_paisa,amount_ex_gst_paisa,amount_inc_gst_paisa)
      VALUES ('sale','2026-01-01',5,1,1000,1000,100,1000,1000);`)
    migrate(old)
    expect(old.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)
    const [e] = listEntries(old, { kind: 'sale' })
    expect(e!.lotNo).toBe(5)
    expect(e!.qualityName).toBeNull()
  })
})

describe('starter qualities (from data/Grey_Cloth_Qualities.xlsx)', () => {
  const fresh = (): Database.Database => {
    const d = new Database(':memory:')
    configure(d)
    migrate(d)
    return d
  }

  it('a new database already has the full list, all active', () => {
    const d = fresh()
    const list = listQualities(d)
    expect(list).toHaveLength(2179)
    expect(list.every((q) => q.isActive && q.entryCount === 0)).toBe(true)
    const names = new Set(list.map((q) => q.name))
    expect(names.has('40x40 / 133x72, 48" CVC 1/1 Auto Jet')).toBe(true)
    expect(names.has('100x100 / 92x88, 67" Cotton 1/1 Shuttle')).toBe(true)
  })

  it('starter qualities can be used on entries straight away', () => {
    const d = fresh()
    const q = listQualities(d).find((x) => x.name === '40x40 / 133x72, 48" CVC 1/1 Auto Jet')!
    const shop = records.createParty(d, {
      name: 'Shop', type: 'customer', phone: null, address: null, ntnGst: null,
      openingBalancePaisa: 0, openingSide: 'Dr', isActive: true
    }).id
    const e = records.createEntry(d, {
      kind: 'sale', date: '2026-01-10', lotNo: 1, po: null, partyId: shop, qualityId: q.id,
      metersCm: 1000, lShortCm: 0, rejectionCm: 0, ratePaisa: 100, gstApplicable: false, gstRateBp: 0, remarks: null
    }, null)
    expect(e.qualityName).toBe(q.name)
  })

  it('upgrading a database keeps existing qualities and does not duplicate them', () => {
    const d = new Database(':memory:')
    configure(d)
    d.exec(MIGRATIONS[0]!)
    d.exec(MIGRATIONS[1]!)
    d.pragma('user_version = 2')
    // the user had already saved one of the starter qualities, in different letter case, plus their own
    d.exec(`INSERT INTO qualities (name) VALUES ('40X40 / 133X72, 48" cvc 1/1 auto jet'), ('My Own Quality')`)
    migrate(d)
    const list = listQualities(d)
    expect(list).toHaveLength(2179 + 1)
    expect(list.some((q) => q.name === '40X40 / 133X72, 48" cvc 1/1 auto jet')).toBe(true) // kept as the user typed it
    expect(list.some((q) => q.name === 'My Own Quality')).toBe(true)
    migrate(d) // running again changes nothing
    expect(listQualities(d)).toHaveLength(2180)
  })
})
