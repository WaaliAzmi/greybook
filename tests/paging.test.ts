/**
 * Lists in batches: one page of rows plus the count and totals of every matching row,
 * against the real schema in an in-memory SQLite database.
 */
import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { configure, migrate } from '../src/main/db/migrate'
import * as records from '../src/main/services/records'
import { listEntriesPage } from '../src/main/db/repos/entries'
import { listPaymentsPage } from '../src/main/db/repos/payments'
import { listPartiesPage } from '../src/main/db/repos/parties'
import { listQualitiesPage } from '../src/main/db/repos/qualities'
import { cleanPageQuery } from '@shared/validation'
import type { PartyInput } from '@shared/types'

let db: Database.Database
let quality: number
let supplier: number

const party = (name: string, type: PartyInput['type'] = 'supplier', phone: string | null = null, isActive = true): number =>
  records.createParty(db, { name, type, phone, address: null, ntnGst: null, openingBalancePaisa: 0, openingSide: 'Cr', isActive }).id

/** n purchases on consecutive days from 1 Jan 2026, each 100 m at Rs (100 + i) */
function purchases(n: number, over: { partyId?: number; lotNo?: number | null } = {}): void {
  for (let i = 0; i < n; i++) {
    records.createEntry(
      db,
      {
        kind: 'purchase',
        date: `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
        lotNo: over.lotNo === undefined ? 1000 + i : over.lotNo,
        po: null,
        partyId: over.partyId ?? supplier,
        qualityId: quality,
        metersCm: 10000,
        lShortCm: 0,
        rejectionCm: 0,
        ratePaisa: 10000 + i * 100,
        gstApplicable: false,
        gstRateBp: 0,
        remarks: null
      },
      null
    )
  }
}

beforeEach(() => {
  db = new Database(':memory:')
  configure(db)
  migrate(db)
  quality = records.createQuality(db, { name: '30.30.76.64.98 PC AL' }).id
  supplier = party('Supplier A')
})

describe('page requests are made safe', () => {
  it('defaults to page 1 of 25, oldest first, and accepts only the offered batch sizes', () => {
    expect(cleanPageQuery(undefined)).toEqual({ page: 1, pageSize: 25, sort: 'asc', offset: 0 })
    expect(cleanPageQuery({ page: 3, pageSize: 50, sort: 'desc' })).toEqual({ page: 3, pageSize: 50, sort: 'desc', offset: 100 })
    expect(cleanPageQuery({ page: 0, pageSize: 30 })).toMatchObject({ page: 1, pageSize: 25 })
    expect(cleanPageQuery({ page: 2.5, pageSize: 100, sort: 'sideways' as never })).toMatchObject({ page: 1, pageSize: 100, sort: 'asc' })
  })
})

describe('purchases and sales in batches', () => {
  it('returns one batch by date, oldest first, with the count and totals of every match', () => {
    purchases(60)
    const p1 = listEntriesPage(db, { kind: 'purchase', page: 1, pageSize: 25, sort: 'asc' })
    expect(p1.total).toBe(60)
    expect(p1.rows).toHaveLength(25)
    expect(p1.rows[0]!.lotNo).toBe(1000)
    expect(p1.rows[24]!.lotNo).toBe(1024)
    // totals are for all 60, not the 25 shown
    expect(p1.totals.metersCm).toBe(60 * 10000)
    const expected = Array.from({ length: 60 }, (_, i) => 100 * (100 + i) * 100).reduce((a, b) => a + b, 0)
    expect(p1.totals.amountIncGstPaisa).toBe(expected)

    const p3 = listEntriesPage(db, { kind: 'purchase', page: 3, pageSize: 25, sort: 'asc' })
    expect(p3.rows.map((e) => e.lotNo)).toEqual(Array.from({ length: 10 }, (_, i) => 1050 + i))
    expect(p3.totals).toEqual(p1.totals)

    const newest = listEntriesPage(db, { kind: 'purchase', page: 1, pageSize: 50, sort: 'desc' })
    expect(newest.rows).toHaveLength(50)
    expect(newest.rows[0]!.lotNo).toBe(1059)

    expect(listEntriesPage(db, { kind: 'purchase', page: 9, pageSize: 25, sort: 'asc' }).rows).toEqual([])
  })

  it('applies filters to the rows, the count and the totals alike', () => {
    purchases(30)
    const other = party('Supplier B')
    purchases(5, { partyId: other, lotNo: null })
    const r = listEntriesPage(db, { kind: 'purchase', partyId: other, page: 1, pageSize: 25, sort: 'asc' })
    expect(r.total).toBe(5)
    expect(r.totals.metersCm).toBe(5 * 10000)
    expect(listEntriesPage(db, { kind: 'purchase', noLot: true, page: 1, pageSize: 25, sort: 'asc' }).total).toBe(5)
    // Supplier B's five are dated 1–5 January, so only Supplier A's fall on 10–12 January
    expect(listEntriesPage(db, { kind: 'purchase', from: '2026-01-10', to: '2026-01-12', page: 1, pageSize: 25, sort: 'asc' }).total).toBe(3)
    expect(listEntriesPage(db, { kind: 'sale', page: 1, pageSize: 25, sort: 'asc' })).toMatchObject({ total: 0, rows: [] })
  })

  it('keeps the same order for entries on the same day (by entry order)', () => {
    for (let i = 0; i < 3; i++) purchases(1, { lotNo: 500 + i })
    expect(listEntriesPage(db, { kind: 'purchase', page: 1, pageSize: 25, sort: 'asc' }).rows.map((e) => e.lotNo)).toEqual([500, 501, 502])
    expect(listEntriesPage(db, { kind: 'purchase', page: 1, pageSize: 25, sort: 'desc' }).rows.map((e) => e.lotNo)).toEqual([502, 501, 500])
  })
})

describe('payments in batches', () => {
  it('pages by date with the total of every matching payment', () => {
    for (let i = 1; i <= 30; i++) {
      records.createPayment(
        db,
        { direction: 'paid', date: `2026-03-${String(i).padStart(2, '0')}`, partyId: supplier, amountPaisa: i * 100, mode: 'cash', reference: null, againstLotNo: null, remarks: null },
        null
      )
    }
    const p = listPaymentsPage(db, { direction: 'paid', page: 2, pageSize: 25, sort: 'asc' })
    expect(p.total).toBe(30)
    expect(p.rows.map((x) => x.amountPaisa)).toEqual([2600, 2700, 2800, 2900, 3000])
    expect(p.totals.amountPaisa).toBe((30 * 31 * 100) / 2)
    expect(listPaymentsPage(db, { direction: 'received', page: 1, pageSize: 25, sort: 'asc' }).total).toBe(0)
  })
})

describe('parties and qualities in batches, by name', () => {
  it('sorts parties A→Z or Z→A, searches name or phone, and hides inactive ones unless asked', () => {
    party('beta Mills', 'customer', '0300-111')
    party('Alpha Traders', 'customer')
    party('Gamma', 'supplier', null, false)
    expect(listPartiesPage(db, { page: 1, pageSize: 25, sort: 'asc' }).rows.map((p) => p.name)).toEqual(['Alpha Traders', 'beta Mills', 'Supplier A'])
    expect(listPartiesPage(db, { page: 1, pageSize: 25, sort: 'desc', includeInactive: true }).rows.map((p) => p.name)).toEqual([
      'Supplier A',
      'Gamma',
      'beta Mills',
      'Alpha Traders'
    ])
    expect(listPartiesPage(db, { search: 'MILLS', page: 1, pageSize: 25, sort: 'asc' }).rows.map((p) => p.name)).toEqual(['beta Mills'])
    expect(listPartiesPage(db, { search: '0300', page: 1, pageSize: 25, sort: 'asc' }).total).toBe(1)
    expect(listPartiesPage(db, { type: 'customer', page: 1, pageSize: 25, sort: 'asc' }).total).toBe(2)
  })

  it('treats % and _ in a search as plain characters', () => {
    party('100% Cotton House')
    party('Under_score Co')
    expect(listPartiesPage(db, { search: '%', page: 1, pageSize: 25, sort: 'asc' }).rows.map((p) => p.name)).toEqual(['100% Cotton House'])
    expect(listPartiesPage(db, { search: '_', page: 1, pageSize: 25, sort: 'asc' }).rows.map((p) => p.name)).toEqual(['Under_score Co'])
  })

  it('pages qualities by name, with the entry count, ignoring extra spaces in the search', () => {
    // (the desktop database also holds the 2,179 starter qualities, so search for ours)
    for (let i = 0; i < 30; i++) records.createQuality(db, { name: `ZZ Test Quality ${String(i).padStart(2, '0')}` })
    const p = listQualitiesPage(db, { search: 'zz test', page: 2, pageSize: 25, sort: 'asc' })
    expect(p.total).toBe(30)
    expect(p.rows.map((q) => q.name)).toEqual(['ZZ Test Quality 25', 'ZZ Test Quality 26', 'ZZ Test Quality 27', 'ZZ Test Quality 28', 'ZZ Test Quality 29'])
    expect(listQualitiesPage(db, { search: 'zz test', page: 1, pageSize: 25, sort: 'desc' }).rows[0]!.name).toBe('ZZ Test Quality 29')
    purchases(2)
    expect(listQualitiesPage(db, { search: '  30.30.76.64.98   pc al ', page: 1, pageSize: 25, sort: 'asc' }).rows).toMatchObject([
      { name: '30.30.76.64.98 PC AL', entryCount: 2 }
    ])
  })
})
