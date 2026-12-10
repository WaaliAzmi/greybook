/**
 * Validation + business rules for parties, purchase/sale entries and payments.
 * Totals are always recomputed here; whatever the screen sent is not trusted.
 */
import type Database from 'better-sqlite3'
import { calculateTrade } from '@shared/calc'
import type {
  InvestorShareInput,
  LotTotal,
  Party,
  PartyInput,
  PartyType,
  Payment,
  PaymentDirection,
  PaymentInput,
  TradeEntry,
  TradeEntryInput,
  TradeKind
} from '@shared/types'
import type { Quality } from '@shared/types'
import {
  attachInvestmentsSchema,
  firstIssue,
  lotTotalSchema,
  partySchema,
  paymentSchema,
  qualitySchema,
  tradeEntrySchema
} from '@shared/validation'
import { AppError, isSqliteError } from '../errors'
import * as parties from '../db/repos/parties'
import * as qualities from '../db/repos/qualities'
import * as entries from '../db/repos/entries'
import * as payments from '../db/repos/payments'
import * as investments from '../db/repos/investments'

const supplies = (t: PartyType): boolean => t === 'supplier' || t === 'both'
const buys = (t: PartyType): boolean => t === 'customer' || t === 'both'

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
  const usage = parties.partyUsage(db, id)
  const type = parsed.data.type
  if (existing.type === 'investor' && type !== 'investor' && (usage.hasPayments || usage.hasInvestments)) {
    throw new AppError('This investor has payments or purchases attached, so it must stay an Investor.')
  }
  if (existing.type !== 'investor' && type === 'investor' && usage.any) {
    throw new AppError('Only a party with no purchases, sales or payments can become an Investor. Add the investor as a new party.')
  }
  if (type === 'investor') return parties.updateParty(db, id, parsed.data)
  if (usage.asSupplier && !supplies(parsed.data.type)) {
    throw new AppError('This party has purchases or payments paid, so it must stay a Supplier (or Both).')
  }
  if (usage.asCustomer && !buys(parsed.data.type)) {
    throw new AppError('This party has sales or payments received, so it must stay a Customer (or Both).')
  }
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

/** The party must exist, be usable for this side, and be active unless it was already on the record. */
function checkParty(db: Database.Database, partyId: number, side: 'supplier' | 'customer', previousPartyId?: number): Party {
  const p = parties.getParty(db, partyId)
  if (!p) throw new AppError('Select a party from the list.')
  if (p.type === 'investor') {
    throw new AppError(`"${p.name}" is an investor. Purchases and sales need a supplier or customer; add investors to a purchase under Investors.`)
  }
  const ok = side === 'supplier' ? supplies(p.type) : buys(p.type)
  if (!ok) throw new AppError(`"${p.name}" is not set up as a ${side}.`)
  if (!p.isActive && p.id !== previousPartyId) throw new AppError(`"${p.name}" is inactive.`)
  return p
}

/** Payments: suppliers / customers as before; investors either way (capital in, returns out). */
function checkPaymentParty(db: Database.Database, partyId: number, direction: PaymentDirection, previousPartyId?: number): Party {
  const p = parties.getParty(db, partyId)
  if (!p) throw new AppError('Select a party from the list.')
  if (p.type !== 'investor') return checkParty(db, partyId, sideForDirection(direction), previousPartyId)
  if (!p.isActive && p.id !== previousPartyId) throw new AppError(`"${p.name}" is inactive.`)
  return p
}

/** Each investor must exist, be an investor, and be active unless already on this purchase. */
function checkInvestors(db: Database.Database, shares: InvestorShareInput[], previous: InvestorShareInput[] = []): void {
  for (const s of shares) {
    const p = parties.getParty(db, s.investorId)
    if (!p) throw new AppError('Select each investor from the list.')
    if (p.type !== 'investor') throw new AppError(`"${p.name}" is not set up as an investor.`)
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

function parseEntry(input: TradeEntryInput): TradeEntryInput {
  const parsed = tradeEntrySchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  return parsed.data
}

export function createEntry(db: Database.Database, input: TradeEntryInput, userId: number | null): TradeEntry {
  const e = parseEntry(input)
  checkParty(db, e.partyId, sideForKind(e.kind))
  checkQuality(db, e.qualityId)
  const shares = e.kind === 'purchase' ? (e.investors ?? []) : []
  checkInvestors(db, shares)
  return db.transaction(() => {
    const saved = entries.insertEntry(db, e, calculateTrade(e), userId)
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
  return db.transaction(() => {
    entries.updateEntry(db, id, e, calculateTrade(e))
    if (e.investors !== undefined && e.kind === 'purchase') investments.setEntryInvestors(db, id, e.investors)
    return entries.getEntry(db, id)!
  })()
}

/** Deleting a purchase also removes its investors' shares. */
export function deleteEntry(db: Database.Database, id: number): void {
  if (!entries.getEntry(db, id)) throw new AppError('Entry not found.')
  entries.deleteEntry(db, id)
}

/* ---------- Investors' shares in purchases ---------- */

function getInvestor(db: Database.Database, investorId: number): Party {
  const p = parties.getParty(db, investorId)
  if (!p || p.type !== 'investor') throw new AppError('Select an investor from the list.')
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

function parsePayment(input: PaymentInput): PaymentInput {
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

/** A payment paid to an investor against one of their received payments: check that payment. */
function checkAgainstPayment(db: Database.Database, p: PaymentInput, party: Party, selfId?: number): void {
  if (!p.againstPaymentId) return
  if (party.type !== 'investor') throw new AppError('Only a payment to an investor can be against a received payment.')
  const base = payments.getPayment(db, p.againstPaymentId)
  if (!base || base.id === selfId) throw new AppError('Select a received payment from the list.')
  if (base.direction !== 'received' || base.partyId !== p.partyId) {
    throw new AppError(`Select a payment received from ${party.name}.`)
  }
}

export function createPayment(db: Database.Database, input: PaymentInput, userId: number | null): Payment {
  const p = parsePayment(input)
  const party = checkPaymentParty(db, p.partyId, p.direction)
  checkAgainstPayment(db, p, party)
  return payments.insertPayment(db, p, userId)
}

export function updatePayment(db: Database.Database, id: number, input: PaymentInput): Payment {
  const p = parsePayment(input)
  const existing = payments.getPayment(db, id)
  if (!existing) throw new AppError('Payment not found.')
  if (existing.direction !== p.direction) throw new AppError('Cannot change the payment direction.')
  const party = checkPaymentParty(db, p.partyId, p.direction, existing.partyId)
  checkAgainstPayment(db, p, party, id)
  if (existing.direction === 'received' && p.partyId !== existing.partyId && payments.countPaidAgainst(db, id) > 0) {
    throw new AppError('Payments have been paid against this payment, so its party cannot change.')
  }
  return payments.updatePayment(db, id, p)
}

export function deletePayment(db: Database.Database, id: number): void {
  if (!payments.getPayment(db, id)) throw new AppError('Payment not found.')
  const against = payments.countPaidAgainst(db, id)
  if (against > 0) {
    throw new AppError(
      `${against} payment${against === 1 ? ' has' : 's have'} been paid against this payment. Delete ${against === 1 ? 'it' : 'them'} first.`
    )
  }
  payments.deletePayment(db, id)
}
