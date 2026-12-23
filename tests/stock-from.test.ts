/**
 * 1.3.7: a sale's stock is matched to purchases by its "Stock from", its Lot No., the supplier its
 * Remarks name, else the oldest stock of its quality (cloth bought for that customer first).
 */
import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { configure, migrate, MIGRATIONS } from '../src/main/db/migrate'
import * as records from '../src/main/services/records'
import * as statements from '../src/main/services/statements'
import { partyNamedIn, remarkNamesParty } from '@shared/partyMatch'
import { valueStock, type StockMove } from '@shared/statements'
import type { TradeEntryInput } from '@shared/types'
import { partyInput } from './partyInput'

describe('a party named in Remarks, spelt loosely', () => {
  for (const [remark, party] of [
    ['NOOR WEAVING', 'Noor Weving'],
    ['KHAN', 'Tariq Khan Sahab'],
    ['A B W', 'A.B.W'],
    ['AB WEAVING', 'A.B.W'],
    ['A B WEAVING', 'A.B.W'],
    ['SLMAN', 'Salmaan Textile'],
    ['SALEM TEXTAIL', 'Saleem Textile'],
    ['shah ji', 'Zubair Shah'],
    ['REHMT', 'Rehmat Fabrics']
  ]) {
    it(`"${remark}" names ${party}`, () => expect(remarkNamesParty(remark, party)).toBe(true))
  }

  for (const [remark, party] of [
    ['WEAVING', 'Noor Weaving'], // a common word alone names nobody
    ['NOOR', 'Nawaz Weaving'],
    ['A B W', 'A.B.C'],
    ['', 'Noor Weaving'],
    ['ALI', 'Ahmed Mills']
  ]) {
    it(`"${remark}" does not name ${party}`, () => expect(remarkNamesParty(remark, party)).toBe(false))
  }

  it('a remark that could mean two parties names neither', () => {
    expect(partyNamedIn('KHAN', ['Tariq Khan Sahab', 'Noor Weaving'])).toBe('Tariq Khan Sahab')
    expect(partyNamedIn('KHAN', ['Tariq Khan Sahab', 'Imran Khan Weaving'])).toBeNull()
    expect(partyNamedIn('TARIQ KHAN', ['Tariq Khan Sahab', 'Imran Khan Weaving'])).toBeNull()
    expect(partyNamedIn(null, ['Tariq Khan Sahab'])).toBeNull()
  })
})

