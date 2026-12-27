/**
 * Validation + business rules for parties, purchase/sale entries and payments.
 * Totals are always recomputed here; whatever the screen sent is not trusted.
 */
import type Database from 'better-sqlite3'
import { calculateTrade } from '@shared/calc'
import { formatDate } from '@shared/dates'
import type {
  EditableRecord,
  RecordRef,
  BillDetail,
  BillInput,
  Expense,
  ExpenseCategory,
  ExpenseInput,
  InvestorProfit,
  InvestorProfitInput,
  InvestorShareInput,
  FixedAsset,
  LotTotal,
  OtherEntry,
  OtherEntryInput,
  Party,
  PartyInput,
  PartyType,
  Payment,
  PaymentAccount,
  PaymentDirection,
  PaymentInput,
  TradeEntry,
  TradeEntryInput,
  TradeKind
} from '@shared/types'
import { PARTY_TYPE_LABEL, type Quality } from '@shared/types'
import {
  attachInvestmentsSchema,
  billSchema,
  expenseCategorySchema,
  expenseSchema,
  firstIssue,
  investorProfitSchema,
  lotTotalSchema,
  otherEntrySchema,
  partySchema,
  paymentSchema,
  qualitySchema,
  tradeEntrySchema,
  type ParsedTradeEntry
} from '@shared/validation'
import { AppError, isSqliteError } from '../errors'
import * as parties from '../db/repos/parties'
import * as qualities from '../db/repos/qualities'
import * as entries from '../db/repos/entries'
import * as payments from '../db/repos/payments'
import * as investments from '../db/repos/investments'
import * as profits from '../db/repos/profits'
import * as expenses from '../db/repos/expenses'
import * as bills from '../db/repos/bills'
import * as others from '../db/repos/others'

const is = (p: Party, t: PartyType): boolean => p.types.includes(t)

/** One record by kind and id, to open it for editing from a report. */
export function getRecord(db: Database.Database, ref: RecordRef): EditableRecord {
  const id = Number(ref?.id)
  if (!Number.isInteger(id) || id <= 0) throw new AppError('Record not found.')
  switch (ref.kind) {
    case 'entry': {
      const entry = entries.getEntry(db, id)
      if (entry) return { kind: 'entry', entry }
      break
    }
    case 'payment': {
      const payment = payments.getPayment(db, id)
      if (payment) return { kind: 'payment', payment }
      break
    }
    case 'profit': {
      const profit = profits.getProfit(db, id)
      if (profit) return { kind: 'profit', profit }
      break
    }
    case 'expense': {
      const expense = expenses.getExpense(db, id)
      if (expense) return { kind: 'expense', expense }
      break
    }
    case 'other': {
      const other = others.getOther(db, id)
      if (other) return { kind: 'other', other }
      break
    }
  }
  throw new AppError('Record not found. It may have been deleted.')
}
const article = (t: PartyType): string => (t === 'investor' ? 'an' : 'a')

/* ---------- Parties ---------- */

export function createParty(db: Database.Database, input: PartyInput): Party {
  const parsed = partySchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  if (parties.findPartyByName(db, parsed.data.name)) {
    throw new AppError(`A party named "${parsed.data.name}" already exists.`)
  }
  return parties.insertParty(db, parsed.data)
}

export function updateParty(db: Database.Database, id: number, input: PartyInput): Party {
  const parsed = partySchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  const existing = parties.getParty(db, id)
  if (!existing) throw new AppError('Party not found.')
  const clash = parties.findPartyByName(db, parsed.data.name)
  if (clash && clash.id !== id) throw new AppError(`A party named "${parsed.data.name}" already exists.`)
  // a type the party has records as can't be unticked
  const usage = parties.partyUsage(db, id)
  const types = parsed.data.types
  const keep = (used: boolean, t: PartyType, what: string): void => {
    if (used && !types.includes(t)) throw new AppError(`This party has ${what}, so it must stay ${article(t)} ${PARTY_TYPE_LABEL[t]}.`)
  }
  keep(usage.asSupplier, 'supplier', 'purchases or payments paid')
  keep(usage.asCustomer, 'customer', 'sales or payments received')
  keep(usage.asInvestor, 'investor', 'investor payments, profit owed or purchases attached')
  keep(usage.asBroker, 'broker', 'broker payments')
  return parties.updateParty(db, id, parsed.data)
}

