import { useState, type ReactNode } from 'react'
import { PARTY_TYPE_LABEL, type OutstandingRow, type PartyType } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import { DateRange } from '../../components/inputs'
import { FiltersButton } from '../../components/ListControls'
import { QualityCombobox } from '../../components/QualityCombobox'
import { useFilters } from '../../hooks/usePagedList'
import type { DataColumn } from '../../components/DataTable'
import { partyLedgerDoc } from './docs'
import { PickList } from './PickList'
import { ReportPage } from './ReportPage'

/** Everything up to the end of time: the list shows each party's whole account. */
const ALL_DATES = '9999-12-31'

type PartyRow = OutstandingRow & { id: number }

const columns: DataColumn<PartyRow>[] = [
  { header: 'Party', type: 'text', value: (r) => r.name },
  { header: 'Type', type: 'text', value: (r) => PARTY_TYPE_LABEL[r.type] },
  { header: 'Phone', type: 'text', value: (r) => r.phone },
  { header: 'Opening', type: 'balance', value: (r) => r.openingPaisa },
  // Debit: sold to them, or paid to them. Credit: bought from them, or received from them.
  { header: 'Total Debit', type: 'money', value: (r) => r.salesPaisa + r.paidPaisa },
  { header: 'Total Credit', type: 'money', value: (r) => r.purchasesPaisa + r.receivedPaisa },
  { header: 'Closing Balance', type: 'balance', value: (r) => r.balancePaisa }
]

/** Party Ledger: all suppliers and customers with their balances; click one to open its ledger. */
export function PartyLedgerPage(): ReactNode {
  const [party, setParty] = useState<{ id: number; name: string } | null>(null)
  return party ? (
    <LedgerView key={party.id} partyId={party.id} onBack={() => setParty(null)} />
  ) : (
    <PartyList onOpen={(r) => setParty({ id: r.id, name: r.name })} />
  )
}

function PartyList(props: { onOpen: (r: PartyRow) => void }): ReactNode {
  const [type, setType] = useState<'' | PartyType>('')
  const list = useLoader(
    async () =>
      (await call('reports.outstanding', { asOf: ALL_DATES })).rows
        .filter((r) => r.type !== 'investor')
        .map((r): PartyRow => ({ ...r, id: r.partyId })),
    []
  )
  return (
    <PickList
      title="Party Ledger"
      rows={list.data}
      loading={list.loading}
      error={list.error}
      columns={columns}
      text={(r) => `${r.name} ${r.phone ?? ''}`}
      onOpen={props.onOpen}
      searchPlaceholder="Name or phone"
      emptyText="No suppliers or customers yet"
      keep={type ? (r) => r.type === type : undefined}
      extra={
        <label className="field inline">
          <span>Type</span>
          <select value={type} onChange={(e) => setType(e.target.value as '' | PartyType)}>
            <option value="">All</option>
            <option value="supplier">{PARTY_TYPE_LABEL.supplier}</option>
            <option value="customer">{PARTY_TYPE_LABEL.customer}</option>
            <option value="both">{PARTY_TYPE_LABEL.both}</option>
          </select>
        </label>
      }
      totals={(rows) => ({
        0: `Total (${rows.length})`,
        4: rows.reduce((n, r) => n + r.salesPaisa + r.paidPaisa, 0),
        5: rows.reduce((n, r) => n + r.purchasesPaisa + r.receivedPaisa, 0)
      })}
    />
  )
}

function LedgerView(props: { partyId: number; onBack: () => void }): ReactNode {
  const filters = useFilters({ from: '', to: '', qualityId: null as number | null })
  const { from, to, qualityId } = filters.applied
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])

  return (
    <ReportPage
      title="Party Ledger"
      back={{ label: 'Back to all parties', onClick: props.onBack }}
      deps={[props.partyId, from, to, qualityId]}
      build={async () =>
        partyLedgerDoc(
          await call('reports.partyLedger', {
            partyId: props.partyId,
            from: from || undefined,
            to: to || undefined,
            qualityId: qualityId ?? undefined
          })
        )
      }
      filters={
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange
            from={filters.draft.from}
            to={filters.draft.to}
            onChange={(a, b) => filters.setDraft({ from: a, to: b })}
          />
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
