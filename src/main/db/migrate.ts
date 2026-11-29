import type Database from 'better-sqlite3'
import m001 from './migrations/001_init.sql?raw'
import m002 from './migrations/002_qualities.sql?raw'
import m003 from './migrations/003_seed_qualities.sql?raw'

/** Ordered list; index + 1 is the schema version (PRAGMA user_version). */
export const MIGRATIONS: string[] = [m001, m002, m003]
export const SCHEMA_VERSION = MIGRATIONS.length

export function migrate(db: Database.Database): void {
  const current = db.pragma('user_version', { simple: true }) as number
  if (current > SCHEMA_VERSION) {
    throw new Error(
      `This database was created by a newer version of GreyBook (schema ${current}, app supports ${SCHEMA_VERSION}).`
    )
  }
  for (let v = current; v < SCHEMA_VERSION; v++) {
    const sql = MIGRATIONS[v] as string
    db.transaction(() => {
      db.exec(sql)
      db.pragma(`user_version = ${v + 1}`)
    })()
  }
}

/** Connection settings used for every database we open. */
export function configure(db: Database.Database): void {
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
}
