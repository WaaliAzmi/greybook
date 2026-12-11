import { PARTY_TYPE_LABEL, type OutstandingRow, type PartyActivity, type PaymentDirection, type TradeKind } from '@shared/types'
import type { CellValue } from '@shared/report'
import { call } from '../../api'
import { useLoader } from '../../context'
import type { DataColumn } from '../../components/DataTable'

/** Everything up to the end of time: a party list shows each party's whole account. */
export const ALL_DATES = '9999-12-31'

/** One party in a party list: its whole account (as on Party Ledger) and how many entries / payments it has. */
export type PartyRow = OutstandingRow & PartyActivity & { id: number }

const NO_ACTIVITY: Omit<PartyActivity, 'partyId'> = {
  purchaseCount: 0,
  purchaseNetMetersCm: 0,
  saleCount: 0,
  saleNetMetersCm: 0,
  receivedCount: 0,
  lastReceivedDate: null,
  paidCount: 0,
  lastPaidDate: null
}

/** Every party (balance + counts); `keep` picks the ones this list shows. */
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

/** Purchases / Sales and their registers: the suppliers (or customers) with entries. */
export function tradeParties(kind: TradeKind): {
  keep: (r: PartyRow) => boolean
  columns: DataColumn<PartyRow>[]
  totals: (rows: PartyRow[]) => Record<number, CellValue>
} {
  const sale = kind === 'sale'
  const count = (r: PartyRow): number => (sale ? r.saleCount : r.purchaseCount)
  const net = (r: PartyRow): number => (sale ? r.saleNetMetersCm : r.purchaseNetMetersCm)
  const total = (r: PartyRow): number => (sale ? r.salesPaisa : r.purchasesPaisa)
  const settled = (r: PartyRow): number => (sale ? r.receivedPaisa : r.paidPaisa)
  return {
    keep: (r) => count(r) > 0,
    columns: [
      { header: sale ? 'Customer' : 'Supplier', type: 'text', value: (r) => r.name },
      { header: 'Phone', type: 'text', value: (r) => r.phone },
      { header: 'Entries', type: 'int', value: count },
      { header: 'Net Meters', type: 'meters', value: net },
      { header: 'Total with GST', type: 'money', value: total },
      { header: sale ? 'Received' : 'Paid', type: 'money', value: settled },
      { header: 'Balance', type: 'balance', value: (r) => r.balancePaisa }
    ],
    totals: (rows) => ({
      0: `Total (${rows.length})`,
      2: sum(rows, count),
      3: sum(rows, net),
      4: sum(rows, total),
      5: sum(rows, settled)
    })
  }
}

/** Payments Received / Paid: the parties (investors too) with payments that way. */
export function paymentParties(direction: PaymentDirection): {
  keep: (r: PartyRow) => boolean
  columns: DataColumn<PartyRow>[]
  totals: (rows: PartyRow[]) => Record<number, CellValue>
} {
  const received = direction === 'received'
  const count = (r: PartyRow): number => (received ? r.receivedCount : r.paidCount)
  const amount = (r: PartyRow): number => (received ? r.receivedPaisa : r.paidPaisa)
  return {
    keep: (r) => count(r) > 0,
    columns: [
      { header: 'Party', type: 'text', value: (r) => r.name },
      { header: 'Type', type: 'text', value: (r) => PARTY_TYPE_LABEL[r.type] },
      { header: 'Phone', type: 'text', value: (r) => r.phone },
      { header: 'Payments', type: 'int', value: count },
      { header: received ? 'Total Received' : 'Total Paid', type: 'money', value: amount },
      { header: 'Last Payment', type: 'date', value: (r) => (received ? r.lastReceivedDate : r.lastPaidDate) },
      { header: 'Balance', type: 'balance', value: (r) => r.balancePaisa }
    ],
    totals: (rows) => ({ 0: `Total (${rows.length})`, 3: sum(rows, count), 4: sum(rows, amount) })
  }
}

const later = (a: string | null, b: string | null): string | null => (a && b ? (a > b ? a : b) : (a ?? b))

/** Payments Ledger: every party with any payment either way. */
export const ledgerParties: {
  keep: (r: PartyRow) => boolean
  columns: DataColumn<PartyRow>[]
  totals: (rows: PartyRow[]) => Record<number, CellValue>
} = {
  keep: (r) => r.receivedCount + r.paidCount > 0,
  columns: [
    { header: 'Party', type: 'text', value: (r) => r.name },
    { header: 'Type', type: 'text', value: (r) => PARTY_TYPE_LABEL[r.type] },
    { header: 'Phone', type: 'text', value: (r) => r.phone },
    { header: 'Payments', type: 'int', value: (r) => r.receivedCount + r.paidCount },
    { header: 'Total Received', type: 'money', value: (r) => r.receivedPaisa },
    { header: 'Total Paid', type: 'money', value: (r) => r.paidPaisa },
    { header: 'Last Payment', type: 'date', value: (r) => later(r.lastReceivedDate, r.lastPaidDate) },
    { header: 'Balance', type: 'balance', value: (r) => r.balancePaisa }
  ],
  totals: (rows) => ({
    0: `Total (${rows.length})`,
    3: sum(rows, (r) => r.receivedCount + r.paidCount),
    4: sum(rows, (r) => r.receivedPaisa),
    5: sum(rows, (r) => r.paidPaisa)
  })
}
