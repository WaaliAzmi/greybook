import { useState, type ReactNode } from 'react'
import { formatPercent } from '@shared/money'
import type { Quality, TradeEntry, TradeKind } from '@shared/types'
import { QualityCombobox } from '../../components/QualityCombobox'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { DateRange, IntInput } from '../../components/inputs'
import { FiltersButton, Pager } from '../../components/ListControls'
import { useFilters, usePagedList } from '../../hooks/usePagedList'
import { PartyCombobox } from '../../components/PartyCombobox'
import { useAltKey } from '../../hooks/useHotkey'
import { PaidSelect } from '../reports/RegisterPage'
import { TradeEntryForm } from './TradeEntryForm'

export function tradeColumns(kind: TradeKind): DataColumn<TradeEntry>[] {
  const cols: (DataColumn<TradeEntry> | null)[] = [
    { header: 'Date', type: 'date', value: (e) => e.date },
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

export function TradeListPage({ kind }: { kind: TradeKind }): ReactNode {
  const { toast, confirm } = useApp()
  const isSale = kind === 'sale'
  // all entries from the start by default; filters only if wanted
  const filters = useFilters({ from: '', to: '', partyId: null as number | null, lot: '', noLot: false, qualityId: null as number | null, paid: '' as '' | 'full' | 'notFull' })
  const { from, to, partyId, lot, noLot, qualityId, paid } = filters.applied
  const [editing, setEditing] = useState<TradeEntry | 'new' | null>(null)

  // every party except investors: a supplier can be picked on a sale (and a customer on a purchase);
  // the form then asks before making that party "Both"
  const parties = useLoader(
    async () => (await call('parties.list', { includeInactive: true })).filter((p) => p.type !== 'investor'),
    [kind]
  )
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])
  const investors = useLoader(
    () => (isSale ? Promise.resolve([]) : call('parties.list', { usage: 'investor', includeInactive: true })),
    [kind]
  )
  const list = usePagedList(`entries.${kind}`, (q) => call('entries.page', q), {
    kind,
    from: from || undefined,
    to: to || undefined,
    partyId: partyId ?? undefined,
    lotNo: !noLot && lot ? Number(lot) : undefined,
    noLot: noLot || undefined,
    qualityId: qualityId ?? undefined,
    paid: paid || undefined
  })
  const addQuality = (q: Quality): void =>
    qualities.setData((list) =>
      [...(list ?? []).filter((x) => x.id !== q.id), q].sort((a, b) => a.name.localeCompare(b.name))
    )

  useAltKey('n', () => setEditing('new'))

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

  const rows = list.rows
  const columns = tradeColumns(kind)
  const idx = (h: string): number => columns.findIndex((c) => c.header === h)
  // totals cover every matching entry (all pages), worked out by the server
  const t = list.data?.totals
  const n = list.data?.total ?? 0
  const totals = t
    ? {
        [idx(isSale ? 'Customer' : 'Supplier')]: `Total of ${n.toLocaleString('en-PK')} entr${n === 1 ? 'y' : 'ies'}`,
        [idx('Meters')]: t.metersCm,
        [idx('Rejection')]: t.rejectionCm,
        [idx('L-Short')]: t.lShortCm,
        [idx('Net Meters')]: t.netMetersCm,
        [idx('Total w/o GST')]: t.amountExGstPaisa,
        [idx('GST')]: t.gstAmountPaisa,
        [idx('Total with GST')]: t.amountIncGstPaisa
      }
    : undefined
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

  return (
    <div className={`page fill tone-${kind}`}>
      <div className="page-head">
        <h1>{isSale ? 'Sales' : 'Purchases'}</h1>
        <button className="primary" onClick={() => setEditing('new')}>
          New {isSale ? 'Sale' : 'Purchase'} <kbd>Alt+N</kbd>
        </button>
      </div>
      <div className="list-toolbar">
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
          <label className="field inline grow">
            <span>{isSale ? 'Customer' : 'Supplier'}</span>
            <PartyCombobox
              parties={parties.data ?? []}
              value={filters.draft.partyId}
              onChange={(v) => filters.setDraft({ partyId: v })}
              placeholder="All"
              allowClear
              side={isSale ? 'customer' : 'supplier'}
            />
          </label>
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
              qualities={qualities.data ?? []}
              value={filters.draft.qualityId}
              onChange={(v) => filters.setDraft({ qualityId: v })}
              allowCreate={false}
              placeholder="All"
            />
          </label>
          <PaidSelect kind={kind} value={filters.draft.paid} onChange={(v) => filters.setDraft({ paid: v })} />
        </FiltersButton>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={rows}
        totals={totals}
        onOpen={(e) => setEditing(e)}
        onDelete={(e) => void remove(e)}
        loading={list.firstLoad}
        busy={list.loading && !list.firstLoad}
        skeletonRows={Math.min(list.pageSize, 12)}
        emptyText={filters.activeCount ? 'No entries match these filters' : `No ${isSale ? 'sales' : 'purchases'} yet. Press Alt+N to add one.`}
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
      {editing && (
        <TradeEntryForm
          kind={kind}
          entry={editing === 'new' ? null : editing}
          parties={formParties}
          investors={formInvestors}
          qualities={formQualities}
          onQualityAdded={addQuality}
          onClose={() => setEditing(null)}
          onSaved={list.reload}
          onPartyChanged={parties.reload}
        />
      )}
    </div>
  )
}
