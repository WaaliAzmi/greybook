import { useState, type ReactNode } from 'react'
import { financialYearStart, today } from '@shared/dates'
import { call } from '../../api'
import { useLoader } from '../../context'
import { DateRange } from '../../components/inputs'
import { PartyCombobox } from '../../components/PartyCombobox'
import { QualityCombobox } from '../../components/QualityCombobox'
import { partyLedgerDoc } from './docs'
import { ReportPage } from './ReportPage'

export function PartyLedgerPage(): ReactNode {
  const [partyId, setPartyId] = useState<number | null>(null)
  const [from, setFrom] = useState(financialYearStart())
  const [to, setTo] = useState(today())
  const [qualityId, setQualityId] = useState<number | null>(null)
  const parties = useLoader(() => call('parties.list', { includeInactive: true }), [])
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])

  return (
    <ReportPage
      title="Party Ledger"
      deps={[partyId, from, to, qualityId]}
      placeholder="Select a supplier or customer to see the ledger."
      build={async () =>
        partyId
          ? partyLedgerDoc(
              await call('reports.partyLedger', { partyId, from, to, qualityId: qualityId ?? undefined })
            )
          : null
      }
      filters={
        <>
          <label className="field inline grow">
            <span>Party</span>
            <PartyCombobox parties={parties.data ?? []} value={partyId} onChange={setPartyId} autoFocus />
          </label>
          <DateRange from={from} to={to} onChange={(a, b) => (setFrom(a), setTo(b))} />
          <label className="field inline grow">
            <span>Quality</span>
            <QualityCombobox
              qualities={qualities.data ?? []}
              value={qualityId}
              onChange={setQualityId}
              allowCreate={false}
              placeholder="All"
            />
          </label>
        </>
      }
    />
  )
}
