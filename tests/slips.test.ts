/**
 * 1.3.3: contract Reference, temporary and original slip dates (rate optional until the original
 * slip), slip days, and bills of sale / purchase.
 */
import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { configure, migrate, MIGRATIONS } from '../src/main/db/migrate'
import * as records from '../src/main/services/records'
import * as reports from '../src/main/services/reports'
import * as statements from '../src/main/services/statements'
import { billCandidates, listBills } from '../src/main/db/repos/bills'
import { listEntries } from '../src/main/db/repos/entries'
import type { TradeEntryInput } from '@shared/types'
import { amountInWords, numberInWords } from '@shared/words'
import { partyInput } from './partyInput'

let db: Database.Database
let quality: number
let mill: number
let shop: number

/** A wave: 1000 m; Rs 100 / m unless the rate is left out */
const wave = (kind: 'sale' | 'purchase', partyId: number, over: Partial<TradeEntryInput> = {}) =>
  records.createEntry(
    db,
    {
      kind,
      tempSlipDate: '2026-04-01',
      originalSlipDate: null,
      reference: null,
      lotNo: 1,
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

const update = (id: number, over: Partial<TradeEntryInput>) => {
  const e = listEntries(db, { kind: 'purchase' }).concat(listEntries(db, { kind: 'sale' })).find((x) => x.id === id)!
  return records.updateEntry(db, id, {
    kind: e.kind,
    tempSlipDate: e.tempSlipDate,
    originalSlipDate: e.originalSlipDate,
    reference: e.reference,
    lotNo: e.lotNo,
    po: e.po,
    partyId: e.partyId,
    qualityId: e.qualityId,
    metersCm: e.metersCm,
    lShortCm: e.lShortCm,
    rejectionCm: e.rejectionCm,
    ratePaisa: e.ratePaisa,
    gstApplicable: e.gstApplicable,
    gstRateBp: e.gstRateBp,
    remarks: e.remarks,
    ...over
  })
}

const balance = (partyId: number): number =>
  reports.outstanding(db, '2026-12-31').rows.find((r) => r.partyId === partyId)?.balancePaisa ?? 0

beforeEach(() => {
  db = new Database(':memory:')
  configure(db)
  migrate(db)
  quality = records.createQuality(db, { name: 'Q' }).id
  mill = records.createParty(db, partyInput('Mill', 'supplier')).id
  shop = records.createParty(db, partyInput('Shop', 'customer')).id
})

describe('upgrading a schema 6 book to schema 7', () => {
  it('keeps every entry and its id; the date becomes the original slip date', () => {
    const old = new Database(':memory:')
    for (const m of MIGRATIONS.slice(0, 6)) old.exec(m)
    old.pragma('user_version = 6')
    old.exec(`INSERT INTO parties (id, name, is_supplier, is_investor) VALUES (1, 'Mill', 1, 0), (2, 'Inv', 0, 1)`)
    old.exec(`INSERT INTO trade_entries (id, kind, date, lot_no, party_id, meters_cm, net_meters_cm, rate_paisa,
                amount_ex_gst_paisa, amount_inc_gst_paisa)
              VALUES (7, 'purchase', '2026-02-03', 4, 1, 1000, 1000, 500, 5000, 5000)`)
    old.exec(`INSERT INTO purchase_investors (entry_id, investor_id, share_bp) VALUES (7, 2, 5000)`)
    configure(old)
    migrate(old)
    const e = old.prepare('SELECT * FROM trade_entries WHERE id = 7').get() as Record<string, unknown>
    expect(e).toMatchObject({ date: '2026-02-03', original_slip_date: '2026-02-03', temp_slip_date: null, reference: null, rate_paisa: 500 })
    expect(old.prepare('SELECT COUNT(*) AS n FROM purchase_investors WHERE entry_id = 7').get()).toEqual({ n: 1 })
    expect(old.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length)
  })
})

describe('temporary and original slips', () => {
  it('a wave from its temporary slip is filed under that date and waits; completing it moves the date', () => {
    const e = wave('purchase', mill, { reference: '  c-12 ', ratePaisa: null })
    expect(e).toMatchObject({ date: '2026-04-01', tempSlipDate: '2026-04-01', originalSlipDate: null, reference: 'c-12' })
    expect(e).toMatchObject({ ratePaisa: null, amountIncGstPaisa: 0, slipDays: null })
    expect(listEntries(db, { kind: 'purchase', awaiting: true }).map((x) => x.id)).toEqual([e.id])
    expect(listEntries(db, { kind: 'purchase', reference: 'C-12' }).map((x) => x.id)).toEqual([e.id])
    // no rate: in stock meters, not in the balance
    expect(balance(mill)).toBe(0)
    expect(statements.dashboard(db, '2026-12-31')).toMatchObject({ stockCm: 100000, unratedCount: 1 })

    const done = update(e.id, { originalSlipDate: '2026-04-11', ratePaisa: 10000, lShortCm: 1000, rejectionCm: 1000 })
    expect(done).toMatchObject({ date: '2026-04-11', slipDays: 10, netMetersCm: 98000, amountIncGstPaisa: 9800000 })
    expect(listEntries(db, { kind: 'purchase', awaiting: true })).toEqual([])
    expect(balance(mill)).toBe(-9800000)

    // the Party Ledger shows the Reference
    expect(reports.partyLedger(db, mill, undefined, undefined).rows.map((x) => x.reference)).toEqual(['c-12'])
  })

  it('checks the slip dates and the rate', () => {
    expect(() => wave('purchase', mill, { tempSlipDate: null, originalSlipDate: null })).toThrow(
      'Enter the temporary or the original slip date'
    )
    expect(() => wave('purchase', mill, { originalSlipDate: '2026-03-31' })).toThrow(
      'The original slip date cannot be before the temporary slip date'
    )
    expect(() => wave('purchase', mill, { originalSlipDate: '2026-04-02', ratePaisa: null })).toThrow(
      'Enter the rate before the original slip date'
    )
    // only an original slip (as every entry before 1.3.3)
    expect(wave('purchase', mill, { tempSlipDate: null, originalSlipDate: '2026-05-05' })).toMatchObject({
      date: '2026-05-05',
      slipDays: null
    })
    // older callers send just `date`
    const legacy = records.createEntry(
      db,
      { ...wave('sale', shop), date: '2026-06-01', tempSlipDate: undefined, originalSlipDate: undefined } as TradeEntryInput,
      null
    )
    expect(legacy).toMatchObject({ date: '2026-06-01', originalSlipDate: '2026-06-01', tempSlipDate: null })
  })

  it('an unrated wave is never paid in full, and counts in the P&L only by meters', () => {
    wave('purchase', mill, { ratePaisa: null })
    records.createPayment(
      db,
      { direction: 'paid', date: '2026-04-02', partyId: mill, amountPaisa: 1, mode: 'cash', reference: null, againstLotNo: 1, remarks: null },
      null
    )
    expect(listEntries(db, { kind: 'purchase' })[0]!.paidInFull).toBe(false)
    expect(statements.profitLoss(db, '2026-04-01', '2026-04-30')).toMatchObject({ purchasesPaisa: 0, unratedCount: 1 })
    expect(statements.balanceSheet(db, '2026-04-30').unratedCount).toBe(1)
  })

  it('counts waiting waves and averages the days per party', () => {
    wave('purchase', mill, { originalSlipDate: '2026-04-05' }) // 4 days
    wave('purchase', mill, { originalSlipDate: '2026-04-08' }) // 7 days
    wave('purchase', mill, { tempSlipDate: '2026-03-20' }) // waiting
    wave('sale', shop, { originalSlipDate: '2026-04-03' }) // 2 days
    const a = reports.partyActivity(db)
    expect(a.find((x) => x.partyId === mill)).toMatchObject({ purchaseAwaitingCount: 1, purchaseAvgSlipDays: 5.5 })
    expect(a.find((x) => x.partyId === shop)).toMatchObject({ saleAwaitingCount: 0, saleAvgSlipDays: 2 })
    expect(statements.dashboard(db, '2026-12-31').awaiting).toEqual({ purchases: 1, sales: 0, oldestTempSlipDate: '2026-03-20' })
  })
})

describe('bills', () => {
  it('a Reference bill takes its rated waves; later waves join it and mark it revised', () => {
    const w1 = wave('purchase', mill, { reference: 'C-12', originalSlipDate: '2026-04-03' })
    const w2 = wave('purchase', mill, { reference: 'c-12', ratePaisa: null })
    const bill = records.createBill(db, { kind: 'purchase', partyId: mill, date: '2026-04-05', reference: 'C-12' }, null)
    expect(bill).toMatchObject({ billNo: 'P-0001', reference: 'C-12', lineCount: 1, revisedAt: null })
    expect(bill.lines.map((l) => l.entryId)).toEqual([w1.id])
    expect(listEntries(db, { kind: 'purchase' }).find((x) => x.id === w1.id)!.billNo).toBe('P-0001')

    update(w2.id, { ratePaisa: 9000 })
    const after = records.getBillDetail(db, bill.id)
    // lines run by date: the waiting wave (temp slip 01/04) comes first
    expect(after.lines.map((l) => l.entryId)).toEqual([w2.id, w1.id])
    expect(after.revisedAt).not.toBeNull()
    const w3 = wave('purchase', mill, { reference: 'C-12', tempSlipDate: '2026-05-01' })
    expect(w3.billNo).toBe('P-0001')
    expect(records.getBillDetail(db, bill.id).totals.amountIncGstPaisa).toBe(10000000 + 9000000 + 10000000)

    expect(() => records.createBill(db, { kind: 'purchase', partyId: mill, date: '2026-04-05', reference: 'c-12' }, null)).toThrow(
      'Reference "c-12" already has bill P-0001.'
    )
  })

  it('numbers sales and purchases separately and never reuses a cancelled number', () => {
    const s1 = wave('sale', shop)
    const s2 = wave('sale', shop)
    wave('purchase', mill, { reference: 'X' })
    const a = records.createBill(db, { kind: 'sale', partyId: shop, date: '2026-04-05', entryIds: [s1.id] }, null)
    const p = records.createBill(db, { kind: 'purchase', partyId: mill, date: '2026-04-05', reference: 'X' }, null)
    expect([a.billNo, p.billNo]).toEqual(['S-0001', 'P-0001'])
    expect(() => records.createBill(db, { kind: 'sale', partyId: shop, date: '2026-04-05', entryIds: [s1.id] }, null)).toThrow(
      'The entry of 01/04/2026 is already on bill S-0001.'
    )
    records.cancelBill(db, a.id)
    expect(() => records.cancelBill(db, a.id)).toThrow('Bill S-0001 is already cancelled.')
    const b = records.createBill(db, { kind: 'sale', partyId: shop, date: '2026-04-06', entryIds: [s1.id, s2.id] }, null)
    expect(b).toMatchObject({ billNo: 'S-0002', lineCount: 2 })
    // the cancelled bill still shows what it held
    expect(records.getBillDetail(db, a.id)).toMatchObject({ lineCount: 1 })
    expect(listBills(db, { kind: 'sale' }).rows.map((x) => x.billNo)).toEqual(['S-0002'])
    expect(listBills(db, { kind: 'sale', includeCancelled: true, search: 's-1' }).rows.map((x) => x.billNo)).toEqual(['S-0001'])
  })

  it('picked bills take rated entries of the party without a Reference, which then stay put', () => {
    const plain = wave('sale', shop)
    const unrated = wave('sale', shop, { ratePaisa: null })
    const withRef = wave('sale', shop, { reference: 'K-1' })
    const other = records.createParty(db, partyInput('Other', 'customer')).id
    const pick = (ids: number[]) => records.createBill(db, { kind: 'sale', partyId: shop, date: '2026-04-05', entryIds: ids }, null)
    expect(() => pick([unrated.id])).toThrow('The entry of 01/04/2026 has no rate yet.')
    expect(() => pick([withRef.id])).toThrow('The entry of 01/04/2026 has Reference "K-1": bill it by its Reference.')
    expect(() => records.createBill(db, { kind: 'sale', partyId: shop, date: '2026-04-05' }, null)).toThrow(
      'Select a Reference or tick the entries to bill'
    )
    expect(billCandidates(db, 'sale', shop)).toMatchObject({
      references: [{ reference: 'K-1', entryCount: 1, unratedCount: 0, bill: null }],
      entries: [{ id: plain.id }]
    })
    const bill = pick([plain.id])
    expect(billCandidates(db, 'sale', shop).entries).toEqual([])
    expect(() => update(plain.id, { partyId: other })).toThrow('This entry is on bill S-0001. Cancel the bill to change its party.')
    expect(() => update(plain.id, { reference: 'K-1' })).toThrow('This entry is on bill S-0001. Cancel the bill to give it a Reference.')
    expect(() => update(plain.id, { originalSlipDate: null, ratePaisa: null })).toThrow(
      'This entry is on bill S-0001. Cancel the bill to remove its rate.'
    )
    // other changes are fine and mark the bill revised
    update(plain.id, { lShortCm: 500 })
    expect(records.getBillDetail(db, bill.id).revisedAt).not.toBeNull()
  })
})

describe('amount in words (lakh / crore)', () => {
  it('writes rupees and paisa', () => {
    expect(amountInWords(0)).toBe('Rupees Zero Only')
    // Rs 1,20,00,000
    expect(amountInWords(12_000_000_00)).toBe('Rupees One Crore Twenty Lakh Only')
    // Rs 1,25,45,310.50
    expect(amountInWords(12_545_310_50)).toBe(
      'Rupees One Crore Twenty Five Lakh Forty Five Thousand Three Hundred Ten and Fifty Paisa Only'
    )
    expect(amountInWords(100_015_01)).toBe('Rupees One Lakh Fifteen and One Paisa Only')
    expect(numberInWords(999_999_999)).toBe('Ninety Nine Crore Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine')
  })
})

describe('opening a record from a report', () => {
  it('finds an entry or an expense by kind and id; anything else is "not found"', () => {
    const e = wave('purchase', mill)
    const got = records.getRecord(db, { kind: 'entry', id: e.id })
    expect(got.kind).toBe('entry')
    expect(got.kind === 'entry' && got.entry.partyId).toBe(mill)
    const rent = records.createExpenseCategory(db, { name: 'Rent' })
    const x = records.createExpense(db, { date: '2026-04-03', categoryId: rent.id, amountPaisa: 500, mode: 'cash', reference: null, remarks: null }, null)
    const ex = records.getRecord(db, { kind: 'expense', id: x.id })
    expect(ex.kind === 'expense' && ex.expense.categoryName).toBe('Rent')
    expect(() => records.getRecord(db, { kind: 'payment', id: e.id })).toThrow(/not found/)
    expect(() => records.getRecord(db, { kind: 'entry', id: 0 })).toThrow(/not found/)
    expect(() => records.getRecord(db, { kind: 'nonsense' as 'entry', id: e.id })).toThrow(/not found/)
  })
})
