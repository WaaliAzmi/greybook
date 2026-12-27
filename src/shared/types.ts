export type Role = 'admin' | 'user'
/**
 * What a party is to the business. A party can be several of these, except a broker and an Other
 * account (each alone). An Other account is not a trading party (e.g. "Car loan", "Director"): it
 * only has an Other account, for Other entries and payments For: Other.
 */
export type PartyType = 'supplier' | 'customer' | 'investor' | 'broker' | 'account'
export type Side = 'Dr' | 'Cr'
export type TradeKind = 'purchase' | 'sale'
export type PaymentDirection = 'received' | 'paid'
export type PaymentMode = 'cash' | 'bank' | 'cheque' | 'online'
/**
 * Which of the party's accounts a payment belongs to, decided by where it is recorded:
 * Payments Received / Paid = 'trade' (customer / supplier) or 'other' (For: Other, not cloth),
 * Investors = 'investor', Brokers = 'broker'.
 */
export type PaymentAccount = 'trade' | 'investor' | 'broker' | 'other'
/** The accounts a party type gives, each with an opening balance. A broker's payments are expenses (brokerage). */
export type AccountType = 'supplier' | 'customer' | 'investor'
/**
 * The accounts that carry a balance: the party type accounts, and 'other' (Other entries and the
 * payments For: Other), which any party can have.
 */
export type BalanceAccount = AccountType | 'other'

export const PARTY_TYPES: PartyType[] = ['supplier', 'customer', 'investor', 'broker', 'account']
export const ACCOUNT_TYPES: AccountType[] = ['supplier', 'customer', 'investor']
export const BALANCE_ACCOUNTS: BalanceAccount[] = ['supplier', 'customer', 'investor', 'other']
export const BALANCE_ACCOUNT_LABEL: Record<BalanceAccount, string> = {
  supplier: 'Supplier',
  customer: 'Customer',
  investor: 'Investor',
  other: 'Other'
}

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
  investor: 'Investor',
  broker: 'Broker',
  account: 'Other account'
}

export const PAYMENT_ACCOUNT_LABEL: Record<PaymentAccount, string> = {
  trade: 'Trade',
  investor: 'Investor',
  broker: 'Broker',
  other: 'Other'
}

/** "Supplier + Investor" */
export function partyTypesText(types: PartyType[]): string {
  return PARTY_TYPES.filter((t) => types.includes(t))
    .map((t) => PARTY_TYPE_LABEL[t])
    .join(' + ')
}

export const hasType = (p: { types: PartyType[] }, t: PartyType): boolean => p.types.includes(t)
/** an Other account (not a trading party) */
export const isOtherAccount = (p: { types: PartyType[] }): boolean => p.types.includes('account')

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

export interface PartyOpening {
  amountPaisa: number
  side: Side
}

/** The opening balance of each account a party has; an account without one starts at 0. */
export type Openings = Partial<Record<AccountType, PartyOpening>>

export interface Party {
  id: number
  name: string
  /** at least one; a broker is only a broker */
  types: PartyType[]
  phone: string | null
  address: string | null
  ntnGst: string | null
  openings: Openings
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
  /**
   * The cloth comes in waves. Each wave is entered when its temporary slip comes (total meters,
   * rate if known) and completed when the original slip comes (date, L-short, rejection, rate).
   * At least one of the two dates is needed; the original slip can't be dated before the
   * temporary one, and needs a rate.
   */
  tempSlipDate?: string | null
  originalSlipDate?: string | null
  /** Older callers: the original slip date, used when neither slip date is given. */
  date?: string
  /** the contract no.; several entries (waves, qualities) of one contract share it */
  reference?: string | null
  /** optional: the lot number sometimes comes later */
  lotNo: number | null
  po: string | null
  partyId: number
  /** required when saving; null only on entries saved before qualities existed */
  qualityId: number | null
  metersCm: number
  lShortCm: number
  rejectionCm: number
  /** null = not known yet (allowed until the original slip); the entry's amounts are then 0 */
  ratePaisa: number | null
  gstApplicable: boolean
  gstRateBp: number
  remarks: string | null
  /**
   * Sales only: the purchase this sale's cloth came from, when the user sets it. Stock is taken from
   * it first, before the Lot No. and Remarks. Omitted on update = leave it as it is.
   */
  stockFromEntryId?: number | null
  /**
   * Purchases only: the investors funding it (shares add up to at most 100%; the rest is the
   * business's own money). Omitted on update = leave the investors as they are.
   */
  investors?: InvestorShareInput[]
  /**
   * New records only: a key the form makes once per new record. Saving again with the same key
   * (Save pressed again after the answer was lost) returns the record already saved.
   */
  saveKey?: string
}

