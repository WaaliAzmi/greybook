import { useState, type ReactNode } from 'react'
import type { TradeEntry } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import type { DataColumn } from '../../components/DataTable'
import { FiltersButton } from '../../components/ListControls'
import { QualityCombobox } from '../../components/QualityCombobox'
import { useFilters } from '../../hooks/usePagedList'
import { lotDoc } from './docs'
import { PickList } from './PickList'
import { ReportPage } from './ReportPage'

/** One line per Lot No.: what was bought and sold under it. */
interface LotRow {
  id: number
  qualities: string
  suppliers: string
  customers: string
  purchasedNetCm: number
  soldCm: number
  purchasePaisa: number
  salePaisa: number
  /** every purchase of the lot is paid in full / every sale received in full */
  paid: boolean
  received: boolean
  lastDate: string
}

const names = (xs: (string | null)[]): string => [...new Set(xs.filter((x): x is string => !!x))].join(', ')

function lotRows(purchases: TradeEntry[], sales: TradeEntry[]): LotRow[] {
  const by = new Map<number, { p: TradeEntry[]; s: TradeEntry[] }>()
  for (const e of [...purchases, ...sales]) {
    if (e.lotNo === null) continue
    const g = by.get(e.lotNo) ?? { p: [], s: [] }
    ;(e.kind === 'purchase' ? g.p : g.s).push(e)
    by.set(e.lotNo, g)
  }
  return [...by.entries()]
    .map(([lotNo, { p, s }]) => ({
      id: lotNo,
      qualities: names([...p, ...s].map((e) => e.qualityName)),
      suppliers: names(p.map((e) => e.partyName)),
      customers: names(s.map((e) => e.partyName)),
      purchasedNetCm: p.reduce((n, e) => n + e.netMetersCm, 0),
      soldCm: s.reduce((n, e) => n + e.metersCm, 0),
      purchasePaisa: p.reduce((n, e) => n + e.amountIncGstPaisa, 0),
      salePaisa: s.reduce((n, e) => n + e.amountIncGstPaisa, 0),
      paid: p.length > 0 && p.every((e) => e.paidInFull),
      received: s.length > 0 && s.every((e) => e.paidInFull),
      lastDate: [...p, ...s].reduce((d, e) => (e.date > d ? e.date : d), '')
    }))
    .sort((a, b) => b.id - a.id)
}

const columns: DataColumn<LotRow>[] = [
  { header: 'Lot No.', type: 'int', value: (r) => r.id },
  { header: 'Last Entry', type: 'date', value: (r) => r.lastDate },
  { header: 'Quality', type: 'text', value: (r) => r.qualities || null },
  { header: 'Supplier', type: 'text', value: (r) => r.suppliers || null, tag: (r) => (r.paid ? 'Paid' : null) },
  { header: 'Customer', type: 'text', value: (r) => r.customers || null, tag: (r) => (r.received ? 'Received' : null) },
  { header: 'Purchased (net)', type: 'meters', value: (r) => r.purchasedNetCm },
  { header: 'Sold', type: 'meters', value: (r) => r.soldCm },
  { header: 'Remaining', type: 'meters', value: (r) => r.purchasedNetCm - r.soldCm },
  { header: 'Purchase Total', type: 'money', value: (r) => r.purchasePaisa },
  { header: 'Sale Total', type: 'money', value: (r) => r.salePaisa }
]

/** Lot Report: every lot in a list; click one to see its purchases, sales and payments. */
export function LotReportPage(): ReactNode {
  const [lot, setLot] = useState<number | null>(null)
  return lot ? <LotView key={lot} lotNo={lot} onBack={() => setLot(null)} /> : <LotList onOpen={(r) => setLot(r.id)} />
}

function LotList(props: { onOpen: (r: LotRow) => void }): ReactNode {
  const list = useLoader(async () => {
    const [p, s] = await Promise.all([call('entries.list', { kind: 'purchase' }), call('entries.list', { kind: 'sale' })])
    return lotRows(p, s)
  }, [])
  return (
    <PickList
      title="Lot Report"
      rows={list.data}
      loading={list.loading}
      error={list.error}
      columns={columns}
      text={(r) => `${r.id} ${r.qualities} ${r.suppliers} ${r.customers}`}
      onOpen={props.onOpen}
      searchPlaceholder="Lot No., quality or party"
      emptyText="No entries with a Lot No. yet"
    />
  )
}

function LotView(props: { lotNo: number; onBack: () => void }): ReactNode {
  const filters = useFilters({ qualityId: null as number | null })
  const { qualityId } = filters.applied
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])
  return (
    <ReportPage
      editable
      title="Lot Report"
      back={{ label: 'Back to all lots', onClick: props.onBack }}
      deps={[props.lotNo, qualityId]}
      build={async () => lotDoc(await call('reports.lot', { lotNo: props.lotNo, qualityId: qualityId ?? undefined }))}
      filters={
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <label className="field inline grow">
            <span>Quality</span>
            <QualityCombobox
              qualities={qualities.data ?? []}
              value={filters.draft.qualityId}
              onChange={(q) => filters.setDraft({ qualityId: q })}
              allowCreate={false}
              placeholder="All"
            />
          </label>
        </FiltersButton>
      }
    />
  )
}
