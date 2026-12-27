import type Database from 'better-sqlite3'
import { PARTY_TYPES } from '@shared/types'
import type { AccountType, Openings, PageOf, PageQuery, Party, PartyFilter, PartyInput, PartyType, Side } from '@shared/types'
import { cleanPageQuery } from '@shared/validation'

interface PartyRow {
  id: number
  name: string
  is_supplier: number
  is_customer: number
  is_investor: number
  is_broker: number
  is_account: number
  phone: string | null
  address: string | null
  ntn_gst: string | null
  is_active: number
}

/** The column that marks a type; `t` is always one of PARTY_TYPES, never text from outside. */
export const typeColumn = (t: PartyType): string => {
  if (!PARTY_TYPES.includes(t)) throw new Error(`Unknown party type ${String(t)}`)
  return `is_${t}`
}

const typesOf = (r: PartyRow): PartyType[] => PARTY_TYPES.filter((t) => r[`is_${t}` as keyof PartyRow] === 1)

/** Openings of the given parties (all when `ids` is null), by party id. */
function openingsOf(db: Database.Database, ids: number[] | null): Map<number, Openings> {
  const rows = (
    ids === null
      ? db.prepare('SELECT party_id, account, amount_paisa, side FROM party_openings').all()
      : ids.length === 0
        ? []
        : db
            .prepare(`SELECT party_id, account, amount_paisa, side FROM party_openings WHERE party_id IN (${ids.map(() => '?').join(',')})`)
            .all(...ids)
  ) as { party_id: number; account: AccountType; amount_paisa: number; side: Side }[]
  const map = new Map<number, Openings>()
  for (const r of rows) {
    const o = map.get(r.party_id) ?? {}
    o[r.account] = { amountPaisa: r.amount_paisa, side: r.side }
    map.set(r.party_id, o)
  }
  return map
}

const mapRows = (db: Database.Database, rows: PartyRow[], all = false): Party[] => {
  const openings = openingsOf(db, all ? null : rows.map((r) => r.id))
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    types: typesOf(r),
    phone: r.phone,
    address: r.address,
    ntnGst: r.ntn_gst,
    openings: openings.get(r.id) ?? {},
    isActive: r.is_active === 1
  }))
}

/** Parties of one type (`usage`), or all; active only unless includeInactive. By name. */
export function listParties(db: Database.Database, opts: { usage?: PartyType; includeInactive?: boolean } = {}): Party[] {
  const where: string[] = []
  if (opts.usage) where.push(`${typeColumn(opts.usage)} = 1`)
  if (!opts.includeInactive) where.push('is_active = 1')
  const sql = `SELECT * FROM parties ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY name`
  return mapRows(db, db.prepare(sql).all() as PartyRow[], !opts.usage)
}

/** One batch of parties by name (A→Z for 'asc'), filtered by type, name/phone and active. */
export function listPartiesPage(db: Database.Database, f: PartyFilter & Partial<PageQuery>): PageOf<Party> {
  const q = cleanPageQuery(f)
  const where: string[] = []
  const params: Record<string, unknown> = {}
  if (f.type) where.push(`${typeColumn(f.type)} = 1`)
  if (!f.includeInactive) where.push('is_active = 1')
  const search = f.search?.trim().toLowerCase()
  if (search) {
    where.push("(lower(name) LIKE @search ESCAPE '\\' OR COALESCE(phone, '') LIKE @search ESCAPE '\\')")
    params.search = `%${search.replace(/[\\%_]/g, (c) => '\\' + c)}%`
  }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : ''
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM parties ${w}`).get(params) as { n: number }).n
  const dir = q.sort === 'desc' ? 'DESC' : 'ASC'
  const rows = db
    .prepare(`SELECT * FROM parties ${w} ORDER BY name COLLATE NOCASE ${dir}, id ${dir} LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit: q.pageSize, offset: q.offset }) as PartyRow[]
  return { rows: mapRows(db, rows), total, page: q.page, pageSize: q.pageSize, totals: null }
}

export function getParty(db: Database.Database, id: number): Party | null {
  const r = db.prepare('SELECT * FROM parties WHERE id = ?').get(id) as PartyRow | undefined
  return r ? mapRows(db, [r])[0]! : null
}

