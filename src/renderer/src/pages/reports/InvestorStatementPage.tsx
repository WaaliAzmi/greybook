import { useState, type ReactNode } from 'react'
import { today } from '@shared/dates'
import { call } from '../../api'
import { useLoader } from '../../context'
import { DateRange } from '../../components/inputs'
import { PartyCombobox } from '../../components/PartyCombobox'
import { investorDoc } from './docs'
import { ReportPage } from './ReportPage'

/** Purchases an investor funds and their account (capital received, paid back, balance). */
export function InvestorStatementPage(): ReactNode {
  const [investorId, setInvestorId] = useState<number | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState(today())
  const investors = useLoader(() => call('parties.list', { usage: 'investor', includeInactive: true }), [])

  return (
    <ReportPage
      title="Investor Statement"
      deps={[investorId, from, to]}
      placeholder={
        investors.data && investors.data.length === 0
          ? 'No investors yet. Add one under Parties with the type "Investor".'
          : 'Select an investor. Leave "From" blank to start from the beginning.'
      }
      build={async () =>
        investorId && to
          ? investorDoc(await call('reports.investor', { investorId, from: from || undefined, to }))
          : null
      }
      filters={
        <>
          <label className="field inline grow">
            <span>Investor</span>
            <PartyCombobox parties={investors.data ?? []} value={investorId} onChange={setInvestorId} autoFocus />
          </label>
          <DateRange from={from} to={to} onChange={(a, b) => (setFrom(a), setTo(b))} />
        </>
      }
    />
  )
}
