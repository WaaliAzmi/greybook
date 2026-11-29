import { useState, type ReactNode } from 'react'
import { financialYearStart, today } from '@shared/dates'
import { PAYMENT_MODES, PAYMENT_MODE_LABEL, type PaymentDirection, type PaymentMode } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import { DateRange } from '../../components/inputs'
import { PartyCombobox } from '../../components/PartyCombobox'
import { paymentsLedgerDoc } from './docs'
import { ReportPage } from './ReportPage'

export function PaymentsLedgerPage(): ReactNode {
  const [from, setFrom] = useState(financialYearStart())
  const [to, setTo] = useState(today())
  const [direction, setDirection] = useState<'' | PaymentDirection>('')
  const [mode, setMode] = useState<'' | PaymentMode>('')
  const [partyId, setPartyId] = useState<number | null>(null)
  const parties = useLoader(() => call('parties.list', { includeInactive: true }), [])

  return (
    <ReportPage
      title="Payments Ledger"
      deps={[from, to, direction, mode, partyId]}
      build={async () => {
        if (!from || !to) return null
        const r = await call('reports.paymentsLedger', {
          from,
          to,
          direction: direction || undefined,
          mode: mode || undefined,
          partyId: partyId ?? undefined
        })
        const party = parties.data?.find((p) => p.id === partyId)
        const filters = [
          direction ? `Showing: ${direction === 'received' ? 'Received only' : 'Paid only'}` : '',
          mode ? `Mode: ${PAYMENT_MODE_LABEL[mode]}` : '',
          party ? `Party: ${party.name}` : ''
        ].filter(Boolean)
        return paymentsLedgerDoc(r, filters)
      }}
      filters={
        <>
          <DateRange from={from} to={to} onChange={(a, b) => (setFrom(a), setTo(b))} />
          <label className="field inline">
            <span>Type</span>
            <select value={direction} onChange={(e) => setDirection(e.target.value as '' | PaymentDirection)}>
              <option value="">Received and Paid</option>
              <option value="received">Received</option>
              <option value="paid">Paid</option>
            </select>
          </label>
          <label className="field inline">
            <span>Mode</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as '' | PaymentMode)}>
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
            <PartyCombobox parties={parties.data ?? []} value={partyId} onChange={setPartyId} placeholder="All" allowClear />
          </label>
        </>
      }
    />
  )
}