describe('valueStock: Stock from, Lot No., Remarks, then oldest stock', () => {
  let n = 0
  const buy = (date: string, party: string, quality: string, m: number, rate: number, over: Partial<StockMove> = {}): StockMove => ({
    id: ++n,
    kind: 'purchase',
    date,
    lotNo: null,
    qualityId: null,
    quality,
    partyName: party,
    metersCm: m * 100,
    costPaisa: m * rate * 100,
    ...over
  })
  const sell = (date: string, quality: string, m: number, over: Partial<StockMove> = {}): StockMove => ({
    id: ++n,
    kind: 'sale',
    date,
    lotNo: null,
    qualityId: null,
    quality,
    partyName: 'Demo Traders',
    metersCm: m * 100,
    costPaisa: 0,
    ...over
  })
  /** cost of the stock left */
  const left = (moves: StockMove[]): number => valueStock(moves, '2026-12-31').valuePaisa

  it('without Remarks: the oldest stock of the quality', () => {
    const a = buy('2026-01-01', 'Noor Weaving', 'Q', 100, 100)
    const b = buy('2026-01-02', 'Tariq Khan Sahab', 'Q', 100, 200)
    const v = valueStock([a, b, sell('2026-01-05', 'Q', 100)], '2026-12-31')
    expect(v.valuePaisa).toBe(100 * 200 * 100)
    expect(v.matches).toEqual([])
  })

  it('Remarks naming a supplier take that supplier\'s oldest stock of the quality', () => {
    const a = buy('2026-01-01', 'Noor Weaving', 'Q', 100, 100)
    const b = buy('2026-01-02', 'Tariq Khan Sahab', 'Q', 100, 200)
    const s = sell('2026-01-05', 'Q', 60, { remarks: 'KHAN' })
    const v = valueStock([a, b, s], '2026-12-31')
    expect(v.valuePaisa).toBe(100 * 100 * 100 + 40 * 200 * 100)
    expect(v.matches).toEqual([
      expect.objectContaining({ entryId: s.id, how: 'supplierNamed', supplier: 'Tariq Khan Sahab', metersCm: 6000, purchaseId: null })
    ])
  })

  it('Remarks + the same meters (within 1 m, up to 30 days before) pick that purchase, even under another quality', () => {
    const a = buy('2026-03-01', 'Tariq Khan Sahab', 'Q', 500, 100)
    const b = buy('2026-03-10', 'Tariq Khan Sahab', 'Q other spelling', 260, 300)
    const s = sell('2026-03-12', 'Q', 260.5, { remarks: 'tariq khan' })
    const v = valueStock([a, b, s], '2026-12-31')
    expect(v.matches).toEqual([
      expect.objectContaining({ how: 'sameMeters', purchaseId: b.id, purchaseDate: '2026-03-10', metersCm: 26000 }),
      // the 0.5 m it lacked came from the supplier's oldest stock of the quality
      expect.objectContaining({ how: 'supplierNamed', purchaseId: null, metersCm: 50 })
    ])
    expect(v.valuePaisa).toBe(500 * 100 * 100 - 50 * 100)
    // more than 30 days before: no same-meters match, just the supplier's stock of the quality
    const late = sell('2026-04-20', 'Q', 260, { remarks: 'tariq khan' })
    expect(valueStock([a, b, late], '2026-12-31').matches).toEqual([expect.objectContaining({ how: 'supplierNamed' })])
  })

  it('"Stock from" comes first, whatever the quality, Lot No. or Remarks', () => {
    const a = buy('2026-01-01', 'Noor Weaving', 'Q', 100, 100, { lotNo: 7 })
    const b = buy('2026-01-02', 'Tariq Khan Sahab', 'Other', 100, 300)
    const s = sell('2026-01-05', 'Q', 150, { lotNo: 7, remarks: 'NOOR', stockFromId: b.id })
    const v = valueStock([a, b, s], '2026-12-31')
    // all of b, then 50 m of lot 7
    expect(v.valuePaisa).toBe(50 * 100 * 100)
    expect(v.matches).toEqual([expect.objectContaining({ how: 'stockFrom', purchaseId: b.id, metersCm: 10000 })])
    // a "Stock from" dated after the sale isn't there yet: the sale falls back to its lot
    const c = buy('2026-02-01', 'Tariq Khan Sahab', 'Q', 100, 300)
    expect(valueStock([a, c, sell('2026-01-05', 'Q', 50, { stockFromId: c.id })], '2026-12-31').valuePaisa).toBe(
      50 * 100 * 100 + 100 * 300 * 100
    )
  })

  it('a "Stock from" purchase is held back for its sale, from earlier sales too', () => {
    const a = buy('2026-01-01', 'Noor Weaving', 'Q', 100, 100)
    const b = buy('2026-01-02', 'Tariq Khan Sahab', 'Q', 100, 200)
    const early = sell('2026-01-05', 'Q', 100) // would take a (oldest) but a is held
    const later = sell('2026-02-01', 'Q', 100, { stockFromId: a.id })
    const moves = [a, b, early, later]
    // in January a is still there, held for the February sale
    expect(valueStock(moves, '2026-01-31').lines).toEqual([
      { lotNo: null, quality: 'Q', purchasedNetCm: 20000, soldCm: 10000, remainingCm: 10000, costPaisa: 3000000, valuePaisa: 1000000 }
    ])
    const end = valueStock(moves, '2026-12-31')
    expect(end.valuePaisa).toBe(0)
    expect(end.beyond).toEqual([])
    expect(end.matches).toEqual([expect.objectContaining({ entryId: later.id, how: 'stockFrom', purchaseId: a.id, metersCm: 10000 })])
  })

  it('only the meters the sale needs are held; two sales on one purchase each get theirs', () => {
    const a = buy('2026-01-01', 'Noor Weaving', 'Q', 100, 100)
    const b = buy('2026-01-02', 'Tariq Khan Sahab', 'Q', 100, 200)
    const early = sell('2026-01-05', 'Q', 100) // 60 m of a (40 m held), then 40 m of b
    const s1 = sell('2026-02-01', 'Q', 20, { stockFromId: a.id })
    const s2 = sell('2026-02-02', 'Q', 20, { stockFromId: a.id })
    const jan = valueStock([a, b, early, s1, s2], '2026-01-31')
    expect(jan.valuePaisa).toBe(40 * 100 * 100 + 60 * 200 * 100)
    const end = valueStock([a, b, early, s1, s2], '2026-12-31')
    expect(end.matches.map((x) => [x.entryId, x.how, x.metersCm])).toEqual([
      [s1.id, 'stockFrom', 2000],
      [s2.id, 'stockFrom', 2000]
    ])
    expect(end.valuePaisa).toBe(60 * 200 * 100)
  })

  it('without a supplier named: cloth bought for this customer goes first', () => {
    const a = buy('2026-01-01', 'Noor Weaving', 'Q', 100, 100, { remarks: 'for someone else' })
    const b = buy('2026-01-02', 'Tariq Khan Sahab', 'Q', 100, 200, { remarks: 'DEMO TRADRS' })
    expect(left([a, b, sell('2026-01-05', 'Q', 100)])).toBe(100 * 100 * 100)
  })

  it('a later date never changes an earlier one', () => {
    const moves = [
      buy('2026-01-01', 'Noor Weaving', 'Q', 100, 100),
      sell('2026-01-05', 'Q', 50, { remarks: 'NOOR' }),
      buy('2026-02-01', 'Noor Weaving', 'Q', 100, 500),
      sell('2026-02-05', 'Q', 120, { remarks: 'NOOR' })
    ]
    const jan = valueStock(moves, '2026-01-31')
    expect(valueStock(moves.slice(0, 2), '2026-01-31')).toEqual(jan)
  })
})