export function deleteParty(db: Database.Database, id: number): void {
  if (parties.partyUsage(db, id).any) {
    throw new AppError('This party has transactions and cannot be deleted. Untick "Active" to hide it instead.')
  }
  try {
    parties.deleteParty(db, id)
  } catch (err) {
    if (isSqliteError(err, 'SQLITE_CONSTRAINT_FOREIGNKEY')) {
      throw new AppError('This party has transactions and cannot be deleted.')
    }
    throw err
  }
}

/** The party must exist, and be active unless it was already on the record (any type). */
function checkAnyParty(db: Database.Database, partyId: number, previousPartyId?: number): Party {
  const p = parties.getParty(db, partyId)
  if (!p) throw new AppError('Select a party from the list.')
  if (!p.isActive && p.id !== previousPartyId) throw new AppError(`"${p.name}" is inactive.`)
  return p
}

/** The party must exist, have this type, and be active unless it was already on the record. */
function checkParty(db: Database.Database, partyId: number, type: PartyType, previousPartyId?: number): Party {
  const p = parties.getParty(db, partyId)
  if (!p) throw new AppError('Select a party from the list.')
  if (!is(p, type)) throw new AppError(`"${p.name}" is not set up as ${article(type)} ${type}.`)
  if (!p.isActive && p.id !== previousPartyId) throw new AppError(`"${p.name}" is inactive.`)
  return p
}

/**
 * Payments: the account says who the party is to us. Trade: paid to a supplier, received from a
 * customer. Investor: either way (capital in, returns out). Broker: paid only. Other: any party,
 * either way (it settles the party's Other entries).
 */
function checkPaymentParty(
  db: Database.Database,
  partyId: number,
  direction: PaymentDirection,
  account: PaymentAccount,
  previousPartyId?: number
): Party {
  if (account === 'other') return checkAnyParty(db, partyId, previousPartyId)
  const type: PartyType = account === 'trade' ? sideForDirection(direction) : account
  return checkParty(db, partyId, type, previousPartyId)
}

/** Each investor must exist, be an investor, and be active unless already on this purchase. */
function checkInvestors(db: Database.Database, shares: InvestorShareInput[], previous: InvestorShareInput[] = []): void {
  for (const s of shares) {
    const p = parties.getParty(db, s.investorId)
    if (!p) throw new AppError('Select each investor from the list.')
    if (!is(p, 'investor')) throw new AppError(`"${p.name}" is not set up as an investor.`)
    if (!p.isActive && !previous.some((x) => x.investorId === p.id)) throw new AppError(`"${p.name}" is inactive.`)
  }
}

const sideForKind = (k: TradeKind): 'supplier' | 'customer' => (k === 'purchase' ? 'supplier' : 'customer')
const sideForDirection = (d: PaymentDirection): 'supplier' | 'customer' => (d === 'paid' ? 'supplier' : 'customer')

/* ---------- Qualities ---------- */

export function createQuality(db: Database.Database, input: { name: string }): Quality {
  const parsed = qualitySchema.safeParse({ name: input.name, isActive: true })
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  const existing = qualities.findQualityByName(db, parsed.data.name)
  if (existing) {
    if (existing.isActive) throw new AppError(`Quality "${existing.name}" already exists.`)
    // a hidden quality with the same name: bring it back instead of making a duplicate
    return qualities.updateQuality(db, existing.id, parsed.data.name, true)
  }
  return qualities.insertQuality(db, parsed.data.name)
}

/** Renaming changes the name on every entry that uses this quality. */
export function updateQuality(db: Database.Database, id: number, input: { name: string; isActive: boolean }): Quality {
  const parsed = qualitySchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  if (!qualities.getQuality(db, id)) throw new AppError('Quality not found.')
  const clash = qualities.findQualityByName(db, parsed.data.name)
  if (clash && clash.id !== id) throw new AppError(`Quality "${clash.name}" already exists.`)
  return qualities.updateQuality(db, id, parsed.data.name, parsed.data.isActive)
}

