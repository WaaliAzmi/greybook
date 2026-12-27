import type { ReportDoc } from './report'
import type {
  EditableRecord,
  RecordRef,
  SimilarQuery,
  SimilarRecord,
  BookCheckReport,
  AuthStatus,
  BackupResult,
  Bill,
  BillCandidates,
  BillDetail,
  BillFilter,
  BillInput,
  BalanceSheetReport,
  CashBookKind,
  CashBookReport,
  EntryFilter,
  EntryTotals,
  Expense,
  ExpenseCategory,
  ExpenseFilter,
  ExpenseInput,
  DashboardReport,
  ExpenseReport,
  FixedAsset,
  GstSummaryReport,
  OtherEntry,
  OtherEntryFilter,
  OtherEntryInput,
  OtherEntryTotals,
  InvestorProfit,
  InvestorProfitInput,
  InvestorReport,
  LedgerView,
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
  PartyType,
  Payment,
  PaymentDirection,
  PaymentFilter,
  PaymentInput,
  PaymentsLedgerReport,
  PaymentTotals,
  ProfitLossReport,
  Quality,
  ReceivedForRow,
  QualityFilter,
  Role,
  SessionUser,
  Settings,
  TradeEntry,
  TradeEntryInput,
  TradeKind,
  TrialBalanceReport,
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

  /** parties of one type (all types when omitted), by name */
  'parties.list': (input: { usage?: PartyType; includeInactive?: boolean }) => Party[]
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

  'bills.page': (input: BillFilter & PageQuery) => PageOf<Bill>
  'bills.get': (input: { id: number }) => BillDetail
  'bills.candidates': (input: { kind: TradeKind; partyId: number }) => BillCandidates
  'bills.create': (input: BillInput) => BillDetail
  'bills.cancel': (input: { id: number }) => BillDetail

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

  /** the investor's received payments with profit owed and paid for each (for "Paid for" / "Received for") */
  'investors.receivedFor': (input: { investorId: number }) => ReceivedForRow[]
  /** one entry, payment, profit, expense or Other entry, to edit it from a report */
  'records.get': (input: RecordRef) => EditableRecord
  /** saved records that look like a new one (same party, quality / category, meters or amount, and date) */
  'records.similar': (input: SimilarQuery) => SimilarRecord[]
  'profits.create': (input: InvestorProfitInput) => InvestorProfit
  'profits.update': (input: InvestorProfitInput & { id: number }) => InvestorProfit
  'profits.delete': (input: { id: number }) => void

  'expenseCategories.list': (input: { includeInactive?: boolean }) => ExpenseCategory[]
  'expenseCategories.create': (input: { name: string }) => ExpenseCategory
  'expenseCategories.update': (input: { id: number; name: string; isActive: boolean }) => ExpenseCategory
  'expenseCategories.delete': (input: { id: number }) => void
  'expenses.page': (input: ExpenseFilter & PageQuery) => PageOf<Expense, PaymentTotals>
  'expenses.create': (input: ExpenseInput) => Expense
  'expenses.update': (input: ExpenseInput & { id: number }) => Expense
  'expenses.delete': (input: { id: number }) => void

  /** Other entries: amounts owed that are not for cloth (a fixed asset bought or sold, other income or expense) */
  'others.page': (input: OtherEntryFilter & PageQuery) => PageOf<OtherEntry, OtherEntryTotals>
  'others.create': (input: OtherEntryInput) => OtherEntry
  'others.update': (input: OtherEntryInput & { id: number }) => OtherEntry
  'others.delete': (input: { id: number }) => void
  /** fixed assets bought and not sold, for "Asset sold"; with saleId, also the asset that entry sold */
  'others.assets': (input: { saleId?: number }) => FixedAsset[]

  /** from omitted = from the beginning */
  /** account omitted = all of the party's accounts together */
  'reports.partyLedger': (input: {
    partyId: number
    from?: string
    to?: string
    qualityId?: number
    account?: Exclude<LedgerView, null>
  }) => PartyLedgerReport
  /** from / to omitted = no limit */
  'reports.paymentsLedger': (input: PaymentFilter) => PaymentsLedgerReport
  'reports.outstanding': (input: { asOf: string; qualityId?: number }) => OutstandingReport
  /** every party with any purchase, sale or payment */
  'reports.partyActivity': (input: void) => PartyActivity[]
  'reports.lot': (input: { lotNo: number; qualityId?: number }) => LotReport
  'reports.investor': (input: { investorId: number; from?: string; to?: string }) => InvestorReport
  'reports.profitLoss': (input: { from?: string; to?: string }) => ProfitLossReport
  'reports.balanceSheet': (input: { asOf: string }) => BalanceSheetReport
  'reports.trialBalance': (input: { asOf: string }) => TrialBalanceReport
  'reports.cashBook': (input: { from?: string; to?: string; book: CashBookKind }) => CashBookReport
  'reports.gstSummary': (input: { from?: string; to?: string }) => GstSummaryReport
  'reports.expenses': (input: { from?: string; to?: string; categoryId?: number }) => ExpenseReport
  'reports.dashboard': (input: { asOf: string }) => DashboardReport
  /** possible double entries, and the books' figures worked out again and compared */
  'reports.checkBooks': (input: { asOf: string }) => BookCheckReport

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
