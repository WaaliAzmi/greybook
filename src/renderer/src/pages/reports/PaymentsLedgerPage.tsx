import { useState, type ReactNode } from 'react'
import { PAYMENT_MODES, PAYMENT_MODE_LABEL, type PaymentDirection, type PaymentMode } from '@shared/types'
import { call } from '../../api'
import { DateRange } from '../../components/inputs'
import { FiltersButton } from '../../components/ListControls'
import { useFilters } from '../../hooks/usePagedList'
import { paymentsLedgerDoc } from './docs'
import { ledgerParties, partySearchText, usePartyRows } from './partyRows'
import { PickList } from './PickList'
import { ReportPage } from './ReportPage'

/** null = the list; 'all' = the whole ledger (every party); otherwise one party's payments */
type Shown = null | 'all' | { id: number; name: string }

/** Payments Ledger: the parties with payments first, or the whole ledger from a button. */
export function PaymentsLedgerPage(): ReactNode {
  const [shown, setShown] = useState<Shown>(null)
  if (shown === null) return <LedgerParties onOpen={setShown} />
  return <Ledger key={shown === 'all' ? 'all' : shown.id} party={shown === 'all' ? null : shown} onBack={() => setShown(null)} />
}

function LedgerParties(props: { onOpen: (s: Shown) => void }): ReactNode {
  const list = usePartyRows(ledgerParties.keep, [])
  return (
    <PickList
      title="Payments Ledger"
      actions={<button onClick={() => props.onOpen('all')}>Open whole ledger</button>}
      rows={list.data}
      loading={list.loading}
      error={list.error}
      columns={ledgerParties.columns}
      text={partySearchText}
      onOpen={(r) => props.onOpen({ id: r.id, name: r.name })}
      searchPlaceholder="Name or phone"
      emptyText="No payments yet"
      totals={ledgerParties.totals}
    />
  )
}

/** One party's payments, or every party's (party null); dates and the rest behind Filters. */
function Ledger(props: { party: { id: number; name: string } | null; onBack: () => void }): ReactNode {
  const { party } = props
  const filters = useFilters({
    from: '',
    to: '',
    direction: '' as '' | PaymentDirection,
    mode: '' as '' | PaymentMode,
    search: ''
  })
  const { from, to, direction, mode, search } = filters.applied

  return (
    <ReportPage
      editable
      title={party ? `Payments Ledger · ${party.name}` : 'Payments Ledger · All parties'}
      back={{ label: 'Back to all parties', onClick: props.onBack }}
      deps={[party?.id, from, to, direction, mode, search]}
      build={async () => {
        const r = await call('reports.paymentsLedger', {
          from: from || undefined,
          to: to || undefined,
          direction: direction || undefined,
          mode: mode || undefined,
          partyId: party?.id,
          search: search.trim() || undefined
        })
        const text = [
          direction ? `Showing: ${direction === 'received' ? 'Received only' : 'Paid only'}` : '',
          mode ? `Mode: ${PAYMENT_MODE_LABEL[mode]}` : '',
          party ? `Party: ${party.name}` : '',
          search.trim() ? `Remarks / reference contain: ${search.trim()}` : ''
        ].filter(Boolean)
        return paymentsLedgerDoc(r, text, party?.name ?? null)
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
            <span>Remarks / Ref</span>
            <input value={filters.draft.search} onChange={(e) => filters.setDraft({ search: e.target.value })} placeholder="Search" />
          </label>
        </FiltersButton>
      }
    />
  )
}
