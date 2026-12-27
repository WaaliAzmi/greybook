import type Database from 'better-sqlite3'
import m001 from './migrations/001_init.sql?raw'
import m002 from './migrations/002_qualities.sql?raw'
import m003 from './migrations/003_seed_qualities.sql?raw'
import m004 from './migrations/004_investors.sql?raw'
import m005 from './migrations/005_payment_percent.sql?raw'
import m006 from './migrations/006_party_types_expenses.sql?raw'
import m007 from './migrations/007_slips_bills.sql?raw'
import m008 from './migrations/008_stock_from.sql?raw'
import m009 from './migrations/009_save_keys.sql?raw'
import m010 from './migrations/010_other_entries.sql?raw'

/** Ordered list; index + 1 is the schema version (PRAGMA user_version). */
export const MIGRATIONS: string[] = [m001, m002, m003, m004, m005, m006, m007, m008, m009, m010]
export const SCHEMA_VERSION = MIGRATIONS.length

export function migrate(db: Database.Database): void {
  const current = db.pragma('user_version', { simple: true }) as number
  if (current > SCHEMA_VERSION) {
    throw new Error(
      `This database was created by a newer version of GreyBook (schema ${current}, app supports ${SCHEMA_VERSION}).`
    )
  }
  if (current === SCHEMA_VERSION) return
  // Some migrations rebuild tables (SQLite can't change a column's constraints in place), which
  // needs foreign keys off. They can only be switched outside a transaction, so: off, run each
  // migration in its own transaction, check every reference still points somewhere, then back on.
  const fkWasOn = db.pragma('foreign_keys', { simple: true }) === 1
  db.pragma('foreign_keys = OFF')
  try {
    for (let v = current; v < SCHEMA_VERSION; v++) {
      const sql = MIGRATIONS[v] as string
      db.transaction(() => {
        db.exec(sql)
        const broken = db.pragma('foreign_key_check') as unknown[]
        if (broken.length > 0) {
          throw new Error(`Database upgrade to schema ${v + 1} failed: ${broken.length} broken reference(s).`)
        }
        db.pragma(`user_version = ${v + 1}`)
      })()
    }
  } finally {
    if (fkWasOn) db.pragma('foreign_keys = ON')
  }
}

/** Connection settings used for every database we open. */
export function configure(db: Database.Database): void {
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
}