export interface TradeEntry
  extends Omit<TradeEntryInput, 'investors' | 'date' | 'tempSlipDate' | 'originalSlipDate' | 'reference' | 'stockFromEntryId'> {
  id: number
  /** sales only: the purchase set as its "Stock from"; null = matched automatically */
  stockFromEntryId: number | null
  /** the date the entry is filed under: the original slip date, else the temporary slip date */
  date: string
  tempSlipDate: string | null
  originalSlipDate: string | null
  reference: string | null
  /** days from the temporary to the original slip; null until both dates are known */
  slipDays: number | null
  /** the open bill this entry is on, if any */
  billId: number | null
  billNo: string | null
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
  /** omitted = 'trade' */
  account?: PaymentAccount
  date: string
  partyId: number
  amountPaisa: number
  mode: PaymentMode
  reference: string | null
  /** trade payments only */
  againstLotNo: number | null
  /** remarks; on investor payments the "Received for" line */
  remarks: string | null
  /**
   * Optional percent, in basis points: of the party's total for `againstLotNo`, or of the
   * investor's received payment `againstPaymentId`. Stored as entered; the amount is what counts.
   */
  percentBp?: number | null
  /** Paid to an investor for one of their "Received for" payments. */
  againstPaymentId?: number | null
  /**
   * New records only: a key the form makes once per new record. Saving again with the same key
   * (Save pressed again after the answer was lost) returns the record already saved.
   */
  saveKey?: string
}

/** The investor's received payment a paid payment or profit owed is for. */
export interface ReceivedForRef {
  date: string
  amountPaisa: number
  remarks: string | null
}