export function deleteQuality(db: Database.Database, id: number): void {
  const q = qualities.getQuality(db, id)
  if (!q) throw new AppError('Quality not found.')
  if (q.entryCount > 0) {
    throw new AppError(
      `"${q.name}" is used on ${q.entryCount} entr${q.entryCount === 1 ? 'y' : 'ies'} and cannot be deleted. Untick "Active" to hide it instead.`
    )
  }
  qualities.deleteQuality(db, id)
}

/** Every purchase / sale needs a quality that exists and is active (unless it was already on the record). */
function checkQuality(db: Database.Database, qualityId: number | null, previousQualityId?: number | null): void {
  if (qualityId === null) throw new AppError('Select a quality.')
  const q = qualities.getQuality(db, qualityId)
  if (!q) throw new AppError('Select a quality from the list.')
  if (!q.isActive && q.id !== previousQualityId) throw new AppError(`Quality "${q.name}" is inactive.`)
}

/* ---------- Purchase / Sale entries ---------- */

function parseEntry(input: TradeEntryInput): ParsedTradeEntry {
  const parsed = tradeEntrySchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  return parsed.data
}

/**
 * The record already saved with this save key, if any: the same Save sent again (its answer was
 * lost, e.g. on a slow connection) gets that record back instead of making a second copy.
 */
function savedWith(
  db: Database.Database,
  table: 'trade_entries' | 'payments' | 'expenses' | 'other_entries',
  key: string | undefined
): number | null {
  if (!key) return null
  const r = db.prepare(`SELECT id FROM ${table} WHERE save_key = ?`).get(key) as { id: number } | undefined
  return r?.id ?? null
}

export function createEntry(db: Database.Database, input: TradeEntryInput, userId: number | null): TradeEntry {
  const e = parseEntry(input)
  const again = savedWith(db, 'trade_entries', e.saveKey)
  if (again !== null) return entries.getEntry(db, again)!
  checkParty(db, e.partyId, sideForKind(e.kind))
  checkQuality(db, e.qualityId)
  const shares = e.kind === 'purchase' ? (e.investors ?? []) : []
  checkInvestors(db, shares)
  checkStockFrom(db, e)
  return db.transaction(() => {
    const saved = entries.insertEntry(db, e, calculateTrade(e), userId)
    bills.markRevised(db, [saved.billId])
    if (shares.length === 0) return saved
    investments.setEntryInvestors(db, saved.id, shares)
    return entries.getEntry(db, saved.id)!
  })()
}

export function updateEntry(db: Database.Database, id: number, input: TradeEntryInput): TradeEntry {
  const e = parseEntry(input)
  const existing = entries.getEntry(db, id)
  if (!existing) throw new AppError('Entry not found.')
  if (existing.kind !== e.kind) throw new AppError('Cannot change a purchase into a sale or vice versa.')
  checkParty(db, e.partyId, sideForKind(e.kind), existing.partyId)
  checkQuality(db, e.qualityId, existing.qualityId)
  // investors omitted = leave them as they are (they may have been attached from the Investors screen)
  if (e.investors !== undefined) checkInvestors(db, e.investors, existing.investors)
  checkPickedBill(db, existing, e)
  checkStockFrom(db, e, id)
  return db.transaction(() => {
    entries.updateEntry(db, id, e, calculateTrade(e))
    if (e.investors !== undefined && e.kind === 'purchase') investments.setEntryInvestors(db, id, e.investors)
    const saved = entries.getEntry(db, id)!
    bills.markRevised(db, [existing.billId, saved.billId])
    return saved
  })()
}

/** A sale's "Stock from" is a purchase dated on or before it. */
function checkStockFrom(db: Database.Database, e: ParsedTradeEntry, saleId?: number): void {
  if (e.kind !== 'sale' || !e.stockFromEntryId) return
  const p = e.stockFromEntryId === saleId ? undefined : entries.getEntry(db, e.stockFromEntryId)
  if (!p || p.kind !== 'purchase') throw new AppError('"Stock from" must be a purchase.')
  if (p.date > e.date) throw new AppError('"Stock from" must be a purchase dated on or before the sale.')
}

