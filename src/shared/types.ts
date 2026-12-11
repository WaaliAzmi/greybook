export type Role = 'admin' | 'user'
export type PartyType = 'supplier' | 'customer' | 'both' | 'investor'
export type Side = 'Dr' | 'Cr'
export type TradeKind = 'purchase' | 'sale'
export type PaymentDirection = 'received' | 'paid'
export type PaymentMode = 'cash' | 'bank' | 'cheque' | 'online'

export const PAYMENT_MODES: PaymentMode[] = ['cash', 'bank', 'cheque', 'online']
export const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = {
  cash: 'Cash',
  bank: 'Bank',
  cheque: 'Cheque',
  online: 'Online'
}

export const PARTY_TYPE_LABEL: Record<PartyType, string> = {
  supplier: 'Supplier',
  customer: 'Customer',
  both: 'Both',
  investor: 'Investor'
}

/** 100% in basis points: an investor's share of a purchase is 1..10000 */
export const FULL_SHARE_BP = 10000

export interface SessionUser {
  id: number
  username: string
  role: Role
}

export interface User extends SessionUser {
  isActive: boolean
  createdAt: string
}

export interface AuthStatus {
  needsSetup: boolean
  user: SessionUser | null
  locked: boolean
}

export interface Party {
  id: number
  name: string
  type: PartyType
  phone: string | null
  address: string | null
  ntnGst: string | null
  openingBalancePaisa: number
  openingSide: Side
  isActive: boolean
}

export type PartyInput = Omit<Party, 'id'>

export interface Quality {
  id: number
  name: string
  isActive: boolean
  /** number of purchases + sales using this quality */
  entryCount: number
}

/** One investor's share of a purchase. */
export interface InvestorShareInput {
  investorId: number
  /** share of the purchase total (with GST) in basis points: 2500 = 25% */
  shareBp: number
}

export interface PurchaseInvestor extends InvestorShareInput {
  investorName: string
  /** shareBp of the purchase's total with GST, rounded to the paisa */
  amountPaisa: number
}

export interface TradeEntryInput {
  kind: TradeKind
  date: string
  /** optional: the lot number sometimes comes later */
  lotNo: number | null
  po: string | null
  partyId: number
  /** required when saving; null only on entries saved before qualities existed */
  qualityId: number | null
  metersCm: number
  lShortCm: number
  rejectionCm: number
  ratePaisa: number
  gstApplicable: boolean
  gstRateBp: number
  remarks: string | null
  /**
   * Purchases only: the investors funding it (shares add up to at most 100%; the rest is the
   * business's own money). Omitted on update = leave the investors as they are.
   */
  investors?: InvestorShareInput[]
}

export interface TradeEntry extends Omit<TradeEntryInput, 'investors'> {
  id: number
  /** purchases only; [] for sales */
  investors: PurchaseInvestor[]
  partyName: string
  qualityName: string | null
  netMetersCm: number
  amountExGstPaisa: number
  gstAmountPaisa: number
  amountIncGstPaisa: number
  /**
   * Payments with this party against this entry's Lot No. ('paid' for a purchase, 'received' for a
   * sale) cover the party's total with GST on that lot. Always false without a Lot No.
   */
  paidInFull: boolean
  createdAt: string
  updatedAt: string
}

/** Highest percent a payment can record: 1000% (in basis points). */
export const MAX_PERCENT_BP = 100000

export interface PaymentInput {
  direction: PaymentDirection
  date: string
  partyId: number
  amountPaisa: number
  mode: PaymentMode
  reference: string | null
  againstLotNo: number | null
  /** the "For" line on investor payments */
  remarks: string | null
  /**
   * Optional percent, in basis points: of the party's total for `againstLotNo`, or of the
   * investor's received payment `againstPaymentId`. Stored as entered; the amount is what counts.
   */
  percentBp?: number | null
  /** Paid to an investor against one of their earlier received payments. */
  againstPaymentId?: number | null
}

export interface Payment extends PaymentInput {
  id: number
  partyName: string
  percentBp: number | null
  againstPaymentId: number | null
  /** the received payment this one is against, for showing "10% of Rs 500,000 (10/11/2026)" */
  againstPayment: { date: string; amountPaisa: number; remarks: string | null } | null
  /** payments with this party against this lot, in this direction, cover the party's total on it */
  lotPaidInFull: boolean
  createdAt: string
  updatedAt: string
}

/** A party's total on one lot, and how much has been paid against it so far. */
export interface LotTotal {
  /** the party's purchases (for 'paid') or sales (for 'received') on the lot, with GST */
  totalPaisa: number
  /** payments with the party against the lot in that direction, without the one being edited */
  paidPaisa: number
}

export interface Settings {
  businessName: string
  businessAddress: string
  businessPhone: string
  defaultGstBp: number
  idleLockMinutes: number
  reportPaper: 'A4' | 'Legal'
}

export interface EntryFilter {
  kind: TradeKind
  from?: string
  to?: string
  partyId?: number
  lotNo?: number
  /** only entries without a Lot No. yet */
  noLot?: boolean
  qualityId?: number
  /** purchases funded (in part) by this investor */
  investorId?: number
  /** purchases whose investors' shares add up to less than 100% */
  unfunded?: boolean
  /** 'full' = paid (received) in full, see TradeEntry.paidInFull; 'notFull' = everything else */
  paid?: 'full' | 'notFull'
}

