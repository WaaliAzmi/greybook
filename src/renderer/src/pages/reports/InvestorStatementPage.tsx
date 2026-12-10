import { useState, type ReactNode } from 'react'
import type { OutstandingRow } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import type { DataColumn } from '../../components/DataTable'
import { DateRange } from '../../components/inputs'
import { FiltersButton } from '../../components/ListControls'
import { useFilters } from '../../hooks/usePagedList'
import { investorDoc } from './docs'
import { PickList } from './PickList'
import { ReportPage } from './ReportPage'

type InvestorRow = OutstandingRow & { id: number }

const columns: DataColumn<InvestorRow>[] = [
  { header: 'Investor', type: 'text', value: (r) => r.name },
  { header: 'Phone', type: 'text', value: (r) => r.phone },
  { header: 'Opening', type: 'balance', value: (r) => r.openingPaisa },
  { header: 'Capital Received', type: 'money', value: (r) => r.receivedPaisa },
  { header: 'Paid Back', type: 'money', value: (r) => r.paidPaisa },
  { header: 'Balance', type: 'balance', value: (r) => r.balancePaisa }
]

/** Investor Statement: every investor with their balance; click one for the purchases they fund and their account. */
export function InvestorStatementPage(): ReactNode {
  const [investorId, setInvestorId] = useState<number | null>(null)
  return investorId ? (
    <StatementView key={investorId} investorId={investorId} onBack={() => setInvestorId(null)} />
  ) : (
    <InvestorList onOpen={(r) => setInvestorId(r.id)} />
  )
}

function InvestorList(props: { onOpen: (r: InvestorRow) => void }): ReactNode {
  const list = useLoader(
    async () =>
      (await call('reports.outstanding', { asOf: '9999-12-31' })).rows
        .filter((r) => r.type === 'investor')
        .map((r): InvestorRow => ({ ...r, id: r.partyId })),
    []
  )
  return (
    <PickList
      title="Investor Statement"
      rows={list.data}
      loading={list.loading}
      error={list.error}
      columns={columns}
      text={(r) => `${r.name} ${r.phone ?? ''}`}
      onOpen={props.onOpen}
      searchPlaceholder="Name or phone"
      emptyText='No investors yet. Add one under Parties with the type "Investor".'
      totals={(rows) => ({
        0: `Total (${rows.length})`,
        3: rows.reduce((n, r) => n + r.receivedPaisa, 0),
        4: rows.reduce((n, r) => n + r.paidPaisa, 0),
        5: rows.reduce((n, r) => n + r.balancePaisa, 0)
      })}
    />
  )
}

function StatementView(props: { investorId: number; onBack: () => void }): ReactNode {
  const filters = useFilters({ from: '', to: '' })
  const { from, to } = filters.applied
  return (
    <ReportPage
      title="Investor Statement"
      back={{ label: 'Back to all investors', onClick: props.onBack }}
      deps={[props.investorId, from, to]}
      build={async () =>
        investorDoc(await call('reports.investor', { investorId: props.investorId, from: from || undefined, to: to || undefined }))
      }
      filters={
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
        </FiltersButton>
      }
    />
  )
}
