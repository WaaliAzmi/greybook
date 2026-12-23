import { useEffect, useState, type ReactNode } from 'react'
import { slipDaysOf, today } from '@shared/dates'
import { formatPercent, sideText } from '@shared/money'
import { hasType, type Quality, type TradeEntry, type TradeKind } from '@shared/types'
import { QualityCombobox } from '../../components/QualityCombobox'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { DateRange, IntInput } from '../../components/inputs'
import { FiltersButton, Pager } from '../../components/ListControls'
import { useFilters, usePagedList } from '../../hooks/usePagedList'
import { useAltKey } from '../../hooks/useHotkey'
import { PaidSelect } from '../reports/RegisterPage'
import { PickList } from '../reports/PickList'
import { partySearchText, tradeParties, usePartyRows } from '../reports/partyRows'
import { BalanceCards, BalanceViewSelect, PartyBalances, useBalanceView } from '../reports/BalanceView'
import { TradeEntryForm } from './TradeEntryForm'
import { MakeBillModal } from '../bills/MakeBillModal'

export function tradeColumns(kind: TradeKind): DataColumn<TradeEntry>[] {
  const cols: (DataColumn<TradeEntry> | null)[] = [
    { header: 'Reference', type: 'text', value: (e) => e.reference, tag: (e) => e.billNo },
    { header: 'Temp. slip', type: 'date', value: (e) => e.tempSlipDate },
    { header: 'Original slip', type: 'date', value: (e) => e.originalSlipDate },
    {
      header: 'Days',
      type: 'int',
      value: (e) => slipDaysOf(e, today()),
      tag: (e) => (e.originalSlipDate === null ? 'Waiting' : null)
    },
    {
      header: 'Lot No.',
      type: 'int',
      value: (e) => e.lotNo,
      tag: (e) => (e.paidInFull ? (kind === 'sale' ? 'Received' : 'Paid') : null)
    },
    kind === 'sale' ? { header: 'PO', type: 'text', value: (e) => e.po } : null,
    { header: kind === 'sale' ? 'Customer' : 'Supplier', type: 'text', value: (e) => e.partyName },
    { header: 'Quality', type: 'text', value: (e) => e.qualityName },
    { header: 'Meters', type: 'meters', value: (e) => e.metersCm },
    { header: 'Rejection', type: 'meters', value: (e) => e.rejectionCm },
    { header: 'L-Short', type: 'meters', value: (e) => e.lShortCm },
    { header: 'Net Meters', type: 'meters', value: (e) => e.netMetersCm },
    { header: 'Rate', type: 'money', value: (e) => e.ratePaisa },
    { header: 'GST %', type: 'percent', value: (e) => (e.gstApplicable ? e.gstRateBp : null) },
    { header: 'Total w/o GST', type: 'money', value: (e) => e.amountExGstPaisa },
    { header: 'GST', type: 'money', value: (e) => (e.gstApplicable ? e.gstAmountPaisa : null) },
    { header: 'Total with GST', type: 'money', value: (e) => e.amountIncGstPaisa },
    kind === 'purchase'
      ? {
          header: 'Investors',
          type: 'text',
          value: (e) => e.investors.map((i) => `${i.investorName} ${formatPercent(i.shareBp)}%`).join(', ') || null
        }
      : null
  ]
  return cols.filter((c): c is DataColumn<TradeEntry> => c !== null)
}

/** Purchases / Sales: the suppliers (customers) first; click one to see and filter its entries. */
export function TradeListPage({ kind }: { kind: TradeKind }): ReactNode {
  return <TradePage key={kind} kind={kind} />
}

