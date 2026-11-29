import { join } from 'node:path'
import { app } from 'electron'
import Database from 'better-sqlite3'
import { configure, migrate } from './migrate'

let db: Database.Database | null = null

export function dbPath(): string {
  return join(app.getPath('userData'), 'greybook.db')
}

export function openDb(): Database.Database {
  if (db) return db
  const conn = new Database(dbPath())
  configure(conn)
  migrate(conn)
  db = conn
  return conn
}

export function getDb(): Database.Database {
  if (!db) throw new Error('Database is not open')
  return db
}

export function closeDb(): void {
  if (db) {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)')
    } catch {
      /* ignore */
    }
    db.close()
    db = null
  }
}