export interface PaymentFilter {
  direction?: PaymentDirection
  from?: string
  to?: string
  partyId?: number
  mode?: PaymentMode
  /** part of the remarks ("For") or reference */
  search?: string
}

/* ---------- Lists in batches ---------- */

export type SortDir = 'asc' | 'desc'
/** Batch sizes the lists offer; the first is the default. */
export const PAGE_SIZES = [25, 50, 75, 100] as const
export const DEFAULT_PAGE_SIZE = 25

/** Which batch to load: page counts from 1. Lists sort by date (parties and qualities by name). */
export interface PageQuery {
  page: number
  pageSize: number
  sort: SortDir
}

export interface PageOf<T, Totals = null> {
  rows: T[]
  /** how many rows match the filters, across all pages */
  total: number
  page: number
  pageSize: number
  /** sums over every matching row, not just this page */
  totals: Totals
}

export interface EntryTotals {
  metersCm: number
  lShortCm: number
  rejectionCm: number
  netMetersCm: number
  amountExGstPaisa: number
  gstAmountPaisa: number
  amountIncGstPaisa: number
}

export interface PaymentTotals {
  amountPaisa: number
}

export interface PartyFilter {
  type?: PartyType
  /** part of the name or phone */
  search?: string
  includeInactive?: boolean
}

export interface QualityFilter {
  /** part of the name (spaces don't matter) */
  search?: string
  includeInactive?: boolean
}

/* ---------- Reports ---------- */

export interface PartyLedgerReport {
  party: Party
  /** null = no limit on that side */
  from: string | null
  to: string | null
  /**
   * Set when filtered to one quality. Rows are then that quality's sales/purchases only:
   * no payments, opening 0, so the balance fields are not an account balance.
   */
  qualityName: string | null
  openingPaisa: number
  rows: import('./ledger').LedgerRow[]
  totals: import('./ledger').LedgerTotals
  closingPaisa: number
}

export interface PaymentsLedgerReport {
  /** null = no limit on that side */
  from: string | null
  to: string | null
  payments: Payment[]
  byMode: { mode: PaymentMode; receivedPaisa: number; paidPaisa: number }[]
  totalReceivedPaisa: number
  totalPaidPaisa: number
}

export interface OutstandingRow {
  partyId: number
  name: string
  type: PartyType
  phone: string | null
  /** signed: + Dr, − Cr */
  openingPaisa: number
  salesPaisa: number
  purchasesPaisa: number
  receivedPaisa: number
  paidPaisa: number
  /** signed: + Dr (receivable), − Cr (payable) */
  balancePaisa: number
}

/** One party's billing in a single quality (no payments: those are not recorded per quality). */
export interface QualityBillingRow {
  partyId: number
  name: string
  type: PartyType
  phone: string | null
  salesNetMetersCm: number
  salesExGstPaisa: number
  salesPaisa: number
  purchasesNetMetersCm: number
  purchasesExGstPaisa: number
  purchasesPaisa: number
}

/**
 * How many purchases, sales and payments each party has (every date). The party lists on
 * Purchases, Sales, Payments and the registers show it beside the party's balance.
 */
export interface PartyActivity {
  partyId: number
  purchaseCount: number
  purchaseNetMetersCm: number
  saleCount: number
  saleNetMetersCm: number
  receivedCount: number
  /** null = nothing received yet */
  lastReceivedDate: string | null
  paidCount: number
  lastPaidDate: string | null
}

export interface OutstandingReport {
  asOf: string
  /** set when filtered to one quality; then `rows` is empty and `qualityRows` holds the billing */
  qualityName: string | null
  rows: OutstandingRow[]
  qualityRows: QualityBillingRow[]
}

export interface LotReport {
  lotNo: number
  /** set when the report is filtered to one quality */
  qualityName: string | null
  purchases: TradeEntry[]
  sales: TradeEntry[]
  payments: Payment[]
}

/** One purchase an investor has a share in. */
export interface InvestmentRow {
  entryId: number
  date: string
  lotNo: number | null
  supplierName: string
  qualityName: string | null
  netMetersCm: number
  /** the whole purchase, with GST */
  purchasePaisa: number
  shareBp: number
  /** the investor's part of the purchase */
  amountPaisa: number
  /** all investors' shares of this purchase together */
  totalShareBp: number
  /** the supplier has been paid in full for this purchase's lot */
  paidInFull: boolean
}

/**
 * Investor statement. Purchases are what the investor's money funded (they don't change the
 * balance); the balance is the investor's account: opening + paid to them − received from them
 * (negative = Cr = we owe the investor).
 */
export interface InvestorReport {
  investor: Party
  /** null = no limit on that side */
  from: string | null
  to: string | null
  purchases: InvestmentRow[]
  investedPaisa: number
  payments: Payment[]
  /** signed (+ Dr, − Cr): opening balance plus payments before `from` */
  openingPaisa: number
  /** capital received from the investor in the period */
  receivedPaisa: number
  /** returns / profit paid to the investor in the period */
  paidPaisa: number
  /** signed balance at `to` */
  closingPaisa: number
}

export interface BackupResult {
  path: string
}
