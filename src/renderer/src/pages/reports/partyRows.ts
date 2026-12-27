import { hasType, partyTypesText, type AccountType, type OutstandingRow, type PartyActivity, type PaymentDirection, type TradeKind } from '@shared/types'
import type { CellValue } from '@shared/report'
import { call } from '../../api'
import { useLoader } from '../../context'
import type { DataColumn } from '../../components/DataTable'

/** Everything up to the end of time: a party list shows each party's whole account. */
export const ALL_DATES = '9999-12-31'

/** One party in a party list: its accounts (as on Party Ledger) and how many entries / payments it has. */
export type PartyRow = OutstandingRow & PartyActivity & { id: number }

const NO_ACTIVITY: Omit<PartyActivity, 'partyId'> = {
  purchaseCount: 0,
  purchaseNetMetersCm: 0,
  saleCount: 0,
  saleNetMetersCm: 0,
  receivedCount: 0,
  lastReceivedDate: null,
  paidCount: 0,
  lastPaidDate: null,
  investorPaymentCount: 0,
  profitCount: 0,
  investmentCount: 0,
  brokerPaidCount: 0,
  lastBrokerPaidDate: null,
  allPaymentCount: 0,
  lastPaymentDate: null,
  purchaseAwaitingCount: 0,
  purchaseAvgSlipDays: null,
  saleAwaitingCount: 0,
  saleAvgSlipDays: null
}

