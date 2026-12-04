import type Database from 'better-sqlite3'
import type { PageOf, PageQuery, Party, PartyFilter, PartyInput, PartyType, Side } from '@shared/types'
import { cleanPageQuery } from '@shared/validation'

interface PartyRow {
  id: number
  name: string
  type: PartyType
  phone: string | null
  address: string | null
  ntn_gst: string | null
  opening_balance_paisa: number
  opening_side: Side
  is_active: number
}

export const mapParty = (r: PartyRow): Party => ({
  id: r.id,
  name: r.name,
  type: r.type,
  phone: r.phone,
  address: r.address,
  ntnGst: r.ntn_gst,
  openingBalancePaisa: r.opening_balance_paisa,
  openingSide: r.opening_side,
  isActive: r.is_active === 1
})

/**
 * usage 'supplier' → suppliers + both; 'customer' → customers + both; 'investor' → investors.
 * includeInvestors adds investors to a supplier/customer list (payments go both ways with them).
 */
export function listParties(
  db: Database.Database,
  opts: { usage?: 'supplier' | 'customer' | 'investor'; includeInvestors?: boolean; includeInactive?: boolean } = {}
): Party[] {
  const where: string[] = []
  const params: unknown[] = []
  if (opts.usage === 'investor') {
    where.push("type = 'investor'")
  } else if (opts.usage) {
    where.push(opts.includeInvestors ? "type IN (?, 'both', 'investor')" : "type IN (?, 'both')")
    params.push(opts.usage)
  }
  if (!opts.includeInactive) where.push('is_active = 1')
  const sql = `SELECT * FROM parties ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY name`
  return (db.prepare(sql).all(...params) as PartyRow[]).map(mapParty)
}

/** One batch of parties by name (A→Z for 'asc'), filtered by type, name/phone and active. */
export function listPartiesPage(db: Database.Database, f: PartyFilter & Partial<PageQuery>): PageOf<Party> {
  const q = cleanPageQuery(f)
  const where: string[] = []
  const params: Record<string, unknown> = {}
  if (f.type) {
    where.push('type = @type')
    params.type = f.type
  }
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
  return { rows: rows.map(mapParty), total, page: q.page, pageSize: q.pageSize, totals: null }
}

export function getParty(db: Database.Database, id: number): Party | null {
  const r = db.prepare('SELECT * FROM parties WHERE id = ?').get(id) as PartyRow | undefined
  return r ? mapParty(r) : null
}

export function findPartyByName(db: Database.Database, name: string): Party | null {
  const r = db.prepare('SELECT * FROM parties WHERE name = ?').get(name) as PartyRow | undefined
  return r ? mapParty(r) : null
}

export function insertParty(db: Database.Database, p: PartyInput): Party {
  const info = db
    .prepare(
      `INSERT INTO parties (name, type, phone, address, ntn_gst, opening_balance_paisa, opening_side, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(p.name, p.type, p.phone, p.address, p.ntnGst, p.openingBalancePaisa, p.openingSide, p.isActive ? 1 : 0)
  return getParty(db, Number(info.lastInsertRowid))!
}

export function updateParty(db: Database.Database, id: number, p: PartyInput): Party {
  db.prepare(
    `UPDATE parties SET name=?, type=?, phone=?, address=?, ntn_gst=?, opening_balance_paisa=?, opening_side=?,
       is_active=?, updated_at=datetime('now','localtime') WHERE id=?`
  ).run(p.name, p.type, p.phone, p.address, p.ntnGst, p.openingBalancePaisa, p.openingSide, p.isActive ? 1 : 0, id)
  return getParty(db, id)!
}

export function deleteParty(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM parties WHERE id = ?').run(id)
}

export interface PartyUsage {
  asSupplier: boolean
  asCustomer: boolean
  /** has purchases or sales of its own */
  hasTrades: boolean
  hasPayments: boolean
  /** has a share in at least one purchase */
  hasInvestments: boolean
  any: boolean
}

/** What a party has been used for: drives which type changes are allowed. */
export function partyUsage(db: Database.Database, id: number): PartyUsage {
  const r = db
    .prepare(
      `SELECT
         EXISTS(SELECT 1 FROM trade_entries WHERE party_id=@id AND kind='purchase')
           OR EXISTS(SELECT 1 FROM payments WHERE party_id=@id AND direction='paid') AS asSupplier,
         EXISTS(SELECT 1 FROM trade_entries WHERE party_id=@id AND kind='sale')
           OR EXISTS(SELECT 1 FROM payments WHERE party_id=@id AND direction='received') AS asCustomer,
         EXISTS(SELECT 1 FROM trade_entries WHERE party_id=@id) AS hasTrades,
         EXISTS(SELECT 1 FROM payments WHERE party_id=@id) AS hasPayments,
         EXISTS(SELECT 1 FROM purchase_investors WHERE investor_id=@id) AS hasInvestments`
    )
    .get({ id }) as { asSupplier: number; asCustomer: number; hasTrades: number; hasPayments: number; hasInvestments: number }
  const usage = {
    asSupplier: r.asSupplier === 1,
    asCustomer: r.asCustomer === 1,
    hasTrades: r.hasTrades === 1,
    hasPayments: r.hasPayments === 1,
    hasInvestments: r.hasInvestments === 1
  }
  return { ...usage, any: usage.hasTrades || usage.hasPayments || usage.hasInvestments }
}
