import type Database from 'better-sqlite3'
import type { Quality } from '@shared/types'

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
