import type Database from 'better-sqlite3'
import type { PartyInput, PartyType, PaymentAccount } from '@shared/types'
import { getParty } from '../src/main/db/repos/parties'

/** The party types the tests were written with: "both" = supplier + customer. */
export type TestType = PartyType | 'both'

/**
 * A party as the tests describe it. The opening goes to the account it belongs to, as the v6
 * upgrade does: "both" → customer when Dr, supplier when Cr.
 */
export function partyInput(
  name: string,
  type: TestType,
  opening = 0,
  side: 'Dr' | 'Cr' = 'Dr',
  extra: Partial<PartyInput> = {}
): PartyInput {
  const types: PartyType[] = type === 'both' ? ['supplier', 'customer'] : [type]
  const account = type === 'both' ? (side === 'Dr' ? 'customer' : 'supplier') : type
  return {
    name,
    types,
    phone: null,
    address: null,
    ntnGst: null,
    openings: opening > 0 && account !== 'broker' ? { [account]: { amountPaisa: opening, side } } : {},
    isActive: true,
    ...extra
  }
}

/** The account a test payment goes to: an investor-only party's payments are investor payments. */
export function accountFor(db: Database.Database, partyId: number): PaymentAccount {
  const t = getParty(db, partyId)?.types ?? []
  return t.length === 1 && t[0] === 'investor' ? 'investor' : t.length === 1 && t[0] === 'broker' ? 'broker' : 'trade'
}
