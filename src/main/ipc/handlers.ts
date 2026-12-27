import { BrowserWindow, ipcMain, shell } from 'electron'
import { API_CHANNEL, type ApiMethod, type ApiMethods, type ApiResponse } from '@shared/ipc-contract'
import type { SessionUser } from '@shared/types'
import { firstIssue, settingsSchema } from '@shared/validation'
import { AppError } from '../errors'
import { getDb } from '../db/connection'
import { listUsers } from '../db/repos/users'
import { listParties, listPartiesPage } from '../db/repos/parties'
import { listQualities, listQualitiesPage } from '../db/repos/qualities'
import { listEntries, listEntriesPage, lotInUse } from '../db/repos/entries'
import * as bills from '../db/repos/bills'
import { listPayments, listPaymentsPage } from '../db/repos/payments'
import { listCategories, listExpensesPage } from '../db/repos/expenses'
import { listOthersPage } from '../db/repos/others'
import { getSettings, saveSettings } from '../db/repos/settings'
import * as auth from '../services/auth'
import * as records from '../services/records'
import * as reports from '../services/reports'
import * as statements from '../services/statements'
import * as checks from '../services/checks'
import { createBackup, restoreBackup } from '../services/backup'
import { exportPdf, exportXlsx, printReport } from '../services/export'

/**
 * Access levels:
 *   public   – works without login (status, setup, login)
 *   session  – logged in, also allowed while the screen is locked (unlock, logout)
 *   user     – logged in and unlocked
 *   admin    – logged in, unlocked, admin role
 */
type Access = 'public' | 'session' | 'user' | 'admin'

interface Ctx {
  user: SessionUser | null
  win: BrowserWindow | null
}

type Handler<M extends ApiMethod> = {
  access: Access
  run: (input: Parameters<ApiMethods[M]>[0], ctx: Ctx) => ReturnType<ApiMethods[M]> | Promise<ReturnType<ApiMethods[M]>>
}

type Registry = { [M in ApiMethod]: Handler<M> }

const uid = (ctx: Ctx): number => ctx.user!.id

