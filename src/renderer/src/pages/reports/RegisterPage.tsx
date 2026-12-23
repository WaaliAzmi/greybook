import { useState, type ReactNode } from 'react'
import type { TradeKind } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import { DateRange, IntInput } from '../../components/inputs'
import { FiltersButton } from '../../components/ListControls'
import { QualityCombobox } from '../../components/QualityCombobox'
import { useFilters } from '../../hooks/usePagedList'
import { registerDoc } from './docs'
import { partySearchText, tradeParties, usePartyRows } from './partyRows'
import { PickList } from './PickList'
import { ReportPage } from './ReportPage'

export function RegisterPage({ kind }: { kind: TradeKind }): ReactNode {
  return <RegisterByParty key={kind} kind={kind} />
}

/** null = the list; 'all' = the whole register (every party); otherwise one party's register */
type Shown = null | 'all' | { id: number; name: string }

/** Sales / Purchase Register: the customers (suppliers) first, or the whole register from a button. */
function RegisterByParty({ kind }: { kind: TradeKind }): ReactNode {
  const [shown, setShown] = useState<Shown>(null)
  const isSale = kind === 'sale'
  const title = isSale ? 'Sales Register' : 'Purchase Register'
  if (shown === null) return <RegisterParties kind={kind} title={title} onOpen={setShown} />
  return (
    <Register
      key={shown === 'all' ? 'all' : shown.id}
      kind={kind}
      title={title}
      party={shown === 'all' ? null : shown}
      onBack={() => setShown(null)}
    />
  )
}

function RegisterParties(props: { kind: TradeKind; title: string; onOpen: (s: Shown) => void }): ReactNode {
  const view = tradeParties(props.kind)
  const list = usePartyRows(view.keep, [props.kind])
  return (
    <PickList
      title={props.title}
      tone={props.kind}
      actions={<button onClick={() => props.onOpen('all')}>Open whole register</button>}
      rows={list.data}
      loading={list.loading}
      error={list.error}
      columns={view.columns}
      text={partySearchText}
      onOpen={(r) => props.onOpen({ id: r.id, name: r.name })}
      searchPlaceholder="Name or phone"
      emptyText={props.kind === 'sale' ? 'No sales yet' : 'No purchases yet'}
      totals={view.totals}
    />
  )
}

/** One party's register, or every party's (party null); dates and the rest behind Filters. */
function Register(props: {
  kind: TradeKind
  title: string
  party: { id: number; name: string } | null
  onBack: () => void
}): ReactNode {
  const { kind, party } = props
  const isSale = kind === 'sale'
  const filters = useFilters({
    from: '',
    to: '',
    lot: '',
    qualityId: null as number | null,
    paid: '' as '' | 'full' | 'notFull',
    reference: '',
    awaiting: false
  })
  const { from, to, lot, qualityId, paid, reference, awaiting } = filters.applied
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])
  const paidWord = isSale ? 'Received' : 'Paid'

  return (
    <ReportPage
      editable
      title={party ? `${props.title} · ${party.name}` : `${props.title} · All ${isSale ? 'customers' : 'suppliers'}`}
      tone={kind}
      back={{ label: `Back to all ${isSale ? 'customers' : 'suppliers'}`, onClick: props.onBack }}
      deps={[kind, party?.id, from, to, lot, qualityId, paid, reference, awaiting]}
      build={async () => {
        const entries = await call('entries.list', {
          kind,
          from: from || undefined,
          to: to || undefined,
          partyId: party?.id,
          lotNo: lot ? Number(lot) : undefined,
          qualityId: qualityId ?? undefined,
          paid: paid || undefined,
          reference: reference.trim() || undefined,
          awaiting: awaiting || undefined
        })
        const quality = qualities.data?.find((q) => q.id === qualityId)
        const text = [
          party ? `${isSale ? 'Customer' : 'Supplier'}: ${party.name}` : '',
          reference.trim() ? `Reference: ${reference.trim()}` : '',
          awaiting ? 'Awaiting the original slip only' : '',
          lot ? `Lot No.: ${lot}` : '',
          quality ? `Quality: ${quality.name}` : '',
          paid === 'full' ? `${paidWord} in full only` : paid === 'notFull' ? `Not ${paidWord.toLowerCase()} in full only` : ''
        ].filter(Boolean)
        return registerDoc(kind, entries, from || null, to || null, text, {
          party: party?.name ?? null,
          reference: reference.trim() || null,
          lot: lot || null,
          quality: quality?.name ?? null
        })
      }}
      filters={
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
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
          <label className="field inline">
            <span>Reference</span>
            <input
              value={filters.draft.reference}
              onChange={(e) => filters.setDraft({ reference: e.target.value })}
              placeholder="All"
              style={{ width: 120 }}
            />
          </label>
          <label className="field inline check" title="Entries with a temporary slip and no original slip yet">
            <span>Awaiting original slip</span>
            <input type="checkbox" checked={filters.draft.awaiting} onChange={(e) => filters.setDraft({ awaiting: e.target.checked })} />
          </label>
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
