import { useState, type ReactNode } from 'react'
import { financialYearStart, today } from '@shared/dates'
import type { TradeKind } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import { DateRange, IntInput } from '../../components/inputs'
import { PartyCombobox } from '../../components/PartyCombobox'
import { QualityCombobox } from '../../components/QualityCombobox'
import { registerDoc } from './docs'
import { ReportPage } from './ReportPage'

export function RegisterPage({ kind }: { kind: TradeKind }): ReactNode {
  const isSale = kind === 'sale'
  const [from, setFrom] = useState(financialYearStart())
  const [to, setTo] = useState(today())
  const [partyId, setPartyId] = useState<number | null>(null)
  const [lot, setLot] = useState('')
  const [qualityId, setQualityId] = useState<number | null>(null)
  const parties = useLoader(
    () => call('parties.list', { usage: isSale ? 'customer' : 'supplier', includeInactive: true }),
    [kind]
  )
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])

  return (
    <ReportPage
      key={kind}
      title={isSale ? 'Sales Register' : 'Purchase Register'}
      deps={[kind, from, to, partyId, lot, qualityId]}
      build={async () => {
        if (!from || !to) return null
        const entries = await call('entries.list', {
          kind,
          from,
          to,
          partyId: partyId ?? undefined,
          lotNo: lot ? Number(lot) : undefined,
          qualityId: qualityId ?? undefined
        })
        const party = parties.data?.find((p) => p.id === partyId)
        const quality = qualities.data?.find((q) => q.id === qualityId)
        const filters = [
          party ? `${isSale ? 'Customer' : 'Supplier'}: ${party.name}` : '',
          lot ? `Lot No.: ${lot}` : '',
          quality ? `Quality: ${quality.name}` : ''
        ].filter(Boolean)
        return registerDoc(kind, entries, from, to, filters)
      }}
      filters={
        <>
          <DateRange from={from} to={to} onChange={(a, b) => (setFrom(a), setTo(b))} />
          <label className="field inline grow">
            <span>{isSale ? 'Customer' : 'Supplier'}</span>
            <PartyCombobox parties={parties.data ?? []} value={partyId} onChange={setPartyId} placeholder="All" allowClear />
          </label>
          <label className="field inline">
            <span>Lot No.</span>
            <IntInput value={lot} onChange={setLot} placeholder="All" style={{ width: 90 }} />
          </label>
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
