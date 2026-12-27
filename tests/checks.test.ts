/**
 * 1.3.8: a record saved once even when Save is sent twice (save key), saved records that look like
 * a new one, and Check books (double entries, amounts, balances, statements, stock).
 */
import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { configure, migrate, MIGRATIONS } from '../src/main/db/migrate'
import * as records from '../src/main/services/records'
import * as checks from '../src/main/services/checks'
import * as reports from '../src/main/services/reports'
import * as statements from '../src/main/services/statements'
import { buildBookCheck } from '@shared/checks'
import { outstandingRow } from '@shared/ledger'
import { valueStock } from '@shared/statements'
import type { BookCheckKey, PartyType, PaymentInput, TradeEntryInput } from '@shared/types'
import { partyInput } from './partyInput'

let db: Database.Database
let quality: number
let mill: number
let shop: number
let investor: number

const party = (name: string, types: PartyType[], openings = {}): number =>
  records.createParty(db, { ...partyInput(name, types[0]!), types, openings }).id

/** 1000 m at Rs 100 = Rs 100,000 */
const entryInput = (kind: 'sale' | 'purchase', partyId: number, over: Partial<TradeEntryInput> = {}): TradeEntryInput => ({
  kind,
  date: '2026-04-01',
  lotNo: kind === 'purchase' ? 1 : null,
  po: null,
  partyId,
  qualityId: quality,
  metersCm: 100000,
  lShortCm: 0,
  rejectionCm: 0,
  ratePaisa: 10000,
  gstApplicable: true,
  gstRateBp: 1800,
  remarks: null,
  ...over
})
const entry = (kind: 'sale' | 'purchase', partyId: number, over: Partial<TradeEntryInput> = {}) =>
  records.createEntry(db, entryInput(kind, partyId, over), null)
const payInput = (partyId: number, over: Partial<PaymentInput> = {}): PaymentInput => ({
  direction: 'received',
  account: 'trade',
  date: '2026-04-10',
  partyId,
  amountPaisa: 5000000,
  mode: 'bank',
  reference: null,
  againstLotNo: null,
  remarks: null,
  ...over
})

const count = (table: string): number => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
const check = (key: BookCheckKey) => checks.checkBooks(db, '2026-12-31').checks.find((c) => c.key === key)!

beforeEach(() => {
  db = new Database(':memory:')
  configure(db)
  migrate(db)
  quality = records.createQuality(db, { name: '60x60' }).id
  mill = party('Demo Mills', ['supplier'], { supplier: { amountPaisa: 1000000, side: 'Cr' } })
  shop = party('Demo Traders', ['customer'])
  investor = party('Demo Investor', ['investor'])
})

describe('the same Save sent twice is saved once', () => {
  it('a purchase or sale', () => {
    const a = records.createEntry(db, { ...entryInput('purchase', mill), saveKey: 'key-entry-1' }, null)
    const b = records.createEntry(db, { ...entryInput('purchase', mill), saveKey: 'key-entry-1' }, null)
    expect(b.id).toBe(a.id)
    expect(count('trade_entries')).toBe(1)
    // a new key is a new entry
    records.createEntry(db, { ...entryInput('purchase', mill), saveKey: 'key-entry-2' }, null)
    expect(count('trade_entries')).toBe(2)
    // and no key at all (older callers) still saves every time
    entry('purchase', mill)
    entry('purchase', mill)
    expect(count('trade_entries')).toBe(4)
  })

  it('a payment and an expense', () => {
    const p = records.createPayment(db, { ...payInput(shop), saveKey: 'key-pay-1' }, null)
    expect(records.createPayment(db, { ...payInput(shop), saveKey: 'key-pay-1' }, null).id).toBe(p.id)
    expect(count('payments')).toBe(1)
    const rent = records.createExpenseCategory(db, { name: 'Rent' })
    const x = { date: '2026-04-04', categoryId: rent.id, amountPaisa: 100, mode: 'cash' as const, reference: null, remarks: null }
    const e = records.createExpense(db, { ...x, saveKey: 'key-exp-1' }, null)
    expect(records.createExpense(db, { ...x, saveKey: 'key-exp-1' }, null).id).toBe(e.id)
    expect(count('expenses')).toBe(1)
  })
})