const handlers: Registry = {
  'auth.status': { access: 'public', run: () => auth.status(getDb()) },
  'auth.setup': { access: 'public', run: (i) => auth.setupAdmin(getDb(), i) },
  'auth.login': { access: 'public', run: (i) => auth.login(getDb(), i) },
  'auth.logout': { access: 'session', run: () => auth.logout() },
  'auth.lock': { access: 'session', run: () => auth.lock() },
  'auth.unlock': { access: 'session', run: (i) => auth.unlock(getDb(), i.password) },
  'auth.changePassword': {
    access: 'user',
    run: (i, ctx) => auth.changeOwnPassword(getDb(), uid(ctx), i.currentPassword, i.newPassword)
  },

  'users.list': { access: 'admin', run: () => listUsers(getDb()) },
  'users.create': { access: 'admin', run: (i) => auth.createUser(getDb(), i) },
  'users.setRole': { access: 'admin', run: (i) => auth.setRole(getDb(), i.id, i.role) },
  'users.resetPassword': { access: 'admin', run: (i) => auth.resetPassword(getDb(), i.id, i.newPassword) },
  'users.remove': { access: 'admin', run: (i, ctx) => auth.removeUser(getDb(), i.id, uid(ctx)) },

  'parties.list': { access: 'user', run: (i) => listParties(getDb(), i ?? {}) },
  'parties.page': { access: 'user', run: (i) => listPartiesPage(getDb(), i ?? {}) },
  'parties.create': { access: 'user', run: (i) => records.createParty(getDb(), i) },
  'parties.update': {
    access: 'user',
    run: ({ id, ...p }) => records.updateParty(getDb(), id, p)
  },
  'parties.delete': { access: 'user', run: (i) => records.deleteParty(getDb(), i.id) },

  'qualities.list': { access: 'user', run: (i) => listQualities(getDb(), i ?? {}) },
  'qualities.page': { access: 'user', run: (i) => listQualitiesPage(getDb(), i ?? {}) },
  'qualities.create': { access: 'user', run: (i) => records.createQuality(getDb(), i) },
  'qualities.update': {
    access: 'user',
    run: ({ id, ...q }) => records.updateQuality(getDb(), id, q)
  },
  'qualities.delete': { access: 'user', run: (i) => records.deleteQuality(getDb(), i.id) },

  'entries.list': { access: 'user', run: (i) => listEntries(getDb(), i) },
  'entries.page': { access: 'user', run: (i) => listEntriesPage(getDb(), i) },
  'entries.create': { access: 'user', run: (i, ctx) => records.createEntry(getDb(), i, uid(ctx)) },
  'entries.update': { access: 'user', run: ({ id, ...e }) => records.updateEntry(getDb(), id, e) },
  'entries.delete': { access: 'user', run: (i) => records.deleteEntry(getDb(), i.id) },
  'entries.lotInUse': { access: 'user', run: (i) => lotInUse(getDb(), i.kind, i.lotNo, i.excludeId) },

  'bills.page': { access: 'user', run: (i) => bills.listBills(getDb(), i) },
  'bills.get': { access: 'user', run: (i) => records.getBillDetail(getDb(), i.id) },
  'bills.candidates': { access: 'user', run: (i) => bills.billCandidates(getDb(), i.kind, i.partyId) },
  'bills.create': { access: 'user', run: (i, ctx) => records.createBill(getDb(), i, uid(ctx)) },
  'bills.cancel': { access: 'user', run: (i) => records.cancelBill(getDb(), i.id) },

  'investments.attach': { access: 'user', run: (i) => records.attachInvestments(getDb(), i) },
  'investments.detach': { access: 'user', run: (i) => records.detachInvestment(getDb(), i) },

  'payments.list': { access: 'user', run: (i) => listPayments(getDb(), i) },
  'payments.page': { access: 'user', run: (i) => listPaymentsPage(getDb(), i) },
  'payments.create': { access: 'user', run: (i, ctx) => records.createPayment(getDb(), i, uid(ctx)) },
  'payments.update': { access: 'user', run: ({ id, ...p }) => records.updatePayment(getDb(), id, p) },
  'payments.delete': { access: 'user', run: (i) => records.deletePayment(getDb(), i.id) },
  'payments.lotTotal': { access: 'user', run: (i) => records.paymentLotTotal(getDb(), i) },

  'investors.receivedFor': { access: 'user', run: (i) => reports.receivedFor(getDb(), i.investorId) },
  'records.get': { access: 'user', run: (i) => records.getRecord(getDb(), i) },
  'records.similar': { access: 'user', run: (i) => checks.similar(getDb(), i) },
  'profits.create': { access: 'user', run: (i, ctx) => records.createProfit(getDb(), i, uid(ctx)) },
  'profits.update': { access: 'user', run: ({ id, ...x }) => records.updateProfit(getDb(), id, x) },
  'profits.delete': { access: 'user', run: (i) => records.deleteProfit(getDb(), i.id) },

  'expenseCategories.list': { access: 'user', run: (i) => listCategories(getDb(), i?.includeInactive ?? false) },
  'expenseCategories.create': { access: 'user', run: (i) => records.createExpenseCategory(getDb(), i) },
  'expenseCategories.update': { access: 'user', run: ({ id, ...c }) => records.updateExpenseCategory(getDb(), id, c) },
  'expenseCategories.delete': { access: 'user', run: (i) => records.deleteExpenseCategory(getDb(), i.id) },
  'expenses.page': { access: 'user', run: (i) => listExpensesPage(getDb(), i) },
  'expenses.create': { access: 'user', run: (i, ctx) => records.createExpense(getDb(), i, uid(ctx)) },
  'expenses.update': { access: 'user', run: ({ id, ...e }) => records.updateExpense(getDb(), id, e) },
  'expenses.delete': { access: 'user', run: (i) => records.deleteExpense(getDb(), i.id) },
  'others.page': { access: 'user', run: (i) => listOthersPage(getDb(), i) },
  'others.create': { access: 'user', run: (i, ctx) => records.createOther(getDb(), i, uid(ctx)) },
  'others.update': { access: 'user', run: ({ id, ...e }) => records.updateOther(getDb(), id, e) },
  'others.delete': { access: 'user', run: (i) => records.deleteOther(getDb(), i.id) },
  'others.assets': { access: 'user', run: (i) => records.otherAssets(getDb(), i ?? {}) },

  'reports.partyLedger': {
    access: 'user',
    run: (i) => reports.partyLedger(getDb(), i.partyId, i.from, i.to, i.qualityId, i.account ?? null)
  },
  'reports.paymentsLedger': { access: 'user', run: (i) => reports.paymentsLedger(getDb(), i) },
  'reports.outstanding': { access: 'user', run: (i) => reports.outstanding(getDb(), i.asOf, i.qualityId) },
  'reports.partyActivity': { access: 'user', run: () => reports.partyActivity(getDb()) },
  'reports.lot': { access: 'user', run: (i) => reports.lotReport(getDb(), i.lotNo, i.qualityId) },
  'reports.investor': { access: 'user', run: (i) => reports.investorReport(getDb(), i.investorId, i.from, i.to) },
  'reports.profitLoss': { access: 'admin', run: (i) => statements.profitLoss(getDb(), i.from, i.to) },
  'reports.balanceSheet': { access: 'admin', run: (i) => statements.balanceSheet(getDb(), i.asOf) },
  'reports.trialBalance': { access: 'admin', run: (i) => statements.trialBalance(getDb(), i.asOf) },
  'reports.cashBook': { access: 'admin', run: (i) => statements.cashBook(getDb(), i.from, i.to, i.book) },
  'reports.gstSummary': { access: 'admin', run: (i) => statements.gstSummary(getDb(), i.from, i.to) },
  'reports.expenses': { access: 'user', run: (i) => statements.expenseReport(getDb(), i.from, i.to, i.categoryId) },
  'reports.dashboard': { access: 'admin', run: (i) => statements.dashboard(getDb(), i.asOf) },
  'reports.checkBooks': { access: 'admin', run: (i) => checks.checkBooks(getDb(), i.asOf) },

  'export.xlsx': { access: 'user', run: (i, ctx) => exportXlsx(ctx.win, i.doc) },
  'export.pdf': { access: 'user', run: (i, ctx) => exportPdf(ctx.win, i.doc) },
  'export.print': { access: 'user', run: (i) => printReport(i.doc) },

  'settings.get': { access: 'user', run: () => getSettings(getDb()) },
  'settings.update': {
    access: 'admin',
    run: (i) => {
      const parsed = settingsSchema.safeParse(i)
      if (!parsed.success) throw new AppError(firstIssue(parsed.error))
      return saveSettings(getDb(), parsed.data)
    }
  },

  'backup.create': { access: 'user', run: (_i, ctx) => createBackup(ctx.win) },
  'backup.restore': { access: 'admin', run: (_i, ctx) => restoreBackup(ctx.win) },

  'system.openPath': {
    access: 'user',
    run: async (i) => {
      const err = await shell.openPath(i.path)
      if (err) throw new AppError(err)
    }
  }
}

function checkAccess(access: Access): SessionUser | null {
  if (access === 'public') return auth.currentSession()?.user ?? null
  const s = auth.currentSession()
  if (!s) throw new AppError('Please log in.')
  if (access === 'session') return s.user
  if (s.locked) throw new AppError('The app is locked. Enter your password to continue.')
  if (access === 'admin' && s.user.role !== 'admin') throw new AppError('Only an admin can do this.')
  return s.user
}

export function registerIpc(): void {
  ipcMain.handle(API_CHANNEL, async (event, method: string, input: unknown): Promise<ApiResponse<unknown>> => {
    const handler = (handlers as Record<string, Handler<ApiMethod>>)[method]
    if (!handler) return { ok: false, error: `Unknown method: ${method}` }
    try {
      const user = checkAccess(handler.access)
      const win = BrowserWindow.fromWebContents(event.sender)
      const data = await handler.run(input as never, { user, win })
      return { ok: true, data: data ?? null }
    } catch (err) {
      if (err instanceof AppError) return { ok: false, error: err.message }
      console.error(`[ipc] ${method} failed:`, err)
      const msg = err instanceof Error ? err.message : String(err)
      return { ok: false, error: `Something went wrong: ${msg}` }
    }
  })
}
