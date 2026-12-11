import type { ReportDoc } from './report'
import type {
  AuthStatus,
  BackupResult,
  EntryFilter,
  EntryTotals,
  InvestorReport,
  LotReport,
  LotTotal,
  OutstandingReport,
  PageOf,
  PageQuery,
  Party,
  PartyActivity,
  PartyFilter,
  PartyInput,
  PartyLedgerReport,
  Payment,
  PaymentDirection,
  PaymentFilter,
  PaymentInput,
  PaymentsLedgerReport,
  PaymentTotals,
  Quality,
  QualityFilter,
  Role,
  SessionUser,
  Settings,
  TradeEntry,
  TradeEntryInput,
  TradeKind,
  User
} from './types'

/**
 * Every call from the renderer goes through one IPC channel ("api") as
 * (method, input). Each method takes a single input object and returns a value.
 */
export interface ApiMethods {
  'auth.status': (input: void) => AuthStatus
  'auth.setup': (input: { username: string; password: string }) => SessionUser
  'auth.login': (input: { username: string; password: string }) => SessionUser
  'auth.logout': (input: void) => void
  'auth.lock': (input: void) => void
  'auth.unlock': (input: { password: string }) => void
  'auth.changePassword': (input: { currentPassword: string; newPassword: string }) => void

  'users.list': (input: void) => User[]
  'users.create': (input: { username: string; password: string; role: Role }) => User
  'users.setRole': (input: { id: number; role: Role }) => void
  'users.resetPassword': (input: { id: number; newPassword: string }) => void
  'users.remove': (input: { id: number }) => void

  'parties.list': (input: {
    usage?: 'supplier' | 'customer' | 'investor'
    includeInvestors?: boolean
    includeInactive?: boolean
  }) => Party[]
  /** one batch of the Parties list, by name */
  'parties.page': (input: PartyFilter & PageQuery) => PageOf<Party>
  'parties.create': (input: PartyInput) => Party
  'parties.update': (input: PartyInput & { id: number }) => Party
  'parties.delete': (input: { id: number }) => void

  'qualities.list': (input: { includeInactive?: boolean }) => Quality[]
  'qualities.page': (input: QualityFilter & PageQuery) => PageOf<Quality>
  'qualities.create': (input: { name: string }) => Quality
  'qualities.update': (input: { id: number; name: string; isActive: boolean }) => Quality
  'qualities.delete': (input: { id: number }) => void

  'entries.list': (input: EntryFilter) => TradeEntry[]
  /** one batch of purchases or sales by date, with the count and totals of every matching entry */
  'entries.page': (input: EntryFilter & PageQuery) => PageOf<TradeEntry, EntryTotals>
  'entries.create': (input: TradeEntryInput) => TradeEntry
  'entries.update': (input: TradeEntryInput & { id: number }) => TradeEntry
  'entries.delete': (input: { id: number }) => void
  'entries.lotInUse': (input: { kind: TradeKind; lotNo: number; excludeId?: number }) => boolean

  /** attach purchases to an investor, or change the investor's share of them */
  'investments.attach': (input: { investorId: number; items: { entryId: number; shareBp: number }[] }) => void
  'investments.detach': (input: { investorId: number; entryId: number }) => void

  'payments.list': (input: PaymentFilter) => Payment[]
  'payments.page': (input: PaymentFilter & PageQuery) => PageOf<Payment, PaymentTotals>
  'payments.create': (input: PaymentInput) => Payment
  'payments.update': (input: PaymentInput & { id: number }) => Payment
  'payments.delete': (input: { id: number }) => void
  /** a party's total on a lot and what has been paid against it (for the Percent field) */
  'payments.lotTotal': (input: { partyId: number; lotNo: number; direction: PaymentDirection; excludeId?: number }) => LotTotal

  /** from omitted = from the beginning */
  'reports.partyLedger': (input: { partyId: number; from?: string; to?: string; qualityId?: number }) => PartyLedgerReport
  /** from / to omitted = no limit */
  'reports.paymentsLedger': (input: PaymentFilter) => PaymentsLedgerReport
  'reports.outstanding': (input: { asOf: string; qualityId?: number }) => OutstandingReport
  /** every party with any purchase, sale or payment */
  'reports.partyActivity': (input: void) => PartyActivity[]
  'reports.lot': (input: { lotNo: number; qualityId?: number }) => LotReport
  'reports.investor': (input: { investorId: number; from?: string; to?: string }) => InvestorReport

  'export.xlsx': (input: { doc: ReportDoc }) => string | null
  'export.pdf': (input: { doc: ReportDoc }) => string | null
  'export.print': (input: { doc: ReportDoc }) => void

  'settings.get': (input: void) => Settings
  'settings.update': (input: Settings) => Settings

  'backup.create': (input: void) => BackupResult | null
  'backup.restore': (input: void) => { restarting: boolean }

  'system.openPath': (input: { path: string }) => void
}

export type ApiMethod = keyof ApiMethods
export type ApiInput<M extends ApiMethod> = Parameters<ApiMethods[M]>[0]
export type ApiOutput<M extends ApiMethod> = ReturnType<ApiMethods[M]>

export type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: string }

/** What the preload script exposes as window.greybook */
export interface PreloadBridge {
  call(method: string, input: unknown): Promise<ApiResponse<unknown>>
}

export const API_CHANNEL = 'api'