describe('saved records that look like a new one', () => {
  it('purchases and sales: same party, quality, meters and date', () => {
    entry('purchase', mill, { tempSlipDate: '2026-04-01', originalSlipDate: null, ratePaisa: null })
    const same = { kind: 'entry' as const, entryKind: 'purchase' as const, partyId: mill, qualityId: quality, metersCm: 100000, date: '2026-04-01' }
    const found = checks.similar(db, same)
    expect(found).toHaveLength(1)
    expect(found[0].text).toContain('Demo Mills')
    expect(found[0].text).toContain('1,000.00 m')
    expect(checks.similar(db, { ...same, metersCm: 100100 })).toEqual([])
    expect(checks.similar(db, { ...same, date: '2026-04-02' })).toEqual([])
    expect(checks.similar(db, { ...same, entryKind: 'sale' })).toEqual([])
  })

  it('payments and expenses: same party or category, amount and date', () => {
    records.createPayment(db, payInput(shop), null)
    const q = { kind: 'payment' as const, direction: 'received' as const, account: 'trade' as const, partyId: shop, amountPaisa: 5000000, date: '2026-04-10' }
    expect(checks.similar(db, q)).toHaveLength(1)
    expect(checks.similar(db, { ...q, amountPaisa: 5000001 })).toEqual([])
    const rent = records.createExpenseCategory(db, { name: 'Rent' })
    records.createExpense(db, { date: '2026-04-04', categoryId: rent.id, amountPaisa: 100, mode: 'cash', reference: null, remarks: null }, null)
    expect(checks.similar(db, { kind: 'expense', categoryId: rent.id, amountPaisa: 100, date: '2026-04-04' })).toHaveLength(1)
  })

  it('a bad question is refused', () => {
    expect(() => checks.similar(db, { kind: 'expense', categoryId: 0, amountPaisa: 1, date: 'x' })).toThrow()
  })
})