function TradePage({ kind }: { kind: TradeKind }): ReactNode {
  const isSale = kind === 'sale'
  const [party, setParty] = useState<{ id: number; name: string } | null>(null)
  const [editing, setEditing] = useState<TradeEntry | 'new' | null>(null)
  // bumped after each save so whichever list is showing loads again
  const [saved, setSaved] = useState(0)

  // every party except brokers: one without this type (a supplier on a sale, an investor on a purchase)
  // can be picked, and the form then asks before adding the type
  const parties = useLoader(
    async () => (await call('parties.list', { includeInactive: true })).filter((p) => !hasType(p, 'broker')),
    [kind]
  )
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])
  const investors = useLoader(
    () => (isSale ? Promise.resolve([]) : call('parties.list', { usage: 'investor', includeInactive: true })),
    [kind]
  )
  const addQuality = (q: Quality): void =>
    qualities.setData((list) =>
      [...(list ?? []).filter((x) => x.id !== q.id), q].sort((a, b) => a.name.localeCompare(b.name))
    )

  useAltKey('n', () => setEditing('new'))

  // active parties only for new entries; inactive kept so old entries still show their party
  const formParties = (parties.data ?? []).filter(
    (p) => p.isActive || (editing !== 'new' && editing !== null && editing.partyId === p.id)
  )
  const formInvestors = (investors.data ?? []).filter(
    (p) => p.isActive || (editing !== 'new' && editing !== null && editing.investors.some((i) => i.investorId === p.id))
  )
  const formQualities = (qualities.data ?? []).filter(
    (q) => q.isActive || (editing !== 'new' && editing !== null && editing.qualityId === q.id)
  )
  const newButton = (
    <button className="primary" onClick={() => setEditing('new')}>
      New {isSale ? 'Sale' : 'Purchase'} <kbd>Alt+N</kbd>
    </button>
  )

  return (
    <>
      {party ? (
        <PartyEntries
          key={party.id}
          kind={kind}
          party={party}
          qualities={qualities.data ?? []}
          saved={saved}
          newButton={newButton}
          onBack={() => setParty(null)}
          onEdit={setEditing}
        />
      ) : (
        <TradeParties kind={kind} saved={saved} newButton={newButton} onOpen={setParty} />
      )}
      {editing && (
        <TradeEntryForm
          kind={kind}
          entry={editing === 'new' ? null : editing}
          parties={formParties}
          investors={formInvestors}
          qualities={formQualities}
          onQualityAdded={addQuality}
          defaultPartyId={party?.id}
          onClose={() => setEditing(null)}
          onSaved={() => setSaved((n) => n + 1)}
          onPartyChanged={parties.reload}
        />
      )}
    </>
  )
}

function TradeParties(props: {
  kind: TradeKind
  saved: number
  newButton: ReactNode
  onOpen: (p: { id: number; name: string }) => void
}): ReactNode {
  const isSale = props.kind === 'sale'
  const [balanceView, setBalanceView] = useBalanceView()
  const view = tradeParties(props.kind, balanceView)
  const list = usePartyRows(view.keep, [props.kind, props.saved])
  return (
    <PickList
      title={isSale ? 'Sales' : 'Purchases'}
      tone={props.kind}
      actions={props.newButton}
      rows={list.data}
      loading={list.loading}
      error={list.error}
      columns={view.columns}
      text={partySearchText}
      onOpen={(r) => props.onOpen({ id: r.id, name: r.name })}
      searchPlaceholder="Name or phone"
      emptyText={isSale ? 'No sales yet. Press Alt+N to add one.' : 'No purchases yet. Press Alt+N to add one.'}
      totals={view.totals}
      summary={(rows) => (
        <BalanceCards
          balances={rows.map(view.balance!)}
          drLabel={`${isSale ? 'Customers owe us' : 'Suppliers owe us'} (${sideText('Dr')})`}
          crLabel={`${isSale ? 'We owe customers' : 'We owe suppliers'} (${sideText('Cr')})`}
        />
      )}
      extra={
        <BalanceViewSelect value={balanceView} onChange={setBalanceView} typeLabel={isSale ? 'As customer' : 'As supplier'} />
      }
    />
  )
}

