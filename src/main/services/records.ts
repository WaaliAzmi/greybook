/**
 * Validation + business rules for parties, purchase/sale entries and payments.
 * Totals are always recomputed here; whatever the screen sent is not trusted.
 */
import type Database from 'better-sqlite3'
import { calculateTrade } from '@shared/calc'
import type {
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
import { firstIssue, partySchema, paymentSchema, qualitySchema, tradeEntrySchema } from '@shared/validation'
import { AppError, isSqliteError } from '../errors'
import * as parties from '../db/repos/parties'
import * as qualities from '../db/repos/qualities'
import * as entries from '../db/repos/entries'
import * as payments from '../db/repos/payments'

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
  const ok = side === 'supplier' ? supplies(p.type) : buys(p.type)
  if (!ok) throw new AppError(`"${p.name}" is not set up as a ${side}.`)
  if (!p.isActive && p.id !== previousPartyId) throw new AppError(`"${p.name}" is inactive.`)
  return p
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
  return entries.insertEntry(db, e, calculateTrade(e), userId)
}

export function updateEntry(db: Database.Database, id: number, input: TradeEntryInput): TradeEntry {
  const e = parseEntry(input)
  const existing = entries.getEntry(db, id)
  if (!existing) throw new AppError('Entry not found.')
  if (existing.kind !== e.kind) throw new AppError('Cannot change a purchase into a sale or vice versa.')
  checkParty(db, e.partyId, sideForKind(e.kind), existing.partyId)
  checkQuality(db, e.qualityId, existing.qualityId)
  return entries.updateEntry(db, id, e, calculateTrade(e))
}

export function deleteEntry(db: Database.Database, id: number): void {
  if (!entries.getEntry(db, id)) throw new AppError('Entry not found.')
  entries.deleteEntry(db, id)
}

/* ---------- Payments ---------- */

function parsePayment(input: PaymentInput): PaymentInput {
  const parsed = paymentSchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  return parsed.data
}

export function createPayment(db: Database.Database, input: PaymentInput, userId: number | null): Payment {
  const p = parsePayment(input)
  checkParty(db, p.partyId, sideForDirection(p.direction))
  return payments.insertPayment(db, p, userId)
}

export function updatePayment(db: Database.Database, id: number, input: PaymentInput): Payment {
  const p = parsePayment(input)
  const existing = payments.getPayment(db, id)
  if (!existing) throw new AppError('Payment not found.')
  if (existing.direction !== p.direction) throw new AppError('Cannot change the payment direction.')
  checkParty(db, p.partyId, sideForDirection(p.direction), existing.partyId)
  return payments.updatePayment(db, id, p)
}

export function deletePayment(db: Database.Database, id: number): void {
  if (!payments.getPayment(db, id)) throw new AppError('Payment not found.')
  payments.deletePayment(db, id)
}