describe('"Stock from" on a sale', () => {
  let db: Database.Database
  let q: number
  let mill: number
  let other: number
  let shop: number
  const entry = (kind: 'sale' | 'purchase', partyId: number, over: Partial<TradeEntryInput> = {}) =>
    records.createEntry(
      db,
      {
        kind,
        tempSlipDate: null,
        originalSlipDate: '2026-04-01',
        reference: null,
        lotNo: null,
        po: null,
        partyId,
        qualityId: q,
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
    q = records.createQuality(db, { name: 'Q' }).id
    mill = records.createParty(db, partyInput('Mill', 'supplier')).id
    other = records.createParty(db, partyInput('Other Mill', 'supplier')).id
    shop = records.createParty(db, partyInput('Shop', 'customer')).id
  })

  it('is saved, kept when an update leaves it out, cleared on request, and drives the P&L', () => {
    entry('purchase', mill, { originalSlipDate: '2026-04-01', ratePaisa: 10000 })
    const dear = entry('purchase', other, { originalSlipDate: '2026-04-02', ratePaisa: 20000 })
    const sale = entry('sale', shop, { originalSlipDate: '2026-04-05', metersCm: 50000, ratePaisa: 30000, stockFromEntryId: dear.id })
    expect(sale.stockFromEntryId).toBe(dear.id)

    const pl = statements.profitLoss(db, '2026-04-01', '2026-04-30')
    // 500 m of the Rs 200 purchase: cost of sales Rs 1,00,000
    expect(pl.costOfSalesPaisa).toBe(50000 * 200)
    expect(pl.stockMatches).toEqual([
      expect.objectContaining({ entryId: sale.id, how: 'stockFrom', supplier: 'Other Mill', purchaseId: dear.id, metersCm: 50000 })
    ])

    const { id: _id, stockFromEntryId: _s, ...rest } = sale
    const base = { ...rest, investors: undefined } as unknown as TradeEntryInput
    expect(records.updateEntry(db, sale.id, { ...base, remarks: 'x' }).stockFromEntryId).toBe(dear.id)
    expect(records.updateEntry(db, sale.id, { ...base, stockFromEntryId: null }).stockFromEntryId).toBeNull()
    expect(statements.profitLoss(db, '2026-04-01', '2026-04-30').costOfSalesPaisa).toBe(50000 * 100)
  })

  it('must be a purchase dated on or before the sale, and only on sales', () => {
    const p = entry('purchase', mill, { originalSlipDate: '2026-04-10' })
    const s = entry('sale', shop, { originalSlipDate: '2026-04-12', metersCm: 1000 })
    expect(() => entry('sale', shop, { originalSlipDate: '2026-04-05', stockFromEntryId: p.id })).toThrow(/on or before/)
    expect(() => entry('sale', shop, { stockFromEntryId: s.id })).toThrow(/must be a purchase/)
    expect(() => entry('sale', shop, { stockFromEntryId: 999 })).toThrow(/must be a purchase/)
    expect(() => entry('purchase', mill, { stockFromEntryId: p.id })).toThrow(/sales only/)
  })

  it('is cleared when its purchase is deleted', () => {
    const p = entry('purchase', mill)
    const s = entry('sale', shop, { originalSlipDate: '2026-04-05', stockFromEntryId: p.id })
    records.deleteEntry(db, p.id)
    expect(records.getRecord(db, { kind: 'entry', id: s.id })).toMatchObject({ entry: { stockFromEntryId: null } })
  })
})

describe('upgrading a schema 7 book to schema 8', () => {
  it('keeps every entry; sales start on Automatic', () => {
    const old = new Database(':memory:')
    for (const m of MIGRATIONS.slice(0, 7)) old.exec(m)
    old.pragma('user_version = 7')
    old.exec(`INSERT INTO parties (id, name, is_supplier, is_customer) VALUES (1, 'Mill', 1, 0), (2, 'Shop', 0, 1)`)
    old.exec(`INSERT INTO trade_entries (id, kind, date, original_slip_date, party_id, meters_cm, net_meters_cm, rate_paisa,
                amount_ex_gst_paisa, amount_inc_gst_paisa)
              VALUES (5, 'purchase', '2026-02-03', '2026-02-03', 1, 1000, 1000, 500, 5000, 5000),
                     (6, 'sale', '2026-02-04', '2026-02-04', 2, 1000, 1000, 700, 7000, 7000)`)
    configure(old)
    migrate(old)
    expect(old.prepare('SELECT id, stock_from_entry_id FROM trade_entries ORDER BY id').all()).toEqual([
      { id: 5, stock_from_entry_id: null },
      { id: 6, stock_from_entry_id: null }
    ])
    expect(old.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length)
  })
})