function PartyEntries(props: {
  kind: TradeKind
  party: { id: number; name: string }
  qualities: Quality[]
  saved: number
  newButton: ReactNode
  onBack: () => void
  onEdit: (e: TradeEntry) => void
}): ReactNode {
  const { kind } = props
  const { toast, confirm } = useApp()
  const isSale = kind === 'sale'
  const [billing, setBilling] = useState(false)
  // all of the party's entries by default; filters only if wanted
  const filters = useFilters({
    from: '',
    to: '',
    lot: '',
    noLot: false,
    qualityId: null as number | null,
    paid: '' as '' | 'full' | 'notFull',
    reference: '',
    awaiting: false
  })
  const { from, to, lot, noLot, qualityId, paid, reference, awaiting } = filters.applied
  const list = usePagedList(`entries.${kind}`, (q) => call('entries.page', q), {
    kind,
    partyId: props.party.id,
    from: from || undefined,
    to: to || undefined,
    lotNo: !noLot && lot ? Number(lot) : undefined,
    noLot: noLot || undefined,
    qualityId: qualityId ?? undefined,
    paid: paid || undefined,
    reference: reference.trim() || undefined,
    awaiting: awaiting || undefined
  })
  const { reload } = list
  useEffect(() => {
    if (props.saved) reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.saved])

  const remove = async (e: TradeEntry): Promise<void> => {
    const ok = await confirm({
      title: `Delete ${isSale ? 'sale' : 'purchase'}?`,
      message:
        `${e.lotNo !== null ? `Lot ${e.lotNo}` : 'No Lot No.'} · ${e.partyName} · ${e.date}.` +
        (e.investors.length
          ? ` Its investors' shares (${e.investors.map((i) => i.investorName).join(', ')}) are removed too.`
          : '') +
        ' This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await call('entries.delete', { id: e.id })
      toast('Deleted')
      list.reload()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  // every row is this party: no party column
  const columns = tradeColumns(kind).filter((c) => c.header !== (isSale ? 'Customer' : 'Supplier'))
  const idx = (h: string): number => columns.findIndex((c) => c.header === h)
  // totals cover every matching entry (all pages), worked out by the server
  const t = list.data?.totals
  const n = list.data?.total ?? 0
  const totals = t
    ? {
        [idx('Quality')]: `Total of ${n.toLocaleString('en-PK')} entr${n === 1 ? 'y' : 'ies'}`,
        [idx('Meters')]: t.metersCm,
        [idx('Rejection')]: t.rejectionCm,
        [idx('L-Short')]: t.lShortCm,
        [idx('Net Meters')]: t.netMetersCm,
        [idx('Total w/o GST')]: t.amountExGstPaisa,
        [idx('GST')]: t.gstAmountPaisa,
        [idx('Total with GST')]: t.amountIncGstPaisa
      }
    : undefined

  return (
    <div className={`page fill tone-${kind}`}>
      <button className="link-button back-link" onClick={props.onBack}>
        ← Back to all {isSale ? 'customers' : 'suppliers'}
      </button>
      <div className="page-head">
        <h1>
          {isSale ? 'Sales' : 'Purchases'} · {props.party.name}
        </h1>
        {props.newButton}
      </div>
      <PartyBalances partyId={props.party.id} account={isSale ? 'customer' : 'supplier'} reloadKey={props.saved} />
      <div className="list-toolbar">
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
          <label className="field inline">
            <span>Lot No.</span>
            <IntInput
              value={filters.draft.noLot ? '' : filters.draft.lot}
              onChange={(v) => filters.setDraft({ lot: v })}
              placeholder="All"
              style={{ width: 90 }}
              disabled={filters.draft.noLot}
            />
          </label>
          <label className="field inline check" title="Entries saved without a Lot No.">
            <span>No lot yet</span>
            <input type="checkbox" checked={filters.draft.noLot} onChange={(e) => filters.setDraft({ noLot: e.target.checked })} />
          </label>
          <label className="field inline grow">
            <span>Quality</span>
            <QualityCombobox
              qualities={props.qualities}
              value={filters.draft.qualityId}
              onChange={(v) => filters.setDraft({ qualityId: v })}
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
        <button onClick={() => setBilling(true)}>Make bill</button>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={list.rows}
        totals={totals}
        onOpen={props.onEdit}
        onDelete={(e) => void remove(e)}
        loading={list.firstLoad}
        busy={list.loading && !list.firstLoad}
        skeletonRows={Math.min(list.pageSize, 12)}
        emptyText={filters.activeCount ? 'No entries match these filters' : `No ${isSale ? 'sales' : 'purchases'} with this party yet. Press Alt+N to add one.`}
      />
      <Pager
        page={list.page}
        pageSize={list.pageSize}
        total={n}
        loading={list.loading}
        onPage={list.setPage}
        onPageSize={list.setPageSize}
        sort={list.sort}
        onSort={list.setSort}
        noun="entries"
      />
      {billing && (
        <MakeBillModal
          kind={kind}
          party={props.party}
          onClose={() => setBilling(false)}
          onMade={() => list.reload()}
        />
      )}
    </div>
  )
}
