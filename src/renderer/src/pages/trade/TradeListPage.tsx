import { useState, type ReactNode } from 'react'
import { monthStart, today } from '@shared/dates'
import type { Quality, TradeEntry, TradeKind } from '@shared/types'
import { QualityCombobox } from '../../components/QualityCombobox'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { DateRange, IntInput } from '../../components/inputs'
import { PartyCombobox } from '../../components/PartyCombobox'
import { useAltKey } from '../../hooks/useHotkey'
import { TradeEntryForm } from './TradeEntryForm'

export function tradeColumns(kind: TradeKind): DataColumn<TradeEntry>[] {
  const cols: (DataColumn<TradeEntry> | null)[] = [
    { header: 'Date', type: 'date', value: (e) => e.date },
    { header: 'Lot No.', type: 'int', value: (e) => e.lotNo },
    kind === 'sale' ? { header: 'PO', type: 'text', value: (e) => e.po } : null,
    { header: kind === 'sale' ? 'Customer' : 'Supplier', type: 'text', value: (e) => e.partyName },
    { header: 'Quality', type: 'text', value: (e) => e.qualityName },
    { header: 'Meters', type: 'meters', value: (e) => e.metersCm },
    { header: 'L-Short', type: 'meters', value: (e) => e.lShortCm },
    { header: 'Rejection', type: 'meters', value: (e) => e.rejectionCm },
    { header: 'Net Meters', type: 'meters', value: (e) => e.netMetersCm },
    { header: 'Rate', type: 'money', value: (e) => e.ratePaisa },
    { header: 'GST %', type: 'percent', value: (e) => (e.gstApplicable ? e.gstRateBp : null) },
    { header: 'Total w/o GST', type: 'money', value: (e) => e.amountExGstPaisa },
    { header: 'GST', type: 'money', value: (e) => (e.gstApplicable ? e.gstAmountPaisa : null) },
    { header: 'Total with GST', type: 'money', value: (e) => e.amountIncGstPaisa }
  ]
  return cols.filter((c): c is DataColumn<TradeEntry> => c !== null)
}

const sum = (rows: TradeEntry[], f: (e: TradeEntry) => number): number => rows.reduce((n, e) => n + f(e), 0)

export function TradeListPage({ kind }: { kind: TradeKind }): ReactNode {
  const { toast, confirm } = useApp()
  const isSale = kind === 'sale'
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [partyId, setPartyId] = useState<number | null>(null)
  const [lot, setLot] = useState('')
  const [qualityId, setQualityId] = useState<number | null>(null)
  const [editing, setEditing] = useState<TradeEntry | 'new' | null>(null)

  const parties = useLoader(
    () => call('parties.list', { usage: isSale ? 'customer' : 'supplier', includeInactive: true }),
    [kind]
  )
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])
  const list = useLoader(
    () =>
      call('entries.list', {
        kind,
        from: from || undefined,
        to: to || undefined,
        partyId: partyId ?? undefined,
        lotNo: lot ? Number(lot) : undefined,
        qualityId: qualityId ?? undefined
      }),
    [kind, from, to, partyId, lot, qualityId]
  )
  const addQuality = (q: Quality): void =>
    qualities.setData((list) =>
      [...(list ?? []).filter((x) => x.id !== q.id), q].sort((a, b) => a.name.localeCompare(b.name))
    )

  useAltKey('n', () => setEditing('new'))

  const remove = async (e: TradeEntry): Promise<void> => {
    const ok = await confirm({
      title: `Delete ${isSale ? 'sale' : 'purchase'}?`,
      message: `Lot ${e.lotNo} · ${e.partyName} · ${e.date}. This cannot be undone.`,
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

  const rows = list.data ?? []
  const columns = tradeColumns(kind)
  const idx = (h: string): number => columns.findIndex((c) => c.header === h)
  const totals = {
    [idx(isSale ? 'Customer' : 'Supplier')]: `${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}`,
    [idx('Meters')]: sum(rows, (e) => e.metersCm),
    [idx('L-Short')]: sum(rows, (e) => e.lShortCm),
    [idx('Rejection')]: sum(rows, (e) => e.rejectionCm),
    [idx('Net Meters')]: sum(rows, (e) => e.netMetersCm),
    [idx('Total w/o GST')]: sum(rows, (e) => e.amountExGstPaisa),
    [idx('GST')]: sum(rows, (e) => e.gstAmountPaisa),
    [idx('Total with GST')]: sum(rows, (e) => e.amountIncGstPaisa)
  }
  // active parties only for new entries; inactive kept so old entries still show their party
  const formParties = (parties.data ?? []).filter(
    (p) => p.isActive || (editing !== 'new' && editing !== null && editing.partyId === p.id)
  )
  const formQualities = (qualities.data ?? []).filter(
    (q) => q.isActive || (editing !== 'new' && editing !== null && editing.qualityId === q.id)
  )

  return (
    <div className="page">
      <div className="page-head">
        <h1>{isSale ? 'Sales' : 'Purchases'}</h1>
        <button className="primary" onClick={() => setEditing('new')}>
          New {isSale ? 'Sale' : 'Purchase'} <kbd>Alt+N</kbd>
        </button>
      </div>
      <div className="filters">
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
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={rows}
        totals={totals}
        onOpen={(e) => setEditing(e)}
        onDelete={(e) => void remove(e)}
        emptyText={list.loading ? 'Loading…' : 'No entries in this period'}
      />
      {editing && (
        <TradeEntryForm
          kind={kind}
          entry={editing === 'new' ? null : editing}
          parties={formParties}
          qualities={formQualities}
          onQualityAdded={addQuality}
          onClose={() => setEditing(null)}
          onSaved={list.reload}
        />
      )}
    </div>
  )
}
