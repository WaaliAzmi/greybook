/**
 * 1.3.9: Other entries (amounts owed that are not for cloth: a fixed asset bought or sold, other
 * income or expense), payments For: Other, and each party's accounts netted into one balance on the
 * Dashboard, the Balance Sheet and the Outstanding Summary.
 */
import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { configure, migrate, MIGRATIONS } from '../src/main/db/migrate'
import * as records from '../src/main/services/records'
import * as checks from '../src/main/services/checks'
import * as reports from '../src/main/services/reports'
import * as statements from '../src/main/services/statements'
import { getSettings, saveSettings } from '../src/main/db/repos/settings'
import type { OtherEntryInput, PartyType, PaymentInput, TradeEntryInput } from '@shared/types'
import { partyInput } from './partyInput'

let db: Database.Database
let quality: number
let seller: number
let buyer: number

const party = (name: string, types: PartyType[]): number => records.createParty(db, { ...partyInput(name, types[0]!), types, openings: {} }).id

const other = (partyId: number | null, over: Partial<OtherEntryInput> = {}) =>
  records.createOther(
    db,
    { date: '2026-11-19', partyId, mode: null, side: 'Cr', kind: 'asset', assetEntryId: null, amountPaisa: 620000000, description: 'Tucson car', ...over },
    null
  )

const pay = (partyId: number, over: Partial<PaymentInput> = {}) =>
  records.createPayment(
    db,
    { direction: 'paid', account: 'other', date: '2026-11-25', partyId, amountPaisa: 200000000, mode: 'bank', reference: null, againstLotNo: null, remarks: null, ...over },
    null
  )

