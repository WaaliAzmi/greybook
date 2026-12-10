import { type ReactNode } from 'react'
import { PAYMENT_MODES, PAYMENT_MODE_LABEL, type PaymentDirection, type PaymentMode } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import { DateRange } from '../../components/inputs'
import { FiltersButton } from '../../components/ListControls'
import { PartyCombobox } from '../../components/PartyCombobox'
import { useFilters } from '../../hooks/usePagedList'
import { paymentsLedgerDoc } from './docs'
import { ReportPage } from './ReportPage'

/** Every payment from the start; dates and the rest behind Filters. */
export function PaymentsLedgerPage(): ReactNode {
  const filters = useFilters({
    from: '',
    to: '',
    direction: '' as '' | PaymentDirection,
    mode: '' as '' | PaymentMode,
    partyId: null as number | null,
    search: ''
  })
  const { from, to, direction, mode, partyId, search } = filters.applied
  const parties = useLoader(() => call('parties.list', { includeInactive: true }), [])

  return (
    <ReportPage
      title="Payments Ledger"
      deps={[from, to, direction, mode, partyId, search]}
      build={async () => {
        const r = await call('reports.paymentsLedger', {
          from: from || undefined,
          to: to || undefined,
          direction: direction || undefined,
          mode: mode || undefined,
          partyId: partyId ?? undefined,
          search: search.trim() || undefined
        })
        const party = parties.data?.find((p) => p.id === partyId)
        const text = [
          direction ? `Showing: ${direction === 'received' ? 'Received only' : 'Paid only'}` : '',
          mode ? `Mode: ${PAYMENT_MODE_LABEL[mode]}` : '',
          party ? `Party: ${party.name}` : '',
          search.trim() ? `Remarks / reference contain: ${search.trim()}` : ''
        ].filter(Boolean)
        return paymentsLedgerDoc(r, text)
      }}
      filters={
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
          <label className="field inline">
            <span>Type</span>
            <select
              value={filters.draft.direction}
              onChange={(e) => filters.setDraft({ direction: e.target.value as '' | PaymentDirection })}
            >
              <option value="">Received and Paid</option>
              <option value="received">Received</option>
              <option value="paid">Paid</option>
            </select>
          </label>
          <label className="field inline">
            <span>Mode</span>
            <select value={filters.draft.mode} onChange={(e) => filters.setDraft({ mode: e.target.value as '' | PaymentMode })}>
              <option value="">All</option>
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_MODE_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="field inline grow">
            <span>Party</span>
            <PartyCombobox
              parties={parties.data ?? []}
              value={filters.draft.partyId}
              onChange={(p) => filters.setDraft({ partyId: p })}
              placeholder="All"
              allowClear
            />
          </label>
          <label className="field inline grow">
            <span>Remarks / Ref</span>
            <input value={filters.draft.search} onChange={(e) => filters.setDraft({ search: e.target.value })} placeholder="Search" />
          </label>
        </FiltersButton>
      }
    />
  )
}