/** Deleting a purchase also removes its investors' shares. */
export function deleteEntry(db: Database.Database, id: number): void {
  const existing = entries.getEntry(db, id)
  if (!existing) throw new AppError('Entry not found.')
  db.transaction(() => {
    entries.deleteEntry(db, id)
    bills.markRevised(db, [existing.billId])
  })()
}

/**
 * An entry picked onto a bill stays with that bill's party, keeps a rate, and gets no Reference
 * (a Reference has its own bill); cancel the bill first. Entries on a Reference bill may change:
 * the bill shows them as they are now.
 */
function checkPickedBill(db: Database.Database, existing: TradeEntry, e: ParsedTradeEntry): void {
  if (!existing.billId) return
  const bill = bills.getBill(db, existing.billId)
  if (!bill || bill.reference !== null) return
  const billNo = bill.billNo
  if (e.partyId !== existing.partyId) throw new AppError(`This entry is on bill ${billNo}. Cancel the bill to change its party.`)
  if (e.reference) throw new AppError(`This entry is on bill ${billNo}. Cancel the bill to give it a Reference.`)
  if (e.ratePaisa === null) throw new AppError(`This entry is on bill ${billNo}. Cancel the bill to remove its rate.`)
}

/* ---------- Bills ---------- */

export function getBillDetail(db: Database.Database, id: number): BillDetail {
  const bill = bills.getBill(db, id)
  if (!bill) throw new AppError('Bill not found.')
  return { ...bill, party: parties.getParty(db, bill.partyId)!, lines: bills.billLines(db, id) }
}

/**
 * A bill for one party: its Reference (the Reference's rated entries, later waves joining), or
 * entries without a Reference picked by hand. Every entry needs a rate; an entry is on one open
 * bill at most. Numbers run on per kind and are never reused.
 */
export function createBill(db: Database.Database, input: BillInput, userId: number | null): BillDetail {
  const parsed = billSchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  const b = parsed.data
  const party = parties.getParty(db, b.partyId)
  const side = sideForKind(b.kind)
  if (!party) throw new AppError('Select a party from the list.')
  if (!is(party, side)) throw new AppError(`"${party.name}" is not set up as ${article(side)} ${side}.`)
  if (b.reference) {
    const reference = b.reference
    const open = bills.openReferenceBill(db, b.kind, party.id, reference)
    if (open) throw new AppError(`Reference "${reference}" already has bill ${open.billNo}.`)
    const list = entries.listEntries(db, { kind: b.kind, partyId: party.id, reference })
    if (list.length === 0) throw new AppError(`${party.name} has no entries with Reference "${reference}".`)
    if (!list.some((x) => x.ratePaisa !== null)) {
      throw new AppError(`No entry of Reference "${reference}" has a rate yet.`)
    }
  } else {
    for (const entryId of b.entryIds) {
      const x = entries.getEntry(db, entryId)
      if (!x || x.kind !== b.kind || x.partyId !== party.id) throw new AppError(`Select entries of ${party.name} from the list.`)
      const what = `The entry of ${formatDate(x.date)}`
      if (x.reference) throw new AppError(`${what} has Reference "${x.reference}": bill it by its Reference.`)
      if (x.ratePaisa === null) throw new AppError(`${what} has no rate yet.`)
      if (x.billNo) throw new AppError(`${what} is already on bill ${x.billNo}.`)
    }
  }
  const id = db.transaction(() =>
    bills.insertBill(
      db,
      { kind: b.kind, number: bills.nextNumber(db, b.kind), partyId: party.id, reference: b.reference, date: b.date },
      b.reference ? [] : b.entryIds,
      userId
    )
  )()
  return getBillDetail(db, id)
}

