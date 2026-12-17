import { copyFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import Database from 'better-sqlite3'
import type { BackupResult } from '@shared/types'
import { formatLongDate, toIsoDate } from '@shared/dates'
import { safeFileName } from '@shared/report'
import { getSettings } from '../db/repos/settings'
import { AppError } from '../errors'
import { closeDb, dbPath, getDb } from '../db/connection'
import { SCHEMA_VERSION } from '../db/migrate'

const p2 = (n: number): string => String(n).padStart(2, '0')
const stamp = (): string => {
  const d = new Date()
  return `${toIsoDate(d)}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`
}

/** "GreyBook Backup - Demo Traders - 17 Dec 2026 1530.db" */
export function backupFileName(businessName: string, d = new Date()): string {
  const when = `${formatLongDate(toIsoDate(d))} ${p2(d.getHours())}${p2(d.getMinutes())}`
  return safeFileName(['GreyBook Backup', businessName.trim(), when].filter(Boolean).join(' - ')) + '.db'
}

const REQUIRED_TABLES = ['users', 'parties', 'trade_entries', 'payments', 'settings']

/** Uses SQLite's online backup API, so it is safe while the app is running. */
export async function createBackup(win: BrowserWindow | null): Promise<BackupResult | null> {
  const opts = {
    title: 'Save backup',
    defaultPath: join(app.getPath('documents'), backupFileName(getSettings(getDb()).businessName)),
    filters: [{ name: 'GreyBook backup', extensions: ['db'] }]
  }
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (res.canceled || !res.filePath) return null
  await getDb().backup(res.filePath)
  return { path: res.filePath }
}

/** Throws AppError if the file is not a GreyBook database this version can open. */
export function validateBackupFile(file: string): void {
  let probe: Database.Database | null = null
  try {
    probe = new Database(file, { readonly: true, fileMustExist: true })
    const integrity = probe.pragma('quick_check', { simple: true })
    if (integrity !== 'ok') throw new AppError('The backup file is damaged (integrity check failed).')
    const tables = new Set(
      (probe.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name)
    )
    if (!REQUIRED_TABLES.every((t) => tables.has(t))) throw new AppError('This file is not a GreyBook backup.')
    const version = probe.pragma('user_version', { simple: true }) as number
    if (version > SCHEMA_VERSION) throw new AppError('This backup was made by a newer version of GreyBook.')
    const users = (probe.prepare('SELECT COUNT(*) AS n FROM users WHERE is_active=1').get() as { n: number }).n
    if (users === 0) throw new AppError('This backup has no user accounts, so nobody could log in after restoring.')
  } catch (err) {
    if (err instanceof AppError) throw err
    throw new AppError('This file is not a valid GreyBook backup.')
  } finally {
    probe?.close()
  }
}

/**
 * Replace the live database with a backup file, then restart the app.
 * The current database is kept next to it as greybook.pre-restore-<time>.db.
 */
export async function restoreBackup(win: BrowserWindow | null): Promise<{ restarting: boolean }> {
  const opts = {
    title: 'Restore from backup',
    properties: ['openFile' as const],
    filters: [{ name: 'GreyBook backup', extensions: ['db'] }]
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  const file = res.filePaths[0]
  if (res.canceled || !file) return { restarting: false }
  if (file === dbPath()) throw new AppError('That is the live database file. Choose a backup file instead.')
  validateBackupFile(file)

  const confirmOpts = {
    type: 'warning' as const,
    buttons: ['Restore and restart', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    title: 'Restore backup',
    message: 'Replace ALL current data with this backup?',
    detail: `${file}\n\nYour current data will be kept as a safety copy in the app data folder. GreyBook will restart.`
  }
  const answer = win ? await dialog.showMessageBox(win, confirmOpts) : await dialog.showMessageBox(confirmOpts)
  if (answer.response !== 0) return { restarting: false }

  const live = dbPath()
  const safety = live.replace(/\.db$/, `.pre-restore-${stamp()}.db`)
  await getDb().backup(safety)
  closeDb()
  for (const ext of ['-wal', '-shm']) if (existsSync(live + ext)) rmSync(live + ext)
  copyFileSync(file, live)

  setTimeout(() => {
    app.relaunch()
    app.exit(0)
  }, 300)
  return { restarting: true }
}