export function findPartyByName(db: Database.Database, name: string): Party | null {
  const r = db.prepare('SELECT * FROM parties WHERE name = ?').get(name) as PartyRow | undefined
  return r ? mapRows(db, [r])[0]! : null
}

const flags = (p: PartyInput): Record<string, number> => ({
  sup: p.types.includes('supplier') ? 1 : 0,
  cus: p.types.includes('customer') ? 1 : 0,
  inv: p.types.includes('investor') ? 1 : 0,
  bro: p.types.includes('broker') ? 1 : 0,
  acc: p.types.includes('account') ? 1 : 0
})

function saveOpenings(db: Database.Database, id: number, openings: Openings): void {
  db.prepare('DELETE FROM party_openings WHERE party_id = ?').run(id)
  const ins = db.prepare('INSERT INTO party_openings (party_id, account, amount_paisa, side) VALUES (?, ?, ?, ?)')
  for (const [account, o] of Object.entries(openings)) {
    if (o && o.amountPaisa > 0) ins.run(id, account, o.amountPaisa, o.side)
  }
}

export function insertParty(db: Database.Database, p: PartyInput): Party {
  return db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO parties (name, is_supplier, is_customer, is_investor, is_broker, is_account, phone, address, ntn_gst, is_active)
         VALUES (@name, @sup, @cus, @inv, @bro, @acc, @phone, @address, @ntnGst, @active)`
      )
      .run({ ...flags(p), name: p.name, phone: p.phone, address: p.address, ntnGst: p.ntnGst, active: p.isActive ? 1 : 0 })
    const id = Number(info.lastInsertRowid)
    saveOpenings(db, id, p.openings)
    return getParty(db, id)!
  })()
}

export function updateParty(db: Database.Database, id: number, p: PartyInput): Party {
  return db.transaction(() => {
    db.prepare(
      `UPDATE parties SET name=@name, is_supplier=@sup, is_customer=@cus, is_investor=@inv, is_broker=@bro, is_account=@acc, phone=@phone,
         address=@address, ntn_gst=@ntnGst, is_active=@active, updated_at=datetime('now','localtime') WHERE id=@id`
    ).run({ ...flags(p), id, name: p.name, phone: p.phone, address: p.address, ntnGst: p.ntnGst, active: p.isActive ? 1 : 0 })
    saveOpenings(db, id, p.openings)
    return getParty(db, id)!
  })()
}

export function deleteParty(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM parties WHERE id = ?').run(id)
}

/** What a party has records as: a type with records can't be unticked. */
export interface PartyUsage {
  /** purchases, or payments paid on the trade account */
  asSupplier: boolean
  /** sales, or payments received on the trade account */
  asCustomer: boolean
  /** investor payments, profit owed, or a share in a purchase */
  asInvestor: boolean
  /** payments to the broker */
  asBroker: boolean
  any: boolean
}

export function partyUsage(db: Database.Database, id: number): PartyUsage {
  const r = db
    .prepare(
      `SELECT
         EXISTS(SELECT 1 FROM trade_entries WHERE party_id=@id AND kind='purchase')
           OR EXISTS(SELECT 1 FROM payments WHERE party_id=@id AND account='trade' AND direction='paid') AS sup,
         EXISTS(SELECT 1 FROM trade_entries WHERE party_id=@id AND kind='sale')
           OR EXISTS(SELECT 1 FROM payments WHERE party_id=@id AND account='trade' AND direction='received') AS cus,
         EXISTS(SELECT 1 FROM payments WHERE party_id=@id AND account='investor')
           OR EXISTS(SELECT 1 FROM investor_profits WHERE investor_id=@id)
           OR EXISTS(SELECT 1 FROM purchase_investors WHERE investor_id=@id) AS inv,
         EXISTS(SELECT 1 FROM payments WHERE party_id=@id AND account='broker') AS bro,
         EXISTS(SELECT 1 FROM other_entries WHERE party_id=@id)
           OR EXISTS(SELECT 1 FROM payments WHERE party_id=@id AND account='other') AS oth`
    )
    .get({ id }) as { sup: number; cus: number; inv: number; bro: number; oth: number }
  const usage = { asSupplier: r.sup === 1, asCustomer: r.cus === 1, asInvestor: r.inv === 1, asBroker: r.bro === 1 }
  return { ...usage, any: usage.asSupplier || usage.asCustomer || usage.asInvestor || usage.asBroker || r.oth === 1 }
}