describe('Check books', () => {
  /** a small but full set of books: openings, GST, payments, investor, broker, expense, stock left */
  const books = (): void => {
    const broker = party('Demo Broker', ['broker'])
    const p = entry('purchase', mill, { investors: [{ investorId: investor, shareBp: 5000 }] })
    entry('sale', shop, { metersCm: 60000, ratePaisa: 15000 })
    entry('sale', shop, { metersCm: 70000, ratePaisa: 15000, date: '2026-04-03' }) // 300 m beyond stock
    records.createPayment(db, payInput(shop), null)
    records.createPayment(db, payInput(mill, { direction: 'paid', againstLotNo: p.lotNo }), null)
    records.createPayment(db, payInput(investor, { account: 'investor', amountPaisa: 2000000 }), null)
    records.createPayment(db, payInput(broker, { direction: 'paid', account: 'broker', amountPaisa: 10000 }), null)
    const rent = records.createExpenseCategory(db, { name: 'Rent' })
    records.createExpense(db, { date: '2026-04-04', categoryId: rent.id, amountPaisa: 30000, mode: 'cash', reference: null, remarks: null }, null)
  }

  it('sound books pass every check', () => {
    books()
    const r = checks.checkBooks(db, '2026-12-31')
    expect(r.checks.map((c) => [c.key, c.ok])).toEqual([
      ['doubles', true],
      ['amounts', true],
      ['balances', true],
      ['statements', true],
      ['stock', true]
    ])
    // the sale beyond stock is a note, not an error
    expect(check('stock').notes[0].text).toContain('300.00 m sold beyond')
    expect(check('balances').summary).toContain('All 3 party accounts')
  })

  it('lists records that look the same, in sets', () => {
    books()
    entry('sale', shop, { metersCm: 60000, ratePaisa: 15000 })
    const rent = db.prepare(`SELECT id FROM expense_categories`).get() as { id: number }
    records.createExpense(db, { date: '2026-04-04', categoryId: rent.id, amountPaisa: 30000, mode: 'bank', reference: null, remarks: null }, null)
    const c = check('doubles')
    expect(c.ok).toBe(false)
    expect(c.items.map((i) => [i.group, i.ref?.kind])).toEqual([
      [1, 'entry'],
      [1, 'entry'],
      [2, 'expense'],
      [2, 'expense']
    ])
  })

  it('finds an entry whose saved amounts are wrong', () => {
    books()
    db.prepare('UPDATE trade_entries SET amount_ex_gst_paisa = amount_ex_gst_paisa + 1, amount_inc_gst_paisa = amount_inc_gst_paisa + 1 WHERE id = 2').run()
    const c = check('amounts')
    expect(c.ok).toBe(false)
    expect(c.items).toHaveLength(1)
    expect(c.items[0].ref).toEqual({ kind: 'entry', id: 2 })
    expect(c.items[0].text).toMatch(/amount Rs 90,000.01, should be Rs 90,000.00/)
    // the statements still agree with the (wrong) records: the amounts check is what catches it
    expect(check('statements').ok).toBe(true)
  })

  it("each ledger added up line by line closes on the Party Ledger's balance, and a difference is listed", () => {
    books()
    const parties = reports.partyTotals(db, '2026-12-31').map(outstandingRow)
    for (const p of parties) {
      for (const account of ['supplier', 'customer', 'investor'] as const) {
        if (p.types.includes(account)) {
          expect(reports.partyLedger(db, p.partyId, undefined, '2026-12-31', undefined, account).closingPaisa).toBe(p.balances[account])
        }
      }
    }
    // a summary that disagrees with the records (as a mistake in the totals would) is caught
    const off = parties.map((p) => (p.name === 'Demo Traders' ? { ...p, balances: { ...p.balances, customer: p.balances.customer + 1 } } : p))
    const r = buildBookCheck({
      asOf: '2026-12-31',
      entries: [],
      payments: [],
      expenses: [],
      profits: [],
      others: [],
      parties: off,
      trialBalance: statements.trialBalance(db, '2026-12-31'),
      balanceSheet: statements.balanceSheet(db, '2026-12-31'),
      profitLoss: statements.profitLoss(db, undefined, '2026-12-31'),
      stock: valueStock([], '2026-12-31')
    })
    expect(r.checks.find((c) => c.key === 'balances')!.items.map((i) => i.text)).toContainEqual(expect.stringContaining('Demo Traders (Customer)'))
  })

  it('only counts records up to the date asked', () => {
    books()
    entry('sale', shop, { date: '2027-01-05', metersCm: 1000 })
    const r = checks.checkBooks(db, '2026-12-31')
    expect(r.checks.every((c) => c.ok)).toBe(true)
  })
})

describe('upgrading a schema 8 book to schema 9', () => {
  it('adds the save keys and keeps every row', () => {
    const old = new Database(':memory:')
    for (const m of MIGRATIONS.slice(0, 8)) old.exec(m)
    old.pragma('user_version = 8')
    old.exec(`INSERT INTO parties (id, name, is_supplier, is_customer) VALUES (1, 'Mill', 1, 0)`)
    old.exec(`INSERT INTO trade_entries (id, kind, date, original_slip_date, party_id, meters_cm, net_meters_cm, rate_paisa,
                amount_ex_gst_paisa, amount_inc_gst_paisa)
              VALUES (5, 'purchase', '2026-02-03', '2026-02-03', 1, 1000, 1000, 500, 5000, 5000)`)
    configure(old)
    migrate(old)
    expect(old.prepare('SELECT id, save_key FROM trade_entries').all()).toEqual([{ id: 5, save_key: null }])
    expect(old.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length)
  })
})
