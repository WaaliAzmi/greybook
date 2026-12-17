/**
 * 1.3.2: parties with several types and an opening per account, payments by account, profit owed
 * to investors, brokers, expenses, and the financial statements built from them.
 */
import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { configure, migrate, MIGRATIONS } from '../src/main/db/migrate'
import * as records from '../src/main/services/records'
import * as reports from '../src/main/services/reports'
import * as statements from '../src/main/services/statements'
import { getParty } from '../src/main/db/repos/parties'
import { saveSettings, getSettings } from '../src/main/db/repos/settings'
import type { PartyInput, PaymentAccount, PaymentInput, PartyType, TradeEntryInput } from '@shared/types'
import { partyInput } from './partyInput'
import { stockByQuality } from '@shared/statements'

let db: Database.Database
let quality: number

const party = (name: string, types: PartyType[], openings: PartyInput['openings'] = {}): number =>
  records.createParty(db, { ...partyInput(name, types[0]!), types, openings }).id

/** 1000 m at Rs 100 = Rs 100,000 (no GST unless asked) */
const entry = (kind: 'sale' | 'purchase', partyId: number, over: Partial<TradeEntryInput> = {}) =>
  records.createEntry(
    db,
    {
      kind,
      date: '2026-04-01',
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

const pay = (
  direction: 'received' | 'paid',
  account: PaymentAccount,
  partyId: number,
  amountPaisa: number,
  over: Partial<PaymentInput> = {}
) =>
  records.createPayment(
    db,
    { direction, account, date: '2026-04-10', partyId, amountPaisa, mode: 'bank', reference: null, againstLotNo: null, remarks: null, ...over },
    null
  )

beforeEach(() => {
  db = new Database(':memory:')
  configure(db)
  migrate(db)
  quality = records.createQuality(db, { name: 'Q' }).id
})

describe('upgrading a schema 5 book to schema 6', () => {
  it('turns each type into ticks, moves each opening to its account and keeps every balance', () => {
    const old = new Database(':memory:')
    for (const m of MIGRATIONS.slice(0, 5)) old.exec(m)
    old.pragma('user_version = 5')
    old.exec(`INSERT INTO parties (id, name, type, opening_balance_paisa, opening_side) VALUES
      (1, 'Mill', 'supplier', 1000, 'Cr'), (2, 'Shop', 'customer', 2000, 'Dr'),
      (3, 'Both Dr', 'both', 3000, 'Dr'), (4, 'Both Cr', 'both', 4000, 'Cr'),
      (5, 'Investor', 'investor', 5000, 'Cr'), (6, 'Plain', 'customer', 0, 'Dr')`)
    old.exec(`INSERT INTO payments (id, direction, date, party_id, amount_paisa, mode) VALUES
      (1, 'paid', '2026-01-02', 1, 100, 'cash'), (2, 'received', '2026-01-03', 5, 900, 'bank'),
      (3, 'paid', '2026-01-04', 5, 50, 'bank')`)
    const before = new Map(
      (old.prepare(`SELECT id, CASE opening_side WHEN 'Dr' THEN opening_balance_paisa ELSE -opening_balance_paisa END
        + COALESCE((SELECT SUM(CASE direction WHEN 'paid' THEN amount_paisa ELSE -amount_paisa END) FROM payments WHERE party_id = parties.id), 0) AS bal
        FROM parties`).all() as { id: number; bal: number }[]).map((r) => [r.id, r.bal])
    )

    configure(old)
    migrate(old)
    const p = (id: number) => getParty(old, id)!
    expect(p(1)).toMatchObject({ types: ['supplier'], openings: { supplier: { amountPaisa: 1000, side: 'Cr' } } })
    expect(p(3)).toMatchObject({ types: ['supplier', 'customer'], openings: { customer: { amountPaisa: 3000, side: 'Dr' } } })
    expect(p(4)).toMatchObject({ types: ['supplier', 'customer'], openings: { supplier: { amountPaisa: 4000, side: 'Cr' } } })
    expect(p(5)).toMatchObject({ types: ['investor'], openings: { investor: { amountPaisa: 5000, side: 'Cr' } } })
    expect(p(6).openings).toEqual({})
    expect(old.prepare('SELECT id, account FROM payments ORDER BY id').all()).toEqual([
      { id: 1, account: 'trade' },
      { id: 2, account: 'investor' },
      { id: 3, account: 'investor' }
    ])
    for (const r of reports.outstanding(old, '9999-12-31').rows) expect(r.balancePaisa).toBe(before.get(r.partyId))
    expect(old.pragma('foreign_key_check')).toEqual([])
  })
})

describe('a party with several types', () => {
  it('keeps a balance per account, all of them together, and a ledger for each', () => {
    const m = party('Mill & Investor', ['supplier', 'investor'], {
      supplier: { amountPaisa: 100000, side: 'Cr' },
      investor: { amountPaisa: 50000, side: 'Cr' }
    })
    entry('purchase', m) // we owe the mill Rs 100,000
    pay('paid', 'trade', m, 4000000) // paid Rs 40,000 for cloth
    pay('received', 'investor', m, 20000000) // Rs 200,000 capital in
    const row = reports.outstanding(db, '2026-12-31').rows.find((r) => r.partyId === m)!
    expect(row.balances).toEqual({ supplier: -100000 - 10000000 + 4000000, customer: 0, investor: -50000 - 20000000 })
    expect(row.balancePaisa).toBe(row.balances.supplier + row.balances.investor)

    const supplierView = reports.partyLedger(db, m, undefined, undefined, undefined, 'supplier')
    expect(supplierView.rows.map((r) => r.type)).toEqual(['Purchase', 'Payment'])
    expect(supplierView.closingPaisa).toBe(row.balances.supplier)
    const investorView = reports.partyLedger(db, m, undefined, undefined, undefined, 'investor')
    expect(investorView.rows.map((r) => r.type)).toEqual(['Payment'])
    expect(investorView.closingPaisa).toBe(row.balances.investor)
    const all = reports.partyLedger(db, m, undefined, undefined)
    expect(all.closingPaisa).toBe(row.balancePaisa)
    expect(() => reports.partyLedger(db, m, undefined, undefined, undefined, 'customer')).toThrow(/not set up as a customer/)
  })

  it('takes payments only on the accounts it has', () => {
    const s = party('Mill', ['supplier'])
    const i = party('Investor', ['investor'])
    expect(() => pay('received', 'trade', s, 100)).toThrow(/not set up as a customer/)
    expect(() => pay('paid', 'investor', s, 100)).toThrow(/not set up as an investor/)
    expect(() => pay('paid', 'trade', i, 100)).toThrow(/not set up as a supplier/)
    const p = pay('paid', 'trade', s, 100)
    expect(() => records.updatePayment(db, p.id, { ...p, account: 'investor' })).toThrow(/another account/)
  })
})

describe('profit owed to investors', () => {
  it('links profit owed and payments to a "Received for", and counts them in the balance', () => {
    const i = party('Investor', ['investor'])
    const capital = pay('received', 'investor', i, 50000000, { remarks: 'Lot 12' }) // Rs 500,000
    const profit = records.createProfit(
      db,
      { date: '2026-05-01', investorId: i, amountPaisa: 5000000, percentBp: 1000, againstPaymentId: capital.id, remarks: null },
      null
    )
    expect(profit.againstPayment).toEqual({ date: '2026-04-10', amountPaisa: 50000000, remarks: 'Lot 12' })
    pay('paid', 'investor', i, 20000000, { date: '2026-05-10', againstPaymentId: capital.id })

    const [row] = reports.receivedFor(db, i)
    expect(row).toEqual({
      paymentId: capital.id,
      date: '2026-04-10',
      remarks: 'Lot 12',
      receivedPaisa: 50000000,
      profitOwedPaisa: 5000000,
      paidPaisa: 20000000,
      leftPaisa: 35000000
    })
    const r = reports.investorReport(db, i, undefined, undefined)
    expect(r).toMatchObject({ receivedPaisa: 50000000, profitOwedPaisa: 5000000, paidPaisa: 20000000, closingPaisa: -35000000 })
    const later = reports.investorReport(db, i, '2026-05-05', undefined)
    expect(later.openingPaisa).toBe(-55000000)
    expect(later.closingPaisa).toBe(-35000000)
    expect(reports.partyLedger(db, i, undefined, undefined).rows.map((x) => x.type)).toEqual(['Payment', 'Profit owed', 'Payment'])

    expect(() => records.deletePayment(db, capital.id)).toThrow(/for this payment/)
    records.deleteProfit(db, profit.id)
    expect(reports.receivedFor(db, i)[0]!.profitOwedPaisa).toBe(0)
  })

  it('only on the same investor\'s received payment; a percent needs one', () => {
    const i = party('Investor', ['investor'])
    const j = party('Investor B', ['investor'])
    const fromJ = pay('received', 'investor', j, 1000)
    const base = { date: '2026-05-01', investorId: i, amountPaisa: 100, remarks: null }
    expect(() => records.createProfit(db, { ...base, againstPaymentId: fromJ.id }, null)).toThrow(/received from Investor/)
    expect(() => records.createProfit(db, { ...base, percentBp: 500 }, null)).toThrow(/needs a "Received for"/)
    const s = party('Mill', ['supplier'])
    expect(() => records.createProfit(db, { ...base, investorId: s }, null)).toThrow(/not set up as an investor/)
  })
})

describe('brokers', () => {
  it('are only paid, on their own account, and the payments are brokerage', () => {
    const b = party('Broker', ['broker'])
    const c = party('Shop', ['customer'])
    expect(() => records.createParty(db, { ...partyInput('Two', 'broker'), types: ['broker', 'customer'] })).toThrow(/broker cannot also be/)
    pay('paid', 'broker', b, 250000)
    expect(() => pay('received', 'broker', b, 100)).toThrow(/only paid/)
    expect(() => pay('paid', 'broker', c, 100)).toThrow(/not set up as a broker/)
    const row = reports.outstanding(db, '2026-12-31').rows.find((r) => r.partyId === b)!
    expect(row).toMatchObject({ brokerPaidPaisa: 250000, balancePaisa: 0 })
    expect(statements.profitLoss(db, undefined, undefined).brokeragePaisa).toBe(250000)
    expect(() => records.updateParty(db, b, { ...partyInput('Broker', 'customer') })).toThrow(/must stay a Broker/)
  })
})

describe('expenses', () => {
  it('categories: unique, brought back when added again, kept while used', () => {
    const rent = records.createExpenseCategory(db, { name: '  Rent ' })
    expect(rent.name).toBe('Rent')
    expect(() => records.createExpenseCategory(db, { name: 'rent' })).toThrow(/already exists/)
    const e = records.createExpense(
      db,
      { date: '2026-04-03', categoryId: rent.id, amountPaisa: 1500000, mode: 'cash', reference: null, remarks: 'April' },
      null
    )
    expect(e.categoryName).toBe('Rent')
    expect(() => records.deleteExpenseCategory(db, rent.id)).toThrow(/used on 1 expense/)
    records.updateExpenseCategory(db, rent.id, { name: 'Rent', isActive: false })
    expect(() =>
      records.createExpense(db, { date: '2026-04-04', categoryId: rent.id, amountPaisa: 1, mode: 'cash', reference: null, remarks: null }, null)
    ).toThrow(/inactive/)
    // an expense already in the category can still be changed
    expect(records.updateExpense(db, e.id, { ...e, amountPaisa: 1600000 }).amountPaisa).toBe(1600000)
    expect(records.createExpenseCategory(db, { name: 'RENT' }).isActive).toBe(true)
    expect(() =>
      records.createExpense(db, { date: '2026-04-04', categoryId: rent.id, amountPaisa: 1, mode: 'cheque', reference: null, remarks: null }, null)
    ).toThrow(/cheque number/)
  })
})

describe('financial statements', () => {
  /** Lot 1: 1000 m bought at Rs 100 (Rs 100,000 + 10% GST); 600 m sold at Rs 150 (Rs 90,000 + 10% GST). */
  function book(): { s: number; c: number; i: number; b: number } {
    const s = party('Mill', ['supplier'], { supplier: { amountPaisa: 1000000, side: 'Cr' } })
    const c = party('Shop', ['customer'])
    const i = party('Investor', ['investor'])
    const b = party('Broker', ['broker'])
    entry('purchase', s, { date: '2026-04-01', gstApplicable: true, gstRateBp: 1000 })
    entry('sale', c, { date: '2026-04-05', metersCm: 60000, ratePaisa: 15000, gstApplicable: true, gstRateBp: 1000 })
    entry('purchase', s, { date: '2026-04-06', lotNo: null, metersCm: 1000 }) // no lot: counts as used, Rs 1,000
    pay('paid', 'trade', s, 5000000, { mode: 'cash' })
    pay('received', 'trade', c, 9900000, { mode: 'bank' })
    pay('received', 'investor', i, 20000000, { mode: 'bank' })
    pay('paid', 'broker', b, 100000, { mode: 'cash' })
    records.createProfit(db, { date: '2026-04-20', investorId: i, amountPaisa: 300000, remarks: null }, null)
    const rent = records.createExpenseCategory(db, { name: 'Rent' })
    records.createExpense(db, { date: '2026-04-15', categoryId: rent.id, amountPaisa: 500000, mode: 'cash', reference: null, remarks: null }, null)
    return { s, c, i, b }
  }

  it('profit & loss: sales less cost of what was sold (stock per lot), expenses, brokerage, investors\' profit', () => {
    book()
    const pl = statements.profitLoss(db, '2026-04-01', '2026-04-30')
    // closing stock: lot 1 has 400 of 1000 m left at Rs 100 = Rs 40,000
    expect(pl).toMatchObject({
      salesPaisa: 9000000,
      openingStockPaisa: 0,
      purchasesPaisa: 10000000 + 100000,
      closingStockPaisa: 4000000,
      costOfSalesPaisa: 6100000,
      grossProfitPaisa: 2900000,
      expenses: [{ name: 'Rent', amountPaisa: 500000 }],
      expensesPaisa: 500000,
      brokeragePaisa: 100000,
      investorProfitPaisa: 300000,
      netProfitPaisa: 2900000 - 500000 - 100000 - 300000
    })
    // a later month starts with April's closing stock
    expect(statements.profitLoss(db, '2026-05-01', '2026-05-31').openingStockPaisa).toBe(4000000)
  })

  it('balance sheet: what is owed each way, stock and GST; cash and capital as one balancing figure', () => {
    book()
    const bs = statements.balanceSheet(db, '2026-04-30')
    expect(bs).toMatchObject({
      stockPaisa: 4000000,
      receivableFromCustomersPaisa: 0, // 99,000 sold with GST, 99,000 received
      payableToSuppliersPaisa: 1000000 + 11000000 + 100000 - 5000000,
      investorFundsPaisa: 20000000 + 300000,
      gstPayablePaisa: 0,
      gstRecoverablePaisa: 100000 // input 10,000 − output 9,000
    })
    expect(bs.balancingPaisa).toBe(bs.totalAssetsPaisa - bs.totalLiabilitiesPaisa)
  })

  it('trial balance: debits equal credits, with cash and bank from the opening in Settings', () => {
    book()
    saveSettings(db, { ...getSettings(db), openingCashPaisa: 2000000, openingBankPaisa: 0 })
    const tb = statements.trialBalance(db, '2026-04-30')
    expect(tb.totalDebitPaisa).toBe(tb.totalCreditPaisa)
    const line = (a: string) => tb.lines.find((l) => l.account === a)
    // cash: 20,000 opening − 50,000 paid − 1,000 broker − 5,000 rent = −36,000 (Cr)
    expect(line('Cash in hand')).toMatchObject({ debitPaisa: 0, creditPaisa: 3600000 })
    expect(line('Bank')).toMatchObject({ debitPaisa: 9900000 + 20000000 })
    // openings: mill Rs 10,000 Cr, cash Rs 20,000 Dr → capital Rs 10,000 Cr
    expect(line('Opening balances (capital)')).toMatchObject({ debitPaisa: 0, creditPaisa: 1000000 })
  })

  it('cash & bank book: by mode, with a running balance from the opening', () => {
    book()
    saveSettings(db, { ...getSettings(db), openingCashPaisa: 2000000, openingBankPaisa: 100 })
    const cash = statements.cashBook(db, undefined, undefined, 'cash')
    expect(cash.openingPaisa).toBe(2000000)
    expect(cash.rows.map((r) => [r.description, r.outPaisa])).toEqual([
      ['Paid to Mill', 5000000],
      ['Paid to Broker (broker)', 100000],
      ['Expense: Rent', 500000]
    ])
    expect(cash.closingPaisa).toBe(2000000 - 5600000)
    const bankFromMid = statements.cashBook(db, '2026-04-11', undefined, 'bank')
    expect(bankFromMid.openingPaisa).toBe(100 + 9900000 + 20000000)
    expect(bankFromMid.rows).toEqual([])
    expect(statements.cashBook(db, undefined, undefined, 'all').rows).toHaveLength(5)
  })

  it('GST summary by month, and the expense report', () => {
    book()
    entry('sale', party('Shop 2', ['customer']), { date: '2026-05-02', lotNo: 1, metersCm: 10000, gstApplicable: true, gstRateBp: 1000 })
    const g = statements.gstSummary(db, undefined, undefined)
    expect(g.months.map((m) => [m.month, m.outputGstPaisa, m.inputGstPaisa, m.netPaisa])).toEqual([
      ['2026-04', 900000, 1000000, -100000],
      ['2026-05', 100000, 0, 100000]
    ])
    expect(g.totals.netPaisa).toBe(0)
    const ex = statements.expenseReport(db, '2026-04-01', '2026-04-30', undefined)
    expect(ex).toMatchObject({ totalPaisa: 500000, byCategory: [{ name: 'Rent', count: 1, amountPaisa: 500000 }] })
  })

  it('dashboard: this month and year, balances as on the Balance Sheet, cash and bank, stock by quality', () => {
    const { s, i } = book()
    saveSettings(db, { ...getSettings(db), openingCashPaisa: 2000000, openingBankPaisa: 0 })
    const lawn = records.createQuality(db, { name: 'Lawn' }).id
    entry('purchase', s, { date: '2026-04-07', lotNo: 2, qualityId: lawn, metersCm: 50000 }) // 500 m, Rs 50,000, unsold
    const d = statements.dashboard(db, '2026-04-30')
    const bs = statements.balanceSheet(db, '2026-04-30')
    expect(d.month).toEqual(statements.profitLoss(db, '2026-04-01', '2026-04-30'))
    expect(d.year).toEqual(statements.profitLoss(db, '2025-07-01', '2026-04-30'))
    expect(d).toMatchObject({
      receivablePaisa: 0,
      payablePaisa: bs.payableToSuppliersPaisa,
      investorsPaisa: 20300000,
      topReceivable: [],
      topPayable: [{ partyId: s, name: 'Mill', amountPaisa: bs.payableToSuppliersPaisa }],
      topInvestors: [{ partyId: i, name: 'Investor', amountPaisa: 20300000 }],
      cashPaisa: 2000000 - 5600000,
      bankPaisa: 9900000 + 20000000,
      gstNetPaisa: -100000,
      stockCm: 40000 + 50000,
      stockPaisa: bs.stockPaisa
    })
    expect(d.stockByQuality).toEqual([
      { quality: 'Lawn', remainingCm: 50000, valuePaisa: 5000000 },
      { quality: 'Q', remainingCm: 40000, valuePaisa: 4000000 }
    ])
  })
})

describe('stock by quality', () => {
  it("shares each lot's stock among its qualities, adding up to the lot's value", () => {
    // lot 5: 600 m of A and 400 m of B for Rs 1,000 in all; 300 m of A and 100 m of B sold → 600 m left, Rs 600
    // lot 6: 100 m of C bought, 40 m sold as D (another quality): the 60 m left are C's
    const r = stockByQuality([
      { lotNo: 5, quality: 'A', purchasedNetCm: 60000, purchasedExGstPaisa: 60000, soldCm: 30000 },
      { lotNo: 5, quality: 'B', purchasedNetCm: 40000, purchasedExGstPaisa: 40000, soldCm: 10000 },
      { lotNo: 6, quality: 'C', purchasedNetCm: 10000, purchasedExGstPaisa: 10001, soldCm: 0 },
      { lotNo: 6, quality: 'D', purchasedNetCm: 0, purchasedExGstPaisa: 0, soldCm: 4000 },
      { lotNo: 7, quality: null, purchasedNetCm: 300, purchasedExGstPaisa: 1000, soldCm: 0 }
    ])
    expect(r.byQuality).toEqual([
      { quality: 'A', remainingCm: 30000, valuePaisa: 30000 },
      { quality: 'B', remainingCm: 30000, valuePaisa: 30000 },
      { quality: 'C', remainingCm: 6000, valuePaisa: 6001 },
      { quality: 'No quality', remainingCm: 300, valuePaisa: 1000 }
    ])
    expect(r.valuePaisa).toBe(r.byQuality.reduce((n, q) => n + q.valuePaisa, 0))
    expect(r.remainingCm).toBe(66300)
  })
})
