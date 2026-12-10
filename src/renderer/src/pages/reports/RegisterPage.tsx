import { type ReactNode } from 'react'
import type { TradeKind } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import { DateRange, IntInput } from '../../components/inputs'
import { FiltersButton } from '../../components/ListControls'
import { PartyCombobox } from '../../components/PartyCombobox'
import { QualityCombobox } from '../../components/QualityCombobox'
import { useFilters } from '../../hooks/usePagedList'
import { registerDoc } from './docs'
import { ReportPage } from './ReportPage'

export function RegisterPage({ kind }: { kind: TradeKind }): ReactNode {
  return <Register key={kind} kind={kind} />
}

/** Sales / Purchase Register: every entry from the start; dates and the rest behind Filters. */
function Register({ kind }: { kind: TradeKind }): ReactNode {
  const isSale = kind === 'sale'
  const filters = useFilters({
    from: '',
    to: '',
    partyId: null as number | null,
    lot: '',
    qualityId: null as number | null,
    paid: '' as '' | 'full' | 'notFull'
  })
  const { from, to, partyId, lot, qualityId, paid } = filters.applied
  const parties = useLoader(
    () => call('parties.list', { usage: isSale ? 'customer' : 'supplier', includeInactive: true }),
    [kind]
  )
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])
  const paidWord = isSale ? 'Received' : 'Paid'

  return (
    <ReportPage
      title={isSale ? 'Sales Register' : 'Purchase Register'}
      tone={kind}
      deps={[kind, from, to, partyId, lot, qualityId, paid]}
      build={async () => {
        const entries = await call('entries.list', {
          kind,
          from: from || undefined,
          to: to || undefined,
          partyId: partyId ?? undefined,
          lotNo: lot ? Number(lot) : undefined,
          qualityId: qualityId ?? undefined,
          paid: paid || undefined
        })
        const party = parties.data?.find((p) => p.id === partyId)
        const quality = qualities.data?.find((q) => q.id === qualityId)
        const text = [
          party ? `${isSale ? 'Customer' : 'Supplier'}: ${party.name}` : '',
          lot ? `Lot No.: ${lot}` : '',
          quality ? `Quality: ${quality.name}` : '',
          paid === 'full' ? `${paidWord} in full only` : paid === 'notFull' ? `Not ${paidWord.toLowerCase()} in full only` : ''
        ].filter(Boolean)
        return registerDoc(kind, entries, from || null, to || null, text)
      }}
      filters={
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
          <label className="field inline grow">
            <span>{isSale ? 'Customer' : 'Supplier'}</span>
            <PartyCombobox
              parties={parties.data ?? []}
              value={filters.draft.partyId}
              onChange={(p) => filters.setDraft({ partyId: p })}
              placeholder="All"
              allowClear
            />
          </label>
          <label className="field inline">
            <span>Lot No.</span>
            <IntInput value={filters.draft.lot} onChange={(v) => filters.setDraft({ lot: v })} placeholder="All" style={{ width: 90 }} />
          </label>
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
          <PaidSelect kind={kind} value={filters.draft.paid} onChange={(v) => filters.setDraft({ paid: v })} />
        </FiltersButton>
      }
    />
  )
}

/** All / Paid in full / Not paid in full (Received for sales). */
export function PaidSelect(props: {
  kind: TradeKind
  value: '' | 'full' | 'notFull'
  onChange: (v: '' | 'full' | 'notFull') => void
}): ReactNode {
  const word = props.kind === 'sale' ? 'Received' : 'Paid'
  return (
    <label className="field inline">
      <span>{word}</span>
      <select value={props.value} onChange={(e) => props.onChange(e.target.value as '' | 'full' | 'notFull')}>
        <option value="">All</option>
        <option value="full">{word} in full</option>
        <option value="notFull">Not {word.toLowerCase()} in full</option>
      </select>
    </label>
  )
}
