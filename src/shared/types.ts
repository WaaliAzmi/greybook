export type Role = 'admin' | 'user'
export type PartyType = 'supplier' | 'customer' | 'both'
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

export interface TradeEntryInput {
  kind: TradeKind
  date: string
  lotNo: number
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
}

export interface TradeEntry extends TradeEntryInput {
  id: number
  partyName: string
  qualityName: string | null
  netMetersCm: number
  amountExGstPaisa: number
  gstAmountPaisa: number
  amountIncGstPaisa: number
  createdAt: string
  updatedAt: string
}

export interface PaymentInput {
  direction: PaymentDirection
  date: string
  partyId: number
  amountPaisa: number
  mode: PaymentMode
  reference: string | null
  againstLotNo: number | null
  remarks: string | null
}

export interface Payment extends PaymentInput {
  id: number
  partyName: string
  createdAt: string
  updatedAt: string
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
  qualityId?: number
}

export interface PaymentFilter {
  direction?: PaymentDirection
  from?: string
  to?: string
  partyId?: number
  mode?: PaymentMode
}

/* ---------- Reports ---------- */

export interface PartyLedgerReport {
  party: Party
  from: string
  to: string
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
  from: string
  to: string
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

export interface BackupResult {
  path: string
}
