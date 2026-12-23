import { useState, type ReactNode } from 'react'
import { call } from '../../api'
import { DateRange } from '../../components/inputs'
import { FiltersButton } from '../../components/ListControls'
import { useFilters } from '../../hooks/usePagedList'
import { investorDoc } from './docs'
import { PickList } from './PickList'
import { investorParties, partySearchText, usePartyRows } from './partyRows'
import { ReportPage } from './ReportPage'

/** Investor Statement: every investor with their account; click one for the purchases they fund and their account. */
export function InvestorStatementPage(): ReactNode {
  const [investorId, setInvestorId] = useState<number | null>(null)
  return investorId ? (
    <StatementView key={investorId} investorId={investorId} onBack={() => setInvestorId(null)} />
  ) : (
    <InvestorList onOpen={setInvestorId} />
  )
}

function InvestorList(props: { onOpen: (id: number) => void }): ReactNode {
  const view = investorParties('type')
  const list = usePartyRows(view.keep, [])
  return (
    <PickList
      title="Investor Statement"
      rows={list.data}
      loading={list.loading}
      error={list.error}
      columns={view.columns}
      text={partySearchText}
      onOpen={(r) => props.onOpen(r.id)}
      searchPlaceholder="Name or phone"
      emptyText='No investors yet. Add one under Parties with the type "Investor".'
      totals={view.totals}
    />
  )
}

function StatementView(props: { investorId: number; onBack: () => void }): ReactNode {
  const filters = useFilters({ from: '', to: '' })
  const { from, to } = filters.applied
  return (
    <ReportPage
      editable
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
