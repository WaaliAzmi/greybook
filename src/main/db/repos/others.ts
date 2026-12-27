import type Database from 'better-sqlite3'
import type { OtherMove } from '@shared/statements'
import type { FixedAsset, OtherEntry, OtherEntryFilter, OtherEntryInput, OtherEntryTotals, OtherKind, PageOf, PageQuery, PaymentMode, Side } from '@shared/types'
import { cleanPageQuery } from '@shared/validation'

/* ---------- Other entries: amounts that are not for cloth, owed by a party or paid at once ---------- */

interface OtherRow {
  id: number
  date: string
  party_id: number | null
  party_name: string | null
  party_is_account: number | null
  mode: PaymentMode | null
  side: Side
  kind: OtherKind
  asset_entry_id: number | null
  amount_paisa: number
  description: string
  asset_description: string | null
  asset_date: string | null
  asset_cost: number | null
  sold_by_id: number | null
  created_at: string
  updated_at: string
}

const mapOther = (r: OtherRow): OtherEntry => ({
  id: r.id,
  date: r.date,
  partyId: r.party_id,
  partyName: r.party_name,
  partyIsAccount: r.party_is_account === 1,
  mode: r.mode,
  side: r.side,
  kind: r.kind,
  assetEntryId: r.asset_entry_id,
  amountPaisa: r.amount_paisa,
  description: r.description,
  asset: r.asset_entry_id !== null ? { description: r.asset_description ?? '', date: r.asset_date ?? '', costPaisa: r.asset_cost ?? 0 } : null,
  soldById: r.sold_by_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

const SELECT = `SELECT o.*, p.name AS party_name, p.is_account AS party_is_account, a.description AS asset_description, a.date AS asset_date,
    a.amount_paisa AS asset_cost, (SELECT s.id FROM other_entries s WHERE s.asset_entry_id = o.id) AS sold_by_id
  FROM other_entries o LEFT JOIN parties p ON p.id = o.party_id LEFT JOIN other_entries a ON a.id = o.asset_entry_id`

function otherWhere(f: OtherEntryFilter): { sql: string; params: Record<string, unknown> } {
  const where: string[] = []
  if (f.from) where.push('o.date >= @from')
  if (f.to) where.push('o.date <= @to')
  if (f.partyId) where.push('o.party_id = @partyId')
  if (f.kind) where.push('o.kind = @kind')
  if (f.side) where.push('o.side = @side')
  const search = f.search?.trim()
  if (search) where.push("o.description LIKE @search ESCAPE '\\'")
  return {
    sql: where.length ? 'WHERE ' + where.join(' AND ') : '',
    params: {
      from: f.from ?? null,
      to: f.to ?? null,
      partyId: f.partyId ?? null,
      kind: f.kind ?? null,
      side: f.side ?? null,
      search: search ? `%${search.replace(/[\\%_]/g, (c) => '\\' + c)}%` : null
    }
  }
}

export function listOthers(db: Database.Database, f: OtherEntryFilter): OtherEntry[] {
  const w = otherWhere(f)
  return (db.prepare(`${SELECT} ${w.sql} ORDER BY o.date, o.id`).all(w.params) as OtherRow[]).map(mapOther)
}

/** One batch by date, with the count and the totals each way of every match. */
export function listOthersPage(db: Database.Database, f: OtherEntryFilter & Partial<PageQuery>): PageOf<OtherEntry, OtherEntryTotals> {
  const q = cleanPageQuery(f)
  const w = otherWhere(f)
  const agg = db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN o.side='Dr' THEN o.amount_paisa ELSE 0 END), 0) AS dr,
         COALESCE(SUM(CASE WHEN o.side='Cr' THEN o.amount_paisa ELSE 0 END), 0) AS cr FROM other_entries o ${w.sql}`
    )
    .get(w.params) as { n: number; dr: number; cr: number }
  const dir = q.sort === 'desc' ? 'DESC' : 'ASC'
  const rows = db
    .prepare(`${SELECT} ${w.sql} ORDER BY o.date ${dir}, o.id ${dir} LIMIT @limit OFFSET @offset`)
    .all({ ...w.params, limit: q.pageSize, offset: q.offset }) as OtherRow[]
  return {
    rows: rows.map(mapOther),
    total: agg.n,
    page: q.page,
    pageSize: q.pageSize,
    totals: { theyOwePaisa: agg.dr, weOwePaisa: agg.cr }
  }
}

export function getOther(db: Database.Database, id: number): OtherEntry | null {
  const r = db.prepare(`${SELECT} WHERE o.id = ?`).get(id) as OtherRow | undefined
  return r ? mapOther(r) : null
}

export function insertOther(db: Database.Database, e: OtherEntryInput, userId: number | null): OtherEntry {
  const info = db
    .prepare(
      `INSERT INTO other_entries (date, party_id, mode, side, kind, asset_entry_id, amount_paisa, description, save_key, created_by)
       VALUES (@date, @partyId, @mode, @side, @kind, @assetEntryId, @amountPaisa, @description, @saveKey, @userId)`
    )
    .run({
      date: e.date,
      partyId: e.partyId,
      mode: e.mode,
      side: e.side,
      kind: e.kind,
      assetEntryId: e.assetEntryId,
      amountPaisa: e.amountPaisa,
      description: e.description,
      saveKey: e.saveKey ?? null,
      userId
    })
  return getOther(db, Number(info.lastInsertRowid))!
}

export function updateOther(db: Database.Database, id: number, e: OtherEntryInput): OtherEntry {
  db.prepare(
    `UPDATE other_entries SET date=@date, party_id=@partyId, mode=@mode, side=@side, kind=@kind, asset_entry_id=@assetEntryId,
       amount_paisa=@amountPaisa, description=@description, updated_at=datetime('now','localtime') WHERE id=@id`
  ).run({
    date: e.date,
    partyId: e.partyId,
    mode: e.mode,
    side: e.side,
    kind: e.kind,
    assetEntryId: e.assetEntryId,
    amountPaisa: e.amountPaisa,
    description: e.description,
    id
  })
  return getOther(db, id)!
}

export function deleteOther(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM other_entries WHERE id = ?').run(id)
}

/** Fixed assets bought and not sold (and, with saleId, the one that entry sold), oldest first. */
export function assetsHeld(db: Database.Database, saleId?: number): FixedAsset[] {
  return (
    db
      .prepare(
        `SELECT o.id, o.date, o.description, p.name AS party_name, o.amount_paisa FROM other_entries o LEFT JOIN parties p ON p.id = o.party_id
         WHERE o.kind = 'asset' AND o.side = 'Cr'
           AND NOT EXISTS (SELECT 1 FROM other_entries s WHERE s.asset_entry_id = o.id AND s.id IS NOT @saleId)
         ORDER BY o.date, o.id`
      )
      .all({ saleId: saleId ?? null }) as { id: number; date: string; description: string; party_name: string | null; amount_paisa: number }[]
  ).map((r) => ({ entryId: r.id, date: r.date, description: r.description, partyName: r.party_name, costPaisa: r.amount_paisa }))
}

/** Every Other entry, for the statements (otherBook). */
export function otherMoves(db: Database.Database): OtherMove[] {
  return (
    db
      .prepare(
        `SELECT o.id, o.date, p.name AS party_name, o.side, o.kind, o.asset_entry_id, o.amount_paisa, o.description
         FROM other_entries o LEFT JOIN parties p ON p.id = o.party_id`
      )
      .all() as { id: number; date: string; party_name: string | null; side: Side; kind: OtherKind; asset_entry_id: number | null; amount_paisa: number; description: string }[]
  ).map((r) => ({
    id: r.id,
    date: r.date,
    partyName: r.party_name,
    side: r.side,
    kind: r.kind,
    assetEntryId: r.asset_entry_id,
    amountPaisa: r.amount_paisa,
    description: r.description
  }))
}
