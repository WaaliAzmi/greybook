import type Database from 'better-sqlite3'
import bcrypt from 'bcryptjs'
import type { AuthStatus, Role, SessionUser, User } from '@shared/types'
import { credentialsSchema, firstIssue, loginSchema, newUserSchema, passwordSchema } from '@shared/validation'
import { AppError } from '../errors'
import * as users from '../db/repos/users'

const BCRYPT_COST = 10

/** One desktop app = one session, held in the main process. */
let session: { user: SessionUser; locked: boolean } | null = null

export function currentSession(): { user: SessionUser; locked: boolean } | null {
  return session
}

/** for tests */
export function resetSession(): void {
  session = null
}

export function status(db: Database.Database): AuthStatus {
  return {
    needsSetup: users.countUsers(db) === 0,
    user: session?.user ?? null,
    locked: session?.locked ?? false
  }
}

const toSession = (u: { id: number; username: string; role: Role }): SessionUser => ({
  id: u.id,
  username: u.username,
  role: u.role
})

export async function setupAdmin(db: Database.Database, input: { username: string; password: string }): Promise<SessionUser> {
  const parsed = credentialsSchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  if (users.countUsers(db) > 0) throw new AppError('The admin account has already been created.')
  const hash = await bcrypt.hash(parsed.data.password, BCRYPT_COST)
  const u = users.insertUser(db, parsed.data.username, hash, 'admin')
  session = { user: toSession(u), locked: false }
  return session.user
}

export async function login(db: Database.Database, input: { username: string; password: string }): Promise<SessionUser> {
  const parsed = loginSchema.safeParse(input)
  if (!parsed.success) throw new AppError('Enter username and password.')
  const u = users.findByUsername(db, parsed.data.username)
  const ok = u !== null && u.isActive && (await bcrypt.compare(parsed.data.password, u.passwordHash))
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600)) // slow down guessing
    throw new AppError('Incorrect username or password.')
  }
  session = { user: toSession(u), locked: false }
  return session.user
}

export function logout(): void {
  session = null
}

export function lock(): void {
  if (session) session.locked = true
}

export async function unlock(db: Database.Database, password: string): Promise<void> {
  if (!session) throw new AppError('Not logged in.')
  const u = users.getUser(db, session.user.id)
  if (!u || !u.isActive) {
    session = null
    throw new AppError('This account is no longer active.')
  }
  if (!(await bcrypt.compare(password, u.passwordHash))) {
    await new Promise((r) => setTimeout(r, 600))
    throw new AppError('Incorrect password.')
  }
  session.locked = false
}

export async function changeOwnPassword(
  db: Database.Database,
  userId: number,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const u = users.getUser(db, userId)
  if (!u) throw new AppError('User not found.')
  if (!(await bcrypt.compare(currentPassword, u.passwordHash))) throw new AppError('Current password is incorrect.')
  const p = passwordSchema.safeParse(newPassword)
  if (!p.success) throw new AppError(firstIssue(p.error))
  users.setUserPassword(db, userId, await bcrypt.hash(p.data, BCRYPT_COST))
}

/* ---------- user management (admin) ---------- */

export async function createUser(
  db: Database.Database,
  input: { username: string; password: string; role: Role }
): Promise<User> {
  const parsed = newUserSchema.safeParse(input)
  if (!parsed.success) throw new AppError(firstIssue(parsed.error))
  const { username, password, role } = parsed.data
  const hash = await bcrypt.hash(password, BCRYPT_COST)
  const existing = users.findByUsername(db, username)
  if (existing) {
    if (existing.isActive) throw new AppError(`Username "${username}" is already taken.`)
    return users.reactivateUser(db, existing.id, hash, role)
  }
  return users.insertUser(db, username, hash, role)
}

function guardLastAdmin(db: Database.Database, id: number): void {
  const u = users.getUser(db, id)
  if (!u || !u.isActive) throw new AppError('User not found.')
  if (u.role === 'admin' && users.countActiveAdmins(db) <= 1) {
    throw new AppError('This is the only admin account. Make another user an admin first.')
  }
}

export function setRole(db: Database.Database, id: number, role: Role): void {
  if (role !== 'admin') guardLastAdmin(db, id)
  users.setUserRole(db, id, role)
  if (session && session.user.id === id) session.user = { ...session.user, role }
}

export async function resetPassword(db: Database.Database, id: number, newPassword: string): Promise<void> {
  const p = passwordSchema.safeParse(newPassword)
  if (!p.success) throw new AppError(firstIssue(p.error))
  const u = users.getUser(db, id)
  if (!u || !u.isActive) throw new AppError('User not found.')
  users.setUserPassword(db, id, await bcrypt.hash(p.data, BCRYPT_COST))
}

export function removeUser(db: Database.Database, id: number, actingUserId: number): void {
  if (id === actingUserId) throw new AppError('You cannot remove your own account while logged in.')
  guardLastAdmin(db, id)
  users.deactivateUser(db, id)
}