/** A cancelled bill keeps its number (never reused) and frees its entries for another bill. */
export function cancelBill(db: Database.Database, id: number): BillDetail {
  const bill = bills.getBill(db, id)
  if (!bill) throw new AppError('Bill not found.')
  if (bill.cancelledAt) throw new AppError(`Bill ${bill.billNo} is already cancelled.`)
  bills.cancelBill(db, id)
  return getBillDetail(db, id)
}

/* ---------- Investors' shares in purchases ---------- */

function getInvestor(db: Database.Database, investorId: number): Party {
  const p = parties.getParty(db, investorId)
  if (!p || !is(p, 'investor')) throw new AppError('Select an investor from the list.')
  return p
}

/**
 * Attach purchases to an investor, or change the investor's share of purchases already attached.
 * Each purchase's investors together may hold at most 100%.
 */
export function attachInvestments(
  db: Database.Database,
  input: { investorId: number; items: { entryId: number; shareBp: number }[] }
): void {
  const parsed = attachInvestmentsSchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  const { investorId, items } = parsed.data
  const investor = getInvestor(db, investorId)
  db.transaction(() => {
    for (const item of items) {
      const e = entries.getEntry(db, item.entryId)
      if (!e) throw new AppError('Purchase not found.')
      if (e.kind !== 'purchase') throw new AppError('Investors can only be attached to purchases.')
      const already = e.investors.some((x) => x.investorId === investorId)
      if (!investor.isActive && !already) throw new AppError(`"${investor.name}" is inactive.`)
      const others = investments.otherShares(db, e.id, investorId)
      if (others + item.shareBp > 10000) {
        const left = (10000 - others) / 100
        const lot = e.lotNo ? `Lot ${e.lotNo}` : `the purchase of ${e.date}`
        throw new AppError(
          left > 0
            ? `Only ${left}% of ${lot} (${e.partyName}) is left for this investor.`
            : `${lot} (${e.partyName}) is already fully funded by other investors.`
        )
      }
      investments.upsertShare(db, e.id, investorId, item.shareBp)
    }
  })()
}

export function detachInvestment(db: Database.Database, input: { investorId: number; entryId: number }): void {
  getInvestor(db, input.investorId)
  if (!investments.removeShare(db, input.entryId, input.investorId)) {
    throw new AppError('This purchase is not attached to the investor.')
  }
}

/* ---------- Payments ---------- */

function parsePayment(input: PaymentInput): PaymentInput & { account: PaymentAccount } {
  const parsed = paymentSchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  return parsed.data
}

/** A party's total on a lot and what has been paid against it, for the payment form's Percent field. */
export function paymentLotTotal(
  db: Database.Database,
  input: { partyId: number; lotNo: number; direction: PaymentDirection; excludeId?: number }
): LotTotal {
  const parsed = lotTotalSchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  const { partyId, lotNo, direction, excludeId } = parsed.data
  return payments.lotTotal(db, partyId, lotNo, direction, excludeId)
}

/** A "Received for" link (payment paid, or profit owed): one of this investor's received payments. */
function checkReceivedFor(db: Database.Database, againstPaymentId: number | null | undefined, investor: Party, selfId?: number): void {
  if (!againstPaymentId) return
  const base = payments.getPayment(db, againstPaymentId)
  if (!base || base.id === selfId) throw new AppError('Select a received payment from the list.')
  if (base.direction !== 'received' || base.account !== 'investor' || base.partyId !== investor.id) {
    throw new AppError(`Select a payment received from ${investor.name}.`)
  }
}

export function createPayment(db: Database.Database, input: PaymentInput, userId: number | null): Payment {
  const p = parsePayment(input)
  const again = savedWith(db, 'payments', p.saveKey)
  if (again !== null) return payments.getPayment(db, again)!
  const party = checkPaymentParty(db, p.partyId, p.direction, p.account)
  checkReceivedFor(db, p.againstPaymentId, party)
  return payments.insertPayment(db, p, userId)
}