/** 1000 m at Rs 100 = Rs 100,000, no GST */
const purchase = (partyId: number, over: Partial<TradeEntryInput> = {}) =>
  records.createEntry(
    db,
    {
      kind: 'purchase',
      date: '2026-11-01',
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

const row = (id: number, asOf = '2026-12-31') => reports.outstanding(db, asOf).rows.find((r) => r.partyId === id)!

beforeEach(() => {
  db = new Database(':memory:')
  configure(db)
  migrate(db)
  quality = records.createQuality(db, { name: '60x60' }).id
  seller = party('Demo Mills', ['supplier'])
  buyer = party('Demo Traders', ['customer'])
})

describe('a fixed asset bought from a party (we owe them)', () => {
  it('is on the party Other account, the Balance Sheet at cost, and not on the P&L', () => {
    purchase(seller) // we owe the mill Rs 100,000 for cloth
    other(seller) // and Rs 6,200,000 for its car
    const r = row(seller)
    expect(r.balances).toEqual({ supplier: -10000000, customer: 0, investor: 0, other: -620000000 })
    expect(r.balancePaisa).toBe(-630000000)
    // the party's Other account ledger
    const ledger = reports.partyLedger(db, seller, undefined, undefined, undefined, 'other')
    expect(ledger.rows.map((x) => [x.type, x.paymentInfo, x.creditPaisa])).toEqual([['Other entry', 'Fixed asset bought: Tucson car', 620000000]])
    expect(ledger.closingPaisa).toBe(-620000000)
    // all accounts together
    expect(reports.partyLedger(db, seller, undefined, undefined).closingPaisa).toBe(-630000000)

    const bs = statements.balanceSheet(db, '2026-12-31')
    expect(bs).toMatchObject({ fixedAssetsPaisa: 620000000, payablePaisa: 630000000, payableCount: 1, receivablePaisa: 0 })
    expect(bs.fixedAssets).toMatchObject([{ date: '2026-11-19', description: 'Tucson car', partyName: 'Demo Mills', costPaisa: 620000000 }])
    // not on the Balance Sheet before it was bought
    expect(statements.balanceSheet(db, '2026-11-18').fixedAssetsPaisa).toBe(0)

    const pl = statements.profitLoss(db, undefined, '2026-12-31')
    expect(pl).toMatchObject({ otherIncomePaisa: 0, otherExpensesPaisa: 0, assetGainPaisa: 0, assetSales: [] })
    const tb = statements.trialBalance(db, '2026-12-31')
    expect(tb.totalDebitPaisa).toBe(tb.totalCreditPaisa)
    expect(tb.lines.find((l) => l.group === 'Fixed assets')).toMatchObject({ account: 'Tucson car', debitPaisa: 620000000 })
    expect(tb.lines.find((l) => l.account === 'Demo Mills (Other)')).toMatchObject({ creditPaisa: 620000000 })
  })

  it('paid For: Other: the Other account goes down, cash goes out, any party can be paid', () => {
    saveSettings(db, { ...getSettings(db), openingBankPaisa: 1000000000 })
    other(seller)
    pay(seller) // Rs 2,000,000 paid for the car
    expect(row(seller).balances.other).toBe(-420000000)
    // the payment is on the Other account, not the supplier account
    expect(reports.partyLedger(db, seller, undefined, undefined, undefined, 'supplier').rows).toEqual([])
    const ledger = reports.partyLedger(db, seller, undefined, undefined, undefined, 'other')
    expect(ledger.rows.map((x) => [x.type, x.debitPaisa, x.creditPaisa])).toEqual([
      ['Other entry', 0, 620000000],
      ['Payment', 200000000, 0]
    ])
    expect(statements.cashBook(db, undefined, undefined, 'bank').rows[0]).toMatchObject({ description: 'Paid to Demo Mills (other)', outPaisa: 200000000 })
    // For: Other takes any party: a customer can be paid, a supplier received from
    expect(() => pay(buyer)).not.toThrow()
    expect(() => pay(seller, { direction: 'received' })).not.toThrow()
    // but not for cloth: a lot is only on trade payments
    expect(() => pay(seller, { againstLotNo: 1 })).toThrow(/against a lot/)
    // and a payment keeps its account
    const p = pay(seller)
    expect(() => records.updatePayment(db, p.id, { ...p, account: 'trade' })).toThrow(/another account/)
  })
})

describe('a fixed asset sold to a party (they owe us)', () => {
  it('names the asset bought; price − cost is a gain or loss; it leaves the Balance Sheet', () => {
    const car = other(seller) // bought for Rs 6,200,000
    const sale = other(buyer, { date: '2026-12-20', side: 'Dr', assetEntryId: car.id, amountPaisa: 650000000, description: 'Tucson car sold' })
    expect(sale.asset).toEqual({ description: 'Tucson car', date: '2026-11-19', costPaisa: 620000000 })
    expect(records.getRecord(db, { kind: 'other', id: car.id })).toMatchObject({ other: { soldById: sale.id } })
    expect(row(buyer).balances.other).toBe(650000000)

    const pl = statements.profitLoss(db, '2026-12-01', '2026-12-31')
    expect(pl.assetSales).toEqual([
      { entryId: sale.id, date: '2026-12-20', description: 'Tucson car', partyName: 'Demo Traders', pricePaisa: 650000000, costPaisa: 620000000 }
    ])
    expect(pl.assetGainPaisa).toBe(30000000)
    expect(pl.netProfitPaisa).toBe(30000000)
    // November has no sale
    expect(statements.profitLoss(db, '2026-11-01', '2026-11-30').assetGainPaisa).toBe(0)
    expect(statements.balanceSheet(db, '2026-12-19').fixedAssetsPaisa).toBe(620000000)
    expect(statements.balanceSheet(db, '2026-12-20').fixedAssetsPaisa).toBe(0)
    const tb = statements.trialBalance(db, '2026-12-31')
    expect(tb.totalDebitPaisa).toBe(tb.totalCreditPaisa)
    expect(tb.lines.find((l) => l.account === 'Gain (loss) on assets sold')).toMatchObject({ creditPaisa: 30000000 })

    // the list of assets to sell no longer has it, except for the entry that sold it
    expect(records.otherAssets(db, {})).toEqual([])
    expect(records.otherAssets(db, { saleId: sale.id }).map((a) => a.entryId)).toEqual([car.id])
  })

  it('can be sold once, not before it was bought, and the purchase stays while it is sold', () => {
    const car = other(seller)
    const sell = (over: Partial<OtherEntryInput> = {}) =>
      other(buyer, { date: '2026-12-20', side: 'Dr', assetEntryId: car.id, amountPaisa: 500000000, description: 'Car', ...over })
    expect(() => sell({ date: '2026-11-18' })).toThrow(/can't be sold before/)
    expect(() => sell({ assetEntryId: null })).toThrow(/Select the asset sold/)
    const sale = sell()
    expect(() => sell()).toThrow(/already sold/)
    expect(() => records.deleteOther(db, car.id)).toThrow(/Delete that sale first/)
    expect(() => records.updateOther(db, car.id, { ...car, kind: 'other' })).toThrow(/Delete that sale first/)
    expect(() => records.updateOther(db, car.id, { ...car, date: '2026-12-21' })).toThrow(/can't be bought after/)
    // a sale must name an asset bought, not another sale or an other income
    const income = other(buyer, { kind: 'other', side: 'Dr', description: 'Commission' })
    expect(() => sell({ assetEntryId: income.id })).toThrow(/Select the asset sold/)
    records.deleteOther(db, sale.id)
    records.deleteOther(db, car.id)
    expect(records.otherAssets(db, {})).toEqual([])
  })
})

describe('other income and other expenses', () => {
  it('are on the P&L, and on the party Other account', () => {
    other(buyer, { date: '2026-12-01', kind: 'other', side: 'Dr', amountPaisa: 5000000, description: 'Commission' })
    other(seller, { date: '2026-12-02', kind: 'other', side: 'Cr', amountPaisa: 2000000, description: 'Rent of godown' })
    const pl = statements.profitLoss(db, '2026-12-01', '2026-12-31')
    expect(pl).toMatchObject({ otherIncomePaisa: 5000000, otherExpensesPaisa: 2000000, netProfitPaisa: 3000000 })
    expect(row(buyer).balances.other).toBe(5000000)
    expect(row(seller).balances.other).toBe(-2000000)
    const ledger = reports.partyLedger(db, buyer, undefined, undefined)
    expect(ledger.rows[0]).toMatchObject({ type: 'Other entry', paymentInfo: 'Other income: Commission', debitPaisa: 5000000 })
  })

  it('need a party, an amount and what they are for', () => {
    expect(() => other(seller, { description: ' ' })).toThrow(/what it is for/)
    expect(() => other(seller, { amountPaisa: 0 })).toThrow(/greater than 0/)
    expect(() => other(0)).toThrow()
    expect(() => other(seller, { kind: 'other', assetEntryId: 1 })).toThrow(/Only a fixed asset sold/)
  })

  it('a party with Other entries cannot be deleted', () => {
    other(buyer, { kind: 'other', side: 'Dr', description: 'Commission' })
    expect(() => records.deleteParty(db, buyer)).toThrow(/transactions/)
  })
})

describe("each party's accounts netted into one balance", () => {
  it('a supplier who pays us back counts as payable less the refund, not as a customer advance', () => {
    const both = party('Demo Both', ['supplier', 'customer'])
    purchase(both, { metersCm: 1000000 }) // we owe Rs 1,000,000
    // money received back from a supplier lands on its customer account (a trade payment received)
    records.createPayment(
      db,
      { direction: 'received', account: 'trade', date: '2026-11-05', partyId: both, amountPaisa: 20000000, mode: 'cash', reference: null, againstLotNo: null, remarks: null },
      null
    )
    const r = row(both)
    expect(r.balances.supplier).toBe(-100000000)
    expect(r.balances.customer).toBe(-20000000)
    const bs = statements.balanceSheet(db, '2026-12-31')
    expect(bs).toMatchObject({ payablePaisa: 120000000, receivablePaisa: 0, payableCount: 1 })
    const d = statements.dashboard(db, '2026-12-31')
    expect(d).toMatchObject({ payablePaisa: 120000000, payableCount: 1, receivablePaisa: 0 })
    expect(d.topPayable).toEqual([{ partyId: both, name: 'Demo Both', amountPaisa: 120000000 }])
  })

  it('a party owed and owing nets to one side', () => {
    purchase(seller) // we owe Rs 100,000 for cloth
    other(seller, { kind: 'other', side: 'Dr', amountPaisa: 15000000, description: 'Commission' }) // they owe us Rs 150,000
    const bs = statements.balanceSheet(db, '2026-12-31')
    expect(bs).toMatchObject({ receivablePaisa: 5000000, payablePaisa: 0, receivableCount: 1 })
    expect(bs.totalAssetsPaisa - bs.totalLiabilitiesPaisa).toBe(bs.balancingPaisa)
  })
})

describe('Check books with Other entries', () => {
  it('passes on sound books and finds Other entries that look the same', () => {
    purchase(seller)
    const car = other(seller)
    pay(seller)
    other(buyer, { date: '2026-12-20', side: 'Dr', assetEntryId: car.id, amountPaisa: 650000000, description: 'Car' })
    other(buyer, { date: '2026-12-21', kind: 'other', side: 'Cr', amountPaisa: 1000000, description: 'Transport' })
    const report = checks.checkBooks(db, '2026-12-31')
    for (const c of report.checks) expect([c.key, c.ok, c.items]).toEqual([c.key, true, []])

    expect(checks.similar(db, { kind: 'other', side: 'Cr', partyId: buyer, amountPaisa: 1000000, date: '2026-12-21' })).toHaveLength(1)
    other(buyer, { date: '2026-12-21', kind: 'other', side: 'Cr', amountPaisa: 1000000, description: 'Transport' })
    const doubles = checks.checkBooks(db, '2026-12-31').checks.find((c) => c.key === 'doubles')!
    expect(doubles.ok).toBe(false)
    expect(doubles.items.map((i) => i.ref?.kind)).toEqual(['other', 'other'])
    expect(doubles.items[0]!.text).toContain('We owe Demo Traders')
  })

  it('the same Save sent twice is saved once', () => {
    const a = records.createOther(db, { date: '2026-11-19', partyId: seller, mode: null, side: 'Cr', kind: 'asset', assetEntryId: null, amountPaisa: 1, description: 'Car', saveKey: 'key-other-1' }, null)
    const b = records.createOther(db, { date: '2026-11-19', partyId: seller, mode: null, side: 'Cr', kind: 'asset', assetEntryId: null, amountPaisa: 1, description: 'Car', saveKey: 'key-other-1' }, null)
    expect(b.id).toBe(a.id)
  })
})

describe('upgrading a schema 9 database', () => {
  it('keeps every payment and its id, and allows the Other account', () => {
    const old = new Database(':memory:')
    for (const m of MIGRATIONS.slice(0, 9)) old.exec(m)
    old.pragma('user_version = 9')
    old.exec(`INSERT INTO parties (id, name, is_supplier) VALUES (5, 'Old Party', 1)`)
    old.exec(`INSERT INTO payments (id, direction, account, date, party_id, amount_paisa, mode, save_key) VALUES (7, 'paid', 'trade', '2026-01-01', 5, 100, 'cash', 'k1')`)
    old.exec(`INSERT INTO payments (id, direction, account, date, party_id, amount_paisa, mode, against_payment_id) VALUES (9, 'paid', 'trade', '2026-01-02', 5, 200, 'cash', 7)`)
    configure(old)
    migrate(old)
    expect(old.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length)
    expect(old.prepare('SELECT id, amount_paisa, save_key, against_payment_id FROM payments ORDER BY id').all()).toEqual([
      { id: 7, amount_paisa: 100, save_key: 'k1', against_payment_id: null },
      { id: 9, amount_paisa: 200, save_key: null, against_payment_id: 7 }
    ])
    old.exec(`INSERT INTO payments (direction, account, date, party_id, amount_paisa, mode) VALUES ('paid', 'other', '2026-01-03', 5, 300, 'cash')`)
    expect(() => old.exec(`INSERT INTO payments (direction, account, date, party_id, amount_paisa, mode) VALUES ('paid', 'nope', '2026-01-03', 5, 1, 'cash')`)).toThrow()
    // the unique save key still holds
    expect(() => old.exec(`INSERT INTO payments (direction, account, date, party_id, amount_paisa, mode, save_key) VALUES ('paid', 'trade', '2026-01-03', 5, 1, 'cash', 'k1')`)).toThrow()
    // investor profits still point at payments
    expect((old.pragma('foreign_key_list(investor_profits)') as { table: string }[]).some((f) => f.table === 'payments')).toBe(true)
    // the parties keep their ids and types; none is an Other account
    expect(old.prepare('SELECT id, name, is_supplier, is_account FROM parties').all()).toEqual([{ id: 5, name: 'Old Party', is_supplier: 1, is_account: 0 }])
    // and the tables that point at parties still do
    for (const t of ['trade_entries', 'payments', 'party_openings', 'other_entries']) {
      expect((old.pragma(`foreign_key_list(${t})`) as { table: string }[]).some((x) => x.table === 'parties')).toBe(true)
    }
    expect(old.pragma('foreign_key_check')).toEqual([])
  })
})

describe('Other accounts (not trading parties)', () => {
  it('are their own type, and only that', () => {
    const loan = records.createParty(db, { ...partyInput('Car loan', 'account'), types: ['account'], openings: {} })
    expect(loan.types).toEqual(['account'])
    expect(() => records.createParty(db, { ...partyInput('Mixed', 'account'), types: ['account', 'supplier'], openings: {} })).toThrow(
      /Other account cannot also/
    )
    // not a supplier or customer: no purchases or cloth payments
    expect(() => purchase(loan.id)).toThrow(/not set up as a supplier/)
    expect(() => pay(loan.id, { account: 'trade' })).toThrow(/not set up as a supplier/)
  })

  it('carry Other entries and payments For: Other, on their own lines of the Balance Sheet and Dashboard', () => {
    const loan = party('Car loan', ['account'])
    purchase(seller) // we owe the mill Rs 100,000
    other(loan) // the car, bought on the loan: we owe the loan Rs 6,200,000
    pay(loan) // Rs 2,000,000 paid back
    const r = row(loan)
    expect(r.balances).toEqual({ supplier: 0, customer: 0, investor: 0, other: -420000000 })
    expect(reports.partyLedger(db, loan, undefined, undefined, undefined, 'other').closingPaisa).toBe(-420000000)

    const bs = statements.balanceSheet(db, '2026-12-31')
    expect(bs).toMatchObject({
      payablePaisa: 10000000,
      payableCount: 1,
      accountsPayablePaisa: 420000000,
      accountsPayableCount: 1,
      accountsReceivablePaisa: 0,
      fixedAssetsPaisa: 620000000
    })
    expect(bs.totalLiabilitiesPaisa).toBe(10000000 + 420000000)
    const d = statements.dashboard(db, '2026-12-31')
    expect(d).toMatchObject({ payablePaisa: 10000000, accountsPayablePaisa: 420000000, accountsPayableCount: 1 })
    expect(d.topPayable.map((p) => p.name)).toEqual(['Demo Mills'])
    const tb = statements.trialBalance(db, '2026-12-31')
    expect(tb.totalDebitPaisa).toBe(tb.totalCreditPaisa)
    expect(tb.lines.find((l) => l.account === 'Car loan (Other)')).toMatchObject({ creditPaisa: 420000000 })
    for (const c of checks.checkBooks(db, '2026-12-31').checks) expect([c.key, c.ok, c.items]).toEqual([c.key, true, []])
  })
})

describe('Other entries with no party: paid or received at once', () => {
  it('need how they were paid, and only then', () => {
    expect(() => other(null)).toThrow(/how it was paid/)
    expect(() => other(seller, { mode: 'cash' })).toThrow(/not paid at once/)
    const e = other(null, { mode: 'cash', amountPaisa: 45000000, description: 'Generator' })
    expect(e).toMatchObject({ partyId: null, partyName: null, mode: 'cash' })
  })

  it('move cash or bank at once, and are on the statements but no party', () => {
    saveSettings(db, { ...getSettings(db), openingCashPaisa: 100000000, openingBankPaisa: 100000000 })
    const gen = other(null, { mode: 'cash', date: '2026-12-01', amountPaisa: 45000000, description: 'Generator' })
    other(null, { mode: 'bank', date: '2026-12-02', kind: 'other', side: 'Dr', amountPaisa: 2000000, description: 'Commission' })
    other(null, { mode: 'cash', date: '2026-12-03', kind: 'other', side: 'Cr', amountPaisa: 500000, description: 'Tea' })
    other(null, { mode: 'bank', date: '2026-12-20', side: 'Dr', assetEntryId: gen.id, amountPaisa: 40000000, description: 'Generator sold' })

    const cash = statements.cashBook(db, undefined, undefined, 'cash')
    expect(cash.rows.map((x) => [x.source, x.description, x.inPaisa, x.outPaisa])).toEqual([
      ['other', 'Fixed asset bought: Generator', 0, 45000000],
      ['other', 'Other expense: Tea', 0, 500000]
    ])
    expect(cash.closingPaisa).toBe(100000000 - 45500000)
    const bank = statements.cashBook(db, undefined, undefined, 'bank')
    expect(bank.closingPaisa).toBe(100000000 + 2000000 + 40000000)
    const d = statements.dashboard(db, '2026-12-31')
    expect([d.cashPaisa, d.bankPaisa]).toEqual([100000000 - 45500000, 142000000])

    const pl = statements.profitLoss(db, '2026-12-01', '2026-12-31')
    expect(pl).toMatchObject({ otherIncomePaisa: 2000000, otherExpensesPaisa: 500000, assetGainPaisa: -5000000 })
    expect(pl.assetSales[0]).toMatchObject({ partyName: null, pricePaisa: 40000000, costPaisa: 45000000 })
    // held until it was sold, with no party
    expect(statements.balanceSheet(db, '2026-12-10').fixedAssets).toMatchObject([{ description: 'Generator', partyName: null }])
    expect(reports.outstanding(db, '2026-12-31').rows.every((x) => x.balancePaisa === 0)).toBe(true)
    const tb = statements.trialBalance(db, '2026-12-31')
    expect(tb.totalDebitPaisa).toBe(tb.totalCreditPaisa)
    for (const c of checks.checkBooks(db, '2026-12-31').checks) expect([c.key, c.ok, c.items]).toEqual([c.key, true, []])
  })

  it('look the same when the side, amount and date match', () => {
    other(null, { mode: 'cash', kind: 'other', amountPaisa: 500000, description: 'Tea' })
    const q = { kind: 'other' as const, side: 'Cr' as const, partyId: null, amountPaisa: 500000, date: '2026-11-19' }
    expect(checks.similar(db, q)).toHaveLength(1)
    expect(checks.similar(db, q)[0]!.text).toContain('Paid (cash)')
    expect(checks.similar(db, { ...q, partyId: seller })).toEqual([])
  })
})
