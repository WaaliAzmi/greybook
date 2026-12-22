import type Database from 'better-sqlite3'
import type { Settings } from '@shared/types'

const DEFAULTS: Settings = {
  businessName: '',
  businessAddress: '',
  businessPhone: '',
  defaultGstBp: 500,
  idleLockMinutes: 30,
  reportPaper: 'A4',
  businessNtn: '',
  openingCashPaisa: 0,
  openingBankPaisa: 0
}

export function getSettings(db: Database.Database): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const kv = new Map(rows.map((r) => [r.key, r.value]))
  const num = (k: keyof Settings, d: number): number => {
    const v = Number(kv.get(k))
    return Number.isFinite(v) ? v : d
  }
  return {
    businessName: kv.get('businessName') ?? DEFAULTS.businessName,
    businessAddress: kv.get('businessAddress') ?? DEFAULTS.businessAddress,
    businessPhone: kv.get('businessPhone') ?? DEFAULTS.businessPhone,
    defaultGstBp: num('defaultGstBp', DEFAULTS.defaultGstBp),
    idleLockMinutes: num('idleLockMinutes', DEFAULTS.idleLockMinutes),
    reportPaper: kv.get('reportPaper') === 'Legal' ? 'Legal' : 'A4',
    businessNtn: kv.get('businessNtn') ?? DEFAULTS.businessNtn,
    openingCashPaisa: num('openingCashPaisa', DEFAULTS.openingCashPaisa),
    openingBankPaisa: num('openingBankPaisa', DEFAULTS.openingBankPaisa)
  }
}

export function saveSettings(db: Database.Database, s: Settings): Settings {
  const stmt = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )
  db.transaction(() => {
    for (const [k, v] of Object.entries(s)) stmt.run(k, String(v))
  })()
  return getSettings(db)
}
