import type Database from 'better-sqlite3'
import type { Role, User } from '@shared/types'

interface UserRow {
  id: number
  username: string
  password_hash: string
  role: Role
  is_active: number
  created_at: string
}

export interface UserWithHash extends User {
  passwordHash: string
}

const map = (r: UserRow): UserWithHash => ({
  id: r.id,
  username: r.username,
  role: r.role,
  isActive: r.is_active === 1,
  createdAt: r.created_at,
  passwordHash: r.password_hash
})

const strip = ({ passwordHash: _h, ...u }: UserWithHash): User => u

export function countUsers(db: Database.Database): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n
}

export function countActiveAdmins(db: Database.Database): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND is_active=1").get() as { n: number }).n
}

export function findByUsername(db: Database.Database, username: string): UserWithHash | null {
  const r = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined
  return r ? map(r) : null
}

export function getUser(db: Database.Database, id: number): UserWithHash | null {
  const r = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined
  return r ? map(r) : null
}

export function listUsers(db: Database.Database): User[] {
  return (db.prepare('SELECT * FROM users WHERE is_active = 1 ORDER BY username').all() as UserRow[]).map((r) =>
    strip(map(r))
  )
}

export function insertUser(db: Database.Database, username: string, passwordHash: string, role: Role): User {
  const info = db
    .prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
    .run(username, passwordHash, role)
  return strip(getUser(db, Number(info.lastInsertRowid))!)
}

/** Bring back a removed user under the same username with a new password and role. */
export function reactivateUser(db: Database.Database, id: number, passwordHash: string, role: Role): User {
  db.prepare(
    "UPDATE users SET password_hash=?, role=?, is_active=1, updated_at=datetime('now','localtime') WHERE id=?"
  ).run(passwordHash, role, id)
  return strip(getUser(db, id)!)
}

export function setUserRole(db: Database.Database, id: number, role: Role): void {
  db.prepare("UPDATE users SET role=?, updated_at=datetime('now','localtime') WHERE id=?").run(role, id)
}

export function setUserPassword(db: Database.Database, id: number, passwordHash: string): void {
  db.prepare("UPDATE users SET password_hash=?, updated_at=datetime('now','localtime') WHERE id=?").run(passwordHash, id)
}

export function deactivateUser(db: Database.Database, id: number): void {
  db.prepare("UPDATE users SET is_active=0, updated_at=datetime('now','localtime') WHERE id=?").run(id)
}