/** Every party (balances + counts); `keep` picks the ones this list shows. */
export function usePartyRows(keep: (r: PartyRow) => boolean, deps: unknown[]): ReturnType<typeof useLoader<PartyRow[]>> {
  return useLoader(async () => {
    const [out, activity] = await Promise.all([call('reports.outstanding', { asOf: ALL_DATES }), call('reports.partyActivity')])
    const byParty = new Map(activity.map((a) => [a.partyId, a]))
    return out.rows
      .map((r): PartyRow => ({ ...NO_ACTIVITY, ...byParty.get(r.partyId), ...r, id: r.partyId }))
      .filter(keep)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

export const partySearchText = (r: PartyRow): string => `${r.name} ${r.phone ?? ''}`

const sum = (rows: PartyRow[], f: (r: PartyRow) => number): number => rows.reduce((n, r) => n + f(r), 0)

/**
 * Which balance a party list shows: the account the page is about ('type'), or every account of
 * the party together ('combined'). They differ only for parties with more than one type.
 */
export type BalanceView = 'type' | 'combined'

export interface PartyListView {
  keep: (r: PartyRow) => boolean
  columns: DataColumn<PartyRow>[]
  totals: (rows: PartyRow[]) => Record<number, CellValue>
  /** the balance this list shows for a row (signed: + Dr, − Cr), for the summary cards */
  balance?: (r: PartyRow) => number
}

/** The balance of one account, or of all the party's accounts together. */
const balanceOf =
  (account: AccountType, view: BalanceView) =>
  (r: PartyRow): number =>
    view === 'combined' ? r.balancePaisa : r.balances[account]

const balanceHeader = (view: BalanceView): string => (view === 'combined' ? 'Balance (all accounts)' : 'Balance')

/** Purchases / Sales and their registers: the suppliers (or customers) with entries. */
export function tradeParties(kind: TradeKind, view: BalanceView = 'type'): PartyListView {
  const sale = kind === 'sale'
  const count = (r: PartyRow): number => (sale ? r.saleCount : r.purchaseCount)
  const net = (r: PartyRow): number => (sale ? r.saleNetMetersCm : r.purchaseNetMetersCm)
  const total = (r: PartyRow): number => (sale ? r.salesPaisa : r.purchasesPaisa)
  const settled = (r: PartyRow): number => (sale ? r.receivedPaisa : r.paidPaisa)
  const awaiting = (r: PartyRow): number => (sale ? r.saleAwaitingCount : r.purchaseAwaitingCount)
  const balance = balanceOf(sale ? 'customer' : 'supplier', view)
  return {
    keep: (r) => count(r) > 0,
    columns: [
      { header: sale ? 'Customer' : 'Supplier', type: 'text', value: (r) => r.name },
      { header: 'Phone', type: 'text', value: (r) => r.phone },
      { header: 'Entries', type: 'int', value: count },
      { header: 'Awaiting slip', type: 'int', value: (r) => awaiting(r) || null },
      { header: 'Avg days to slip', type: 'int', value: (r) => (sale ? r.saleAvgSlipDays : r.purchaseAvgSlipDays) },
      { header: 'Net Meters', type: 'meters', value: net },
      { header: 'Total with GST', type: 'money', value: total },
      { header: sale ? 'Received' : 'Paid', type: 'money', value: settled },
      { header: balanceHeader(view), type: 'balance', value: balance }
    ],
    totals: (rows) => ({
      0: `Total (${rows.length})`,
      2: sum(rows, count),
      3: sum(rows, awaiting),
      5: sum(rows, net),
      6: sum(rows, total),
      7: sum(rows, settled),
      8: sum(rows, balance)
    }),
    balance
  }
}

/** Payments Received / Paid: the parties with payments that way (trade, or For: Other: any party or Other account). */
export function paymentParties(direction: PaymentDirection, view: BalanceView = 'type'): PartyListView {
  const received = direction === 'received'
  const count = (r: PartyRow): number => (received ? r.receivedCount : r.paidCount)
  // trade payments and those For: Other, as the party's payment list shows them
  const amount = (r: PartyRow): number => (received ? r.receivedPaisa + r.otherReceivedPaisa : r.paidPaisa + r.otherPaidPaisa)
  const byType = balanceOf(received ? 'customer' : 'supplier', view)
  // a party that is not a customer (supplier) here was paid For: Other: its Other account is the one
  const balance = (r: PartyRow): number =>
    view === 'combined' || r.types.includes(received ? 'customer' : 'supplier') ? byType(r) : r.balances.other
  return {
    keep: (r) => count(r) > 0,
    columns: [
      { header: 'Party', type: 'text', value: (r) => r.name },
      { header: 'Type', type: 'text', value: (r) => partyTypesText(r.types) },
      { header: 'Phone', type: 'text', value: (r) => r.phone },
      { header: 'Payments', type: 'int', value: count },
      { header: received ? 'Total Received' : 'Total Paid', type: 'money', value: amount },
      { header: 'Last Payment', type: 'date', value: (r) => (received ? r.lastReceivedDate : r.lastPaidDate) },
      { header: balanceHeader(view), type: 'balance', value: balance }
    ],
    totals: (rows) => ({ 0: `Total (${rows.length})`, 3: sum(rows, count), 4: sum(rows, amount), 6: sum(rows, balance) }),
    balance
  }
}

/** Brokers: every broker. A broker's payments are brokerage, so there is no balance. */
export const brokerParties: PartyListView = {
  keep: (r) => hasType(r, 'broker'),
  columns: [
    { header: 'Broker', type: 'text', value: (r) => r.name },
    { header: 'Phone', type: 'text', value: (r) => r.phone },
    { header: 'Payments', type: 'int', value: (r) => r.brokerPaidCount },
    { header: 'Total Paid', type: 'money', value: (r) => r.brokerPaidPaisa },
    { header: 'Last Payment', type: 'date', value: (r) => r.lastBrokerPaidDate }
  ],
  totals: (rows) => ({ 0: `Total (${rows.length})`, 2: sum(rows, (r) => r.brokerPaidCount), 3: sum(rows, (r) => r.brokerPaidPaisa) })
}

/** Investors: every investor, with what they fund and their account. */
export function investorParties(view: BalanceView = 'type'): PartyListView {
  const balance = balanceOf('investor', view)
  return {
    keep: (r) => hasType(r, 'investor'),
    columns: [
      { header: 'Investor', type: 'text', value: (r) => r.name },
      { header: 'Invested in Purchases', type: 'money', value: (r) => r.investedPaisa },
      { header: 'Received', type: 'money', value: (r) => r.investorReceivedPaisa },
      { header: 'Profit Owed', type: 'money', value: (r) => r.profitOwedPaisa },
      { header: 'Paid', type: 'money', value: (r) => r.investorPaidPaisa },
      { header: balanceHeader(view), type: 'balance', value: balance }
    ],
    totals: (rows) => ({
      0: `Total (${rows.length})`,
      1: sum(rows, (r) => r.investedPaisa),
      2: sum(rows, (r) => r.investorReceivedPaisa),
      3: sum(rows, (r) => r.profitOwedPaisa),
      4: sum(rows, (r) => r.investorPaidPaisa),
      5: sum(rows, balance)
    }),
    balance
  }
}

const allReceived = (r: PartyRow): number => r.receivedPaisa + r.investorReceivedPaisa
const allPaid = (r: PartyRow): number => r.paidPaisa + r.investorPaidPaisa + r.brokerPaidPaisa

/** Payments Ledger: every party with any payment either way, on any account. */
export const ledgerParties: PartyListView = {
  keep: (r) => r.allPaymentCount > 0,
  columns: [
    { header: 'Party', type: 'text', value: (r) => r.name },
    { header: 'Type', type: 'text', value: (r) => partyTypesText(r.types) },
    { header: 'Phone', type: 'text', value: (r) => r.phone },
    { header: 'Payments', type: 'int', value: (r) => r.allPaymentCount },
    { header: 'Total Received', type: 'money', value: allReceived },
    { header: 'Total Paid', type: 'money', value: allPaid },
    { header: 'Last Payment', type: 'date', value: (r) => r.lastPaymentDate },
    { header: 'Balance (all accounts)', type: 'balance', value: (r) => r.balancePaisa }
  ],
  totals: (rows) => ({
    0: `Total (${rows.length})`,
    3: sum(rows, (r) => r.allPaymentCount),
    4: sum(rows, allReceived),
    5: sum(rows, allPaid),
    7: sum(rows, (r) => r.balancePaisa)
  }),
  balance: (r) => r.balancePaisa
}