export interface Payment extends PaymentInput {
  id: number
  account: PaymentAccount
  partyName: string
  percentBp: number | null
  againstPaymentId: number | null
  /** the received payment this one is for, for showing "10% of Rs 500,000 (10/11/2026)" */
  againstPayment: ReceivedForRef | null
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

/* ---------- Investors: profit owed ---------- */

/** Profit owed to an investor (not a payment): adds to what we owe them. */
export interface InvestorProfitInput {
  date: string
  investorId: number
  amountPaisa: number
  /** optional percent of the received payment `againstPaymentId`, in basis points */
  percentBp?: number | null
  /** the investor's "Received for" payment this profit is on (optional) */
  againstPaymentId?: number | null
  remarks: string | null
}

/* ---------- Other entries ---------- */

/** What an Other entry's amount is for: a fixed asset bought or sold, or other income / expense. */
export type OtherKind = 'asset' | 'other'

/**
 * An amount that is not for cloth: Dr = the party owes us, Cr = we owe the party.
 *   asset, Cr: a fixed asset bought from the party, on the Balance Sheet at cost
 *   asset, Dr: a fixed asset sold to the party (assetEntryId: the entry that bought it); the price
 *              less the cost is a gain or loss on the Profit & Loss
 *   other, Dr: other income;  other, Cr: other expense
 * With a party (or an Other account) it goes on that party's Other account; payments For: Other
 * settle it. With no party it is paid (Cr) or received (Dr) at once, by its mode.
 */
export interface OtherEntryInput {
  date: string
  /** null: paid or received at once, by mode */
  partyId: number | null
  /** with no party only: how it was paid or received; null with a party */
  mode: PaymentMode | null
  side: Side
  kind: OtherKind
  /** asset sold (kind 'asset', side Dr): the Other entry that bought it; otherwise null */
  assetEntryId: number | null
  amountPaisa: number
  /** what it is for; for an asset bought, the asset's name ("Tucson car") */
  description: string
  /** new records only, as on PaymentInput */
  saveKey?: string
}

export interface OtherEntry extends OtherEntryInput {
  id: number
  /** null: no party (paid or received at once) */
  partyName: string | null
  /** the party is an Other account */
  partyIsAccount: boolean
  /** asset sold: the asset as bought */
  asset: { description: string; date: string; costPaisa: number } | null
  /** asset bought: the entry that sold it, if any */
  soldById: number | null
  createdAt: string
  updatedAt: string
}

export interface OtherEntryFilter {
  from?: string
  to?: string
  partyId?: number
  kind?: OtherKind
  side?: Side
  /** part of the description */
  search?: string
}

export interface OtherEntryTotals {
  /** Dr entries (they owe us, or received) and Cr entries (we owe them, or paid) */
  theyOwePaisa: number
  weOwePaisa: number
}

/** A fixed asset held on a date: the Other entry that bought it, at cost. */
export interface FixedAsset {
  entryId: number
  date: string
  description: string
  /** null: bought for cash or bank, no party */
  partyName: string | null
  costPaisa: number
}

/** One saved record, pointed to from a report row so it can be opened for editing. */
export type RecordKind = 'entry' | 'payment' | 'profit' | 'expense' | 'other'
export interface RecordRef {
  kind: RecordKind
  id: number
}
/** The record a RecordRef points to. */
export type EditableRecord =
  | { kind: 'entry'; entry: TradeEntry }
  | { kind: 'payment'; payment: Payment }
  | { kind: 'profit'; profit: InvestorProfit }
  | { kind: 'expense'; expense: Expense }
  | { kind: 'other'; other: OtherEntry }

export interface InvestorProfit extends InvestorProfitInput {
  id: number
  investorName: string
  percentBp: number | null
  againstPaymentId: number | null
  againstPayment: ReceivedForRef | null
  createdAt: string
  updatedAt: string
}

/**
 * One payment received from an investor ("Received for"), with the profit owed on it and what has
 * been paid for it. Left to pay = received + profit owed − paid.
 */
export interface ReceivedForRow {
  paymentId: number
  date: string
  remarks: string | null
  receivedPaisa: number
  profitOwedPaisa: number
  paidPaisa: number
  leftPaisa: number
}

/* ---------- Expenses ---------- */

export interface ExpenseCategory {
  id: number
  name: string
  isActive: boolean
  /** number of expenses in this category */
  expenseCount: number
}

export interface ExpenseInput {
  date: string
  categoryId: number
  amountPaisa: number
  mode: PaymentMode
  reference: string | null
  remarks: string | null
  /**
   * New records only: a key the form makes once per new record. Saving again with the same key
   * (Save pressed again after the answer was lost) returns the record already saved.
   */
  saveKey?: string
}

export interface Expense extends ExpenseInput {
  id: number
  categoryName: string
  createdAt: string
  updatedAt: string
}

export interface ExpenseFilter {
  from?: string
  to?: string
  categoryId?: number
  mode?: PaymentMode
  /** part of the remarks or reference */
  search?: string
}

export interface Settings {
  businessName: string
  businessAddress: string
  businessPhone: string
  defaultGstBp: number
  idleLockMinutes: number
  reportPaper: 'A4' | 'Legal'
  /** the business's NTN / STRN, printed on bills */
  businessNtn: string
  /** money in hand and in the bank before the first record: used by the Cash & Bank Book only */
  openingCashPaisa: number
  openingBankPaisa: number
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
  /** entries with this Reference (contract no.), any letter case */
  reference?: string
  /** only entries still waiting for their original slip */
  awaiting?: boolean
}

export interface PaymentFilter {
  direction?: PaymentDirection
  /** omitted = every account */
  account?: PaymentAccount
  /** any of these accounts (Payments Received / Paid: trade and other) */
  accounts?: PaymentAccount[]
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
  /** parties that have this type (among others) */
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

/** A party's ledger: every account together (null), or one account; 'broker' = its payments. */
export type LedgerView = BalanceAccount | 'broker' | null

export interface PartyLedgerReport {
  party: Party
  /** which account the ledger shows; null = all of the party's accounts together */
  account: LedgerView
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

/** Signed amounts by account (+ Dr, − Cr). The Other account has no opening (0). */
export type AccountAmounts = Record<BalanceAccount, number>

export interface OutstandingRow {
  partyId: number
  name: string
  types: PartyType[]
  phone: string | null
  /** signed opening of each account (+ Dr, − Cr) */
  openings: AccountAmounts
  /** all accounts' openings together */
  openingPaisa: number
  salesPaisa: number
  purchasesPaisa: number
  /** trade payments (Payments Received / Paid) */
  receivedPaisa: number
  paidPaisa: number
  /** investor account: capital received, profit owed, paid to them, and their share of purchases */
  investorReceivedPaisa: number
  profitOwedPaisa: number
  investorPaidPaisa: number
  investedPaisa: number
  /** paid to a broker (brokerage: an expense, no balance) */
  brokerPaidPaisa: number
  /** Other account: Other entries each way, and the payments For: Other */
  otherTheyOwePaisa: number
  otherWeOwePaisa: number
  otherReceivedPaisa: number
  otherPaidPaisa: number
  /** signed balance of each account: supplier, customer, investor, other (+ Dr receivable, − Cr payable) */
  balances: AccountAmounts
  /** all accounts together: + Dr the party owes us, − Cr we owe the party */
  balancePaisa: number
}

/** One party's billing in a single quality (no payments: those are not recorded per quality). */
export interface QualityBillingRow {
  partyId: number
  name: string
  types: PartyType[]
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
 * Purchases, Sales, Payments, Investors, Brokers and the registers show it beside the balance.
 */
export interface PartyActivity {
  partyId: number
  purchaseCount: number
  purchaseNetMetersCm: number
  saleCount: number
  saleNetMetersCm: number
  /** payments under Payments Received / Paid: trade and For: Other */
  receivedCount: number
  /** null = nothing received yet */
  lastReceivedDate: string | null
  paidCount: number
  lastPaidDate: string | null
  /** investor payments either way, and profit owed records */
  investorPaymentCount: number
  profitCount: number
  /** purchases the investor has a share in */
  investmentCount: number
  brokerPaidCount: number
  lastBrokerPaidDate: string | null
  /** entries still waiting for their original slip, and the average days from temporary to original slip */
  purchaseAwaitingCount: number
  purchaseAvgSlipDays: number | null
  saleAwaitingCount: number
  saleAvgSlipDays: number | null
  /** every payment either way, any account */
  allPaymentCount: number
  lastPaymentDate: string | null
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
 * balance); the balance is the investor's account: opening + paid to them − received from them −
 * profit owed to them (negative = Cr = we owe the investor).
 */
export interface InvestorReport {
  investor: Party
  /** null = no limit on that side */
  from: string | null
  to: string | null
  purchases: InvestmentRow[]
  investedPaisa: number
  /** the investor account's payments in the period */
  payments: Payment[]
  profits: InvestorProfit[]
  /** every "Received for" (all dates), with profit owed and paid for each */
  receivedFor: ReceivedForRow[]
  /** signed (+ Dr, − Cr): opening balance plus everything before `from` */
  openingPaisa: number
  /** capital received from the investor in the period */
  receivedPaisa: number
  /** profit owed to the investor in the period */
  profitOwedPaisa: number
  /** paid to the investor in the period */
  paidPaisa: number
  /** signed balance at `to` */
  closingPaisa: number
}

/* ---------- Financial statements ---------- */

/** One lot's unsold cloth: purchased net meters − sold meters, at the lot's purchase rate (w/o GST). */
export interface StockLine {
  /** null: purchases of one quality without a Lot No. */
  lotNo: number | null
  /** the line's qualities, " / " between them */
  quality: string | null
  purchasedNetCm: number
  soldCm: number
  remainingCm: number
  /** purchases of the lot without GST */
  costPaisa: number
  valuePaisa: number
}

/** A sale (or part of one) with no recorded stock of its quality left when it was made. */
export interface BeyondStockLine {
  entryId: number
  date: string
  lotNo: number | null
  quality: string | null
  partyName: string
  metersCm: number
  /** the quality's average purchase rate per meter so far, without GST */
  ratePaisa: number
  costPaisa: number
}

/**
 * Stock a sale took from a purchase chosen by its "Stock from" or by its Remarks, rather than by Lot No.
 * or oldest stock first. One line per sale and source.
 */
export interface StockMatch {
  /** the sale */
  entryId: number
  date: string
  partyName: string
  quality: string | null
  metersCm: number
  /** the purchase's party */
  supplier: string
  /** the purchase, when one purchase was picked ('stockFrom', 'sameMeters') */
  purchaseId: number | null
  purchaseDate: string | null
  /**
   * stockFrom: the sale's "Stock from"; sameMeters: Remarks name the supplier and a purchase of the
   * same meters within 30 days before; supplierNamed: Remarks name the supplier, oldest of its stock
   */
  how: 'stockFrom' | 'sameMeters' | 'supplierNamed'
}

export interface ProfitLossReport {
  from: string | null
  to: string | null
  /** without GST */
  salesPaisa: number
  openingStockPaisa: number
  purchasesPaisa: number
  closingStockPaisa: number
  /** meters sold in the period beyond the recorded stock of their quality, at the quality's average rate */
  beyondStockPaisa: number
  beyondStockCm: number
  /** sales in the period that took stock by their "Stock from" or Remarks */
  stockMatches: StockMatch[]
  /** opening stock + purchases − closing stock + sold beyond stock */
  costOfSalesPaisa: number
  grossProfitPaisa: number
  expenses: { name: string; amountPaisa: number }[]
  expensesPaisa: number
  brokeragePaisa: number
  investorProfitPaisa: number
  /** Other entries in the period: other income (they owe us), other expenses (we owe them) */
  otherIncomePaisa: number
  otherExpensesPaisa: number
  /** fixed assets sold in the period: price less cost (+ gain, − loss), one line per asset */
  assetSales: AssetSale[]
  assetGainPaisa: number
  /** gross profit − expenses − brokerage − investors' profit + other income − other expenses + gain on assets sold */
  netProfitPaisa: number
  /** purchases and sales in the period with no rate yet: their meters count, their value is 0 */
  unratedCount: number
}

/** A fixed asset sold: what it was sold for, and what it cost. */
export interface AssetSale {
  /** the Other entry that sold it */
  entryId: number
  date: string
  description: string
  /** null: sold for cash or bank, no party */
  partyName: string | null
  pricePaisa: number
  costPaisa: number
}

export interface BalanceSheetReport {
  asOf: string
  stockPaisa: number
  stock: StockLine[]
  /** fixed assets held on asOf, at cost */
  fixedAssetsPaisa: number
  fixedAssets: FixedAsset[]
  /**
   * Each party's accounts (supplier, customer, investor, other) netted into one balance:
   * the Dr ones are receivable, the Cr ones payable. Other accounts are not in these.
   */
  receivablePaisa: number
  payablePaisa: number
  /** how many parties each way */
  receivableCount: number
  payableCount: number
  /** the Other accounts (e.g. "Car loan"), each way, and how many */
  accountsReceivablePaisa: number
  accountsPayablePaisa: number
  accountsReceivableCount: number
  accountsPayableCount: number
  gstRecoverablePaisa: number
  gstPayablePaisa: number
  totalAssetsPaisa: number
  totalLiabilitiesPaisa: number
  /** assets − liabilities: cash, bank and the owner's capital are not recorded, so this is shown as one figure */
  balancingPaisa: number
  /** purchases and sales up to asOf with no rate yet */
  unratedCount: number
}

export interface TrialBalanceLine {
  group: string
  account: string
  debitPaisa: number
  creditPaisa: number
}

export interface TrialBalanceReport {
  asOf: string
  lines: TrialBalanceLine[]
  totalDebitPaisa: number
  totalCreditPaisa: number
}

export type CashBookKind = 'all' | 'cash' | 'bank'

export interface CashBookRow {
  date: string
  source: 'payment' | 'expense' | 'other'
  id: number
  description: string
  mode: PaymentMode
  reference: string | null
  inPaisa: number
  outPaisa: number
  balancePaisa: number
}

export interface CashBookReport {
  from: string | null
  to: string | null
  book: CashBookKind
  openingPaisa: number
  rows: CashBookRow[]
  totalInPaisa: number
  totalOutPaisa: number
  closingPaisa: number
}

export interface GstMonth {
  /** 'YYYY-MM' */
  month: string
  salesExGstPaisa: number
  outputGstPaisa: number
  purchasesExGstPaisa: number
  inputGstPaisa: number
  /** output − input: + payable, − recoverable */
  netPaisa: number
}

export interface GstSummaryReport {
  from: string | null
  to: string | null
  months: GstMonth[]
  totals: Omit<GstMonth, 'month'>
}

/** A party on the dashboard's top lists: what it owes us, or we owe it, on one account. */
export interface DashboardParty {
  partyId: number
  name: string
  amountPaisa: number
}

/** Unsold cloth of one quality ("No quality" for entries without one), at its lots' cost. */
export interface QualityStock {
  quality: string
  remainingCm: number
  valuePaisa: number
}

/** The home page: profit, balances and stock as of a date. */
export interface DashboardReport {
  asOf: string
  /** from the 1st of asOf's month, and from the start of its financial year (1 July), to asOf */
  month: ProfitLossReport
  year: ProfitLossReport
  /** as on the Balance Sheet: each party's accounts netted into one balance */
  receivablePaisa: number
  payablePaisa: number
  receivableCount: number
  payableCount: number
  /** as on the Balance Sheet: the Other accounts, each way */
  accountsReceivablePaisa: number
  accountsPayablePaisa: number
  accountsReceivableCount: number
  accountsPayableCount: number
  /** the five largest each way, by the party's net balance (Other accounts not included) */
  topReceivable: DashboardParty[]
  topPayable: DashboardParty[]
  /** as in the Cash & Bank Book (from the opening in Settings); negative = overdrawn */
  cashPaisa: number
  bankPaisa: number
  /** output − input GST: positive = payable, negative = recoverable */
  gstNetPaisa: number
  stockCm: number
  stockPaisa: number
  /** largest value first; adds up to stockCm / stockPaisa */
  stockByQuality: QualityStock[]
  /** entries up to asOf with no rate yet */
  unratedCount: number
  /** waves still waiting for their original slip, with the oldest temporary slip date */
  awaiting: { purchases: number; sales: number; oldestTempSlipDate: string | null }
}

export interface ExpenseReport {
  from: string | null
  to: string | null
  /** set when filtered to one category */
  categoryName: string | null
  byCategory: { name: string; count: number; amountPaisa: number }[]
  expenses: Expense[]
  totalPaisa: number
}

export interface BackupResult {
  path: string
}

/* ---------- Bills of sale / purchase ---------- */

/** "S-0001" for sales, "P-0001" for purchases. */
export const billNoText = (kind: TradeKind, n: number): string => `${kind === 'sale' ? 'S' : 'P'}-${String(n).padStart(4, '0')}`

export interface BillTotals {
  netMetersCm: number
  amountExGstPaisa: number
  gstAmountPaisa: number
  amountIncGstPaisa: number
}

/** A bill: one party, and either one Reference (its rated entries) or entries picked by hand. */
export interface Bill {
  id: number
  kind: TradeKind
  number: number
  /** "S-0001" / "P-0001" */
  billNo: string
  partyId: number
  partyName: string
  /** null = entries picked by hand */
  reference: string | null
  date: string
  /** set when its entries changed after the bill was made */
  revisedAt: string | null
  cancelledAt: string | null
  createdAt: string
  lineCount: number
  totals: BillTotals
}

export interface BillLine {
  entryId: number
  date: string
  tempSlipDate: string | null
  originalSlipDate: string | null
  reference: string | null
  lotNo: number | null
  po: string | null
  qualityName: string | null
  metersCm: number
  lShortCm: number
  rejectionCm: number
  netMetersCm: number
  ratePaisa: number
  gstRateBp: number
  amountExGstPaisa: number
  gstAmountPaisa: number
  amountIncGstPaisa: number
}

export interface BillDetail extends Bill {
  party: Party
  lines: BillLine[]
}

export interface BillInput {
  kind: TradeKind
  partyId: number
  date: string
  /** a Reference bill … */
  reference?: string | null
  /** … or entries without a Reference, picked by hand */
  entryIds?: number[]
}

export interface BillFilter {
  kind?: TradeKind
  partyId?: number
  /** bill no. (e.g. "S-12" or "12") or Reference */
  search?: string
  includeCancelled?: boolean
}

/** What a party has that can be billed. */
export interface BillCandidates {
  /** each Reference of the party's entries */
  references: {
    reference: string
    entryCount: number
    /** entries without a rate yet: they join the bill once rated */
    unratedCount: number
    amountIncGstPaisa: number
    /** the open bill for it, if one has been made */
    bill: { id: number; billNo: string } | null
  }[]
  /** rated entries without a Reference that aren't on an open bill */
  entries: TradeEntry[]
}

/* ---------- Double entries and Check books ---------- */

/** A new record to compare with those already saved (before it is saved). */
export type SimilarQuery =
  | { kind: 'entry'; entryKind: TradeKind; partyId: number; qualityId: number; metersCm: number; date: string }
  | { kind: 'payment'; direction: PaymentDirection; account: PaymentAccount; partyId: number; amountPaisa: number; date: string }
  | { kind: 'expense'; categoryId: number; amountPaisa: number; date: string }
  | { kind: 'other'; side: Side; partyId: number | null; amountPaisa: number; date: string }

/** A saved record that looks like the new one. */
export interface SimilarRecord {
  id: number
  date: string
  /** e.g. "Lot 12 · 5,000.00 m · Rs 1,000,000.00" */
  text: string
}

/** One finding of a check, and the record to open when there is one. */
export interface BookCheckItem {
  text: string
  /** possible double entries: the records that look the same share a group number */
  group?: number
  ref?: RecordRef
}

export type BookCheckKey = 'doubles' | 'amounts' | 'balances' | 'statements' | 'stock'

export interface BookCheck {
  key: BookCheckKey
  title: string
  /** nothing wrong found (notes alone still pass) */
  ok: boolean
  /** one line: what was checked and what was found */
  summary: string
  /** what is wrong, or may be (possible double entries) */
  items: BookCheckItem[]
  /** worth knowing, but not an error */
  notes: BookCheckItem[]
}

export interface BookCheckReport {
  asOf: string
  checks: BookCheck[]
}
