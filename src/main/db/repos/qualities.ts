import type Database from 'better-sqlite3'
import type { PageOf, PageQuery, Quality, QualityFilter } from '@shared/types'
import { cleanPageQuery } from '@shared/validation'

interface QualityRow {
  id: number
  name: string
  is_active: number
  entry_count: number
}

const map = (r: QualityRow): Quality => ({
  id: r.id,
  name: r.name,
  isActive: r.is_active === 1,
  entryCount: r.entry_count
})

const SELECT = `SELECT q.*, (SELECT COUNT(*) FROM trade_entries e WHERE e.quality_id = q.id) AS entry_count FROM qualities q`

export function listQualities(db: Database.Database, opts: { includeInactive?: boolean } = {}): Quality[] {
  const where = opts.includeInactive ? '' : 'WHERE q.is_active = 1'
  return (db.prepare(`${SELECT} ${where} ORDER BY q.name`).all() as QualityRow[]).map(map)
}

/** One batch of qualities by name; search ignores extra spaces and letter case. */
export function listQualitiesPage(db: Database.Database, f: QualityFilter & Partial<PageQuery>): PageOf<Quality> {
  const q = cleanPageQuery(f)
  const where: string[] = []
  const params: Record<string, unknown> = {}
  if (!f.includeInactive) where.push('q.is_active = 1')
  const search = f.search?.replace(/\s+/g, ' ').trim().toLowerCase()
  if (search) {
    where.push("lower(q.name) LIKE @search ESCAPE '\\'")
    params.search = `%${search.replace(/[\\%_]/g, (c) => '\\' + c)}%`
  }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : ''
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM qualities q ${w}`).get(params) as { n: number }).n
  const dir = q.sort === 'desc' ? 'DESC' : 'ASC'
  const rows = db
    .prepare(`${SELECT} ${w} ORDER BY q.name COLLATE NOCASE ${dir}, q.id ${dir} LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit: q.pageSize, offset: q.offset }) as QualityRow[]
  return { rows: rows.map(map), total, page: q.page, pageSize: q.pageSize, totals: null }
}

export function getQuality(db: Database.Database, id: number): Quality | null {
  const r = db.prepare(`${SELECT} WHERE q.id = ?`).get(id) as QualityRow | undefined
  return r ? map(r) : null
}

export function findQualityByName(db: Database.Database, name: string): Quality | null {
  const r = db.prepare(`${SELECT} WHERE q.name = ?`).get(name) as QualityRow | undefined
  return r ? map(r) : null
}

export function insertQuality(db: Database.Database, name: string): Quality {
  const info = db.prepare('INSERT INTO qualities (name) VALUES (?)').run(name)
  return getQuality(db, Number(info.lastInsertRowid))!
}

export function updateQuality(db: Database.Database, id: number, name: string, isActive: boolean): Quality {
  db.prepare("UPDATE qualities SET name=?, is_active=?, updated_at=datetime('now','localtime') WHERE id=?").run(
    name,
    isActive ? 1 : 0,
    id
  )
  return getQuality(db, id)!
}

export function deleteQuality(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM qualities WHERE id = ?').run(id)
}