export function updatePayment(db: Database.Database, id: number, input: PaymentInput): Payment {
  const p = parsePayment(input)
  const existing = payments.getPayment(db, id)
  if (!existing) throw new AppError('Payment not found.')
  if (existing.direction !== p.direction) throw new AppError('Cannot change the payment direction.')
  if (existing.account !== p.account) throw new AppError('Cannot move a payment to another account.')
  const party = checkPaymentParty(db, p.partyId, p.direction, p.account, existing.partyId)
  checkReceivedFor(db, p.againstPaymentId, party, id)
  if (existing.direction === 'received' && p.partyId !== existing.partyId && payments.countPaidAgainst(db, id) > 0) {
    throw new AppError('Payments or profit owed are recorded for this payment, so its party cannot change.')
  }
  return payments.updatePayment(db, id, p)
}

export function deletePayment(db: Database.Database, id: number): void {
  if (!payments.getPayment(db, id)) throw new AppError('Payment not found.')
  const against = payments.countPaidAgainst(db, id)
  if (against > 0) {
    throw new AppError(
      `${against} payment${against === 1 ? '' : 's'} or profit owed record${against === 1 ? ' is' : 's are'} for this payment. Delete ${against === 1 ? 'it' : 'them'} first.`
    )
  }
  payments.deletePayment(db, id)
}

/* ---------- Investors: profit owed ---------- */

function parseProfit(input: InvestorProfitInput): InvestorProfitInput {
  const parsed = investorProfitSchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  return parsed.data
}

export function createProfit(db: Database.Database, input: InvestorProfitInput, userId: number | null): InvestorProfit {
  const x = parseProfit(input)
  const investor = checkParty(db, x.investorId, 'investor')
  checkReceivedFor(db, x.againstPaymentId, investor)
  return profits.insertProfit(db, x, userId)
}

export function updateProfit(db: Database.Database, id: number, input: InvestorProfitInput): InvestorProfit {
  const x = parseProfit(input)
  const existing = profits.getProfit(db, id)
  if (!existing) throw new AppError('Profit owed record not found.')
  const investor = checkParty(db, x.investorId, 'investor', existing.investorId)
  checkReceivedFor(db, x.againstPaymentId, investor)
  return profits.updateProfit(db, id, x)
}

export function deleteProfit(db: Database.Database, id: number): void {
  if (!profits.getProfit(db, id)) throw new AppError('Profit owed record not found.')
  profits.deleteProfit(db, id)
}

/* ---------- Expenses ---------- */

export function createExpenseCategory(db: Database.Database, input: { name: string }): ExpenseCategory {
  const parsed = expenseCategorySchema.safeParse({ name: input.name, isActive: true })
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  const existing = expenses.findCategoryByName(db, parsed.data.name)
  if (existing) {
    if (existing.isActive) throw new AppError(`Category "${existing.name}" already exists.`)
    return expenses.updateCategory(db, existing.id, parsed.data.name, true)
  }
  return expenses.insertCategory(db, parsed.data.name)
}

export function updateExpenseCategory(
  db: Database.Database,
  id: number,
  input: { name: string; isActive: boolean }
): ExpenseCategory {
  const parsed = expenseCategorySchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  if (!expenses.getCategory(db, id)) throw new AppError('Category not found.')
  const clash = expenses.findCategoryByName(db, parsed.data.name)
  if (clash && clash.id !== id) throw new AppError(`Category "${clash.name}" already exists.`)
  return expenses.updateCategory(db, id, parsed.data.name, parsed.data.isActive)
}

export function deleteExpenseCategory(db: Database.Database, id: number): void {
  const category = expenses.getCategory(db, id)
  if (!category) throw new AppError('Category not found.')
  if (category.expenseCount > 0) {
    throw new AppError(
      `"${category.name}" is used on ${category.expenseCount} expense${category.expenseCount === 1 ? '' : 's'} and cannot be deleted. Untick "Active" to hide it instead.`
    )
  }
  expenses.deleteCategory(db, id)
}

function parseExpense(db: Database.Database, input: ExpenseInput, previousCategoryId?: number): ExpenseInput {
  const parsed = expenseSchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  const category = expenses.getCategory(db, parsed.data.categoryId)
  if (!category) throw new AppError('Select a category from the list.')
  if (!category.isActive && category.id !== previousCategoryId) throw new AppError(`Category "${category.name}" is inactive.`)
  if (parsed.data.mode === 'cheque' && !parsed.data.reference) throw new AppError('Enter the cheque number.')
  return parsed.data
}

