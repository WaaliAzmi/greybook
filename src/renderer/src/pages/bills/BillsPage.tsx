import { useState, type ReactNode } from 'react'
import { hasType, type Bill, type BillDetail, type TradeKind } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Field, Form } from '../../components/Form'
import { FiltersButton, Pager } from '../../components/ListControls'
import { Modal } from '../../components/Modal'
import { PartyCombobox } from '../../components/PartyCombobox'
import { useFilters, usePagedList } from '../../hooks/usePagedList'
import { useAltKey } from '../../hooks/useHotkey'
import { BillModal } from './BillModal'
import { MakeBillModal } from './MakeBillModal'

const columns: DataColumn<Bill>[] = [
  {
    header: 'Bill No.',
    type: 'text',
    value: (b) => b.billNo,
    tag: (b) => (b.cancelledAt ? 'Cancelled' : b.revisedAt ? 'Revised' : null)
  },
  { header: 'Date', type: 'date', value: (b) => b.date },
  { header: 'Type', type: 'text', value: (b) => (b.kind === 'sale' ? 'Sale' : 'Purchase') },
  { header: 'Party', type: 'text', value: (b) => b.partyName },
  { header: 'Reference', type: 'text', value: (b) => b.reference },
  { header: 'Lines', type: 'int', value: (b) => b.lineCount },
  { header: 'Net Meters', type: 'meters', value: (b) => b.totals.netMetersCm },
  { header: 'Total w/o GST', type: 'money', value: (b) => b.totals.amountExGstPaisa },
  { header: 'GST', type: 'money', value: (b) => b.totals.gstAmountPaisa || null },
  { header: 'Total with GST', type: 'money', value: (b) => b.totals.amountIncGstPaisa }
]

/** Bills of sale and purchase: search, reprint (Print / PDF), cancel; make one for a party. */
export function BillsPage(): ReactNode {
  const { toast } = useApp()
  const [open, setOpen] = useState<BillDetail | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [making, setMaking] = useState<{ kind: TradeKind; party: { id: number; name: string } } | null>(null)
  const filters = useFilters({ kind: '' as '' | TradeKind, search: '', includeCancelled: false })
  const { kind, search, includeCancelled } = filters.applied
  const list = usePagedList('bills', (q) => call('bills.page', q), {
    kind: kind || undefined,
    search: search.trim() || undefined,
    includeCancelled: includeCancelled || undefined
  })
  useAltKey('n', () => setChoosing(true))

  const show = async (b: Bill): Promise<void> => {
    try {
      setOpen(await call('bills.get', { id: b.id }))
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }
  const n = list.data?.total ?? 0

  return (
    <div className="page fill">
      <div className="page-head">
        <h1>Bills</h1>
        <button className="primary" onClick={() => setChoosing(true)}>
          New Bill <kbd>Alt+N</kbd>
        </button>
      </div>
      <div className="list-toolbar">
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <label className="field inline">
            <span>Type</span>
            <select value={filters.draft.kind} onChange={(e) => filters.setDraft({ kind: e.target.value as '' | TradeKind })}>
              <option value="">Sales and purchases</option>
              <option value="sale">Bills of sale</option>
              <option value="purchase">Bills of purchase</option>
            </select>
          </label>
          <label className="field inline grow">
            <span>Bill No., party or Reference</span>
            <input value={filters.draft.search} onChange={(e) => filters.setDraft({ search: e.target.value })} placeholder="Search" />
          </label>
          <label className="field inline check">
            <span>Show cancelled</span>
            <input
              type="checkbox"
              checked={filters.draft.includeCancelled}
              onChange={(e) => filters.setDraft({ includeCancelled: e.target.checked })}
            />
          </label>
        </FiltersButton>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={list.rows}
        onOpen={(b) => void show(b)}
        openLabel="Open"
        loading={list.firstLoad}
        busy={list.loading && !list.firstLoad}
        skeletonRows={Math.min(list.pageSize, 12)}
        emptyText={
          filters.activeCount
            ? 'No bills match these filters'
            : 'No bills yet. Make one here (Alt+N) or with "Make bill" in a party\'s Sales or Purchases.'
        }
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
        noun="bills"
      />
      {open && <BillModal bill={open} onClose={() => setOpen(null)} onChanged={() => list.reload()} />}
      {choosing && (
        <ChooseParty
          onClose={() => setChoosing(false)}
          onChosen={(c) => {
            setChoosing(false)
            setMaking(c)
          }}
        />
      )}
      {making && (
        <MakeBillModal
          kind={making.kind}
          party={making.party}
          onClose={() => {
            setMaking(null)
            list.reload()
          }}
          onMade={() => list.reload()}
        />
      )}
    </div>
  )
}

/** Sale or purchase, and the party, before choosing what goes on the bill. */
function ChooseParty(props: {
  onClose: () => void
  onChosen: (c: { kind: TradeKind; party: { id: number; name: string } }) => void
}): ReactNode {
  const [kind, setKind] = useState<TradeKind>('sale')
  const [partyId, setPartyId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const parties = useLoader(() => call('parties.list', { includeInactive: true }), [])
  const side = kind === 'sale' ? 'customer' : 'supplier'
  const list = (parties.data ?? []).filter((p) => hasType(p, side))
  const next = (): void => {
    const p = list.find((x) => x.id === partyId)
    if (!p) return setError(`Select a ${side}`)
    props.onChosen({ kind, party: { id: p.id, name: p.name } })
  }
  return (
    <Modal title="New Bill" onClose={props.onClose}>
      <Form onSubmit={next}>
        <div className="grid-form cols-2">
          <Field label="Bill of">
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as TradeKind)
                setPartyId(null)
              }}
            >
              <option value="sale">Sale</option>
              <option value="purchase">Purchase</option>
            </select>
          </Field>
          <Field label={kind === 'sale' ? 'Customer' : 'Supplier'} error={error ?? undefined}>
            <PartyCombobox parties={list} value={partyId} onChange={setPartyId} side={side} autoFocus />
          </Field>
        </div>
        <div className="actions">
          <button type="button" onClick={props.onClose}>
            Close
          </button>
          <button type="submit" className="primary">
            Next
          </button>
        </div>
      </Form>
    </Modal>
  )
}