export function createExpense(db: Database.Database, input: ExpenseInput, userId: number | null): Expense {
  const again = savedWith(db, 'expenses', input.saveKey)
  if (again !== null) return expenses.getExpense(db, again)!
  return expenses.insertExpense(db, parseExpense(db, input), userId)
}

export function updateExpense(db: Database.Database, id: number, input: ExpenseInput): Expense {
  const existing = expenses.getExpense(db, id)
  if (!existing) throw new AppError('Expense not found.')
  return expenses.updateExpense(db, id, parseExpense(db, input, existing.categoryId))
}

export function deleteExpense(db: Database.Database, id: number): void {
  if (!expenses.getExpense(db, id)) throw new AppError('Expense not found.')
  expenses.deleteExpense(db, id)
}

/* ---------- Other entries: amounts that are not for cloth, owed by a party or paid at once ---------- */

function parseOther(input: OtherEntryInput): OtherEntryInput {
  const parsed = otherEntrySchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  return parsed.data
}

/**
 * A fixed asset sold must name an asset bought (a Cr asset entry) that no other entry has sold,
 * dated on or before the sale. An asset bought that has been sold stays an asset bought, dated on
 * or before its sale.
 */
function checkAsset(db: Database.Database, e: OtherEntryInput, selfId?: number): void {
  if (e.kind === 'asset' && e.side === 'Dr') {
    const bought = e.assetEntryId ? others.getOther(db, e.assetEntryId) : null
    if (!bought || bought.id === selfId || bought.kind !== 'asset' || bought.side !== 'Cr') {
      throw new AppError('Select the asset sold from the list.')
    }
    if (bought.soldById !== null && bought.soldById !== selfId) throw new AppError(`"${bought.description}" is already sold.`)
    if (e.date < bought.date) throw new AppError(`"${bought.description}" was bought on ${formatDate(bought.date)}: it can't be sold before that.`)
  }
  if (selfId === undefined) return
  const existing = others.getOther(db, selfId)
  if (existing?.soldById) {
    const sale = others.getOther(db, existing.soldById)!
    if (e.kind !== 'asset' || e.side !== 'Cr') {
      throw new AppError(`This asset was sold on ${formatDate(sale.date)}. Delete that sale first to change what this entry is for.`)
    }
    if (e.date > sale.date) throw new AppError(`This asset was sold on ${formatDate(sale.date)}: it can't be bought after that.`)
  }
}

export function createOther(db: Database.Database, input: OtherEntryInput, userId: number | null): OtherEntry {
  const e = parseOther(input)
  const again = savedWith(db, 'other_entries', e.saveKey)
  if (again !== null) return others.getOther(db, again)!
  if (e.partyId !== null) checkAnyParty(db, e.partyId)
  checkAsset(db, e)
  return others.insertOther(db, e, userId)
}

export function updateOther(db: Database.Database, id: number, input: OtherEntryInput): OtherEntry {
  const e = parseOther(input)
  const existing = others.getOther(db, id)
  if (!existing) throw new AppError('Other entry not found.')
  if (e.partyId !== null) checkAnyParty(db, e.partyId, existing.partyId ?? undefined)
  checkAsset(db, e, id)
  return others.updateOther(db, id, e)
}

export function deleteOther(db: Database.Database, id: number): void {
  const existing = others.getOther(db, id)
  if (!existing) throw new AppError('Other entry not found.')
  if (existing.soldById) {
    const sale = others.getOther(db, existing.soldById)!
    throw new AppError(`This asset was sold on ${formatDate(sale.date)}. Delete that sale first.`)
  }
  others.deleteOther(db, id)
}

/** Fixed assets bought and not sold, for an asset sale's "Asset sold" (saleId: also the one it sold). */
export function otherAssets(db: Database.Database, input: { saleId?: number }): FixedAsset[] {
  const saleId = input?.saleId
  return others.assetsHeld(db, Number.isInteger(saleId) && saleId! > 0 ? saleId : undefined)
}
