import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { parseMoney, toEditText } from '@shared/money'
import { PARTY_TYPE_LABEL, type Party, type PartyInput, type PartyType, type Side } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp } from '../../context'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Field, Form } from '../../components/Form'
import { DecimalInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { useAltKey } from '../../hooks/useHotkey'
import { FiltersButton, Pager } from '../../components/ListControls'
import { useFilters, usePagedList } from '../../hooks/usePagedList'

const columns: DataColumn<Party>[] = [
  { header: 'Name', type: 'text', value: (p) => p.name },
  { header: 'Type', type: 'text', value: (p) => PARTY_TYPE_LABEL[p.type] },
  { header: 'Phone', type: 'text', value: (p) => p.phone },
  { header: 'Address', type: 'text', value: (p) => p.address },
  { header: 'NTN / GST No.', type: 'text', value: (p) => p.ntnGst },
  {
    header: 'Opening Balance',
    type: 'balance',
    value: (p) => (p.openingSide === 'Dr' ? p.openingBalancePaisa : -p.openingBalancePaisa)
  },
  { header: 'Status', type: 'text', value: (p) => (p.isActive ? 'Active' : 'Inactive') }
]

export function PartiesPage(): ReactNode {
  const { toast, confirm } = useApp()
  const [editing, setEditing] = useState<Party | 'new' | null>(null)
  const filters = useFilters({ search: '', type: '' as '' | PartyType, showInactive: false })
  const { search, type, showInactive } = filters.applied
  const list = usePagedList('parties', (q) => call('parties.page', q), {
    search: search.trim() || undefined,
    type: type || undefined,
    includeInactive: showInactive || undefined
  })
  useAltKey('n', () => setEditing('new'))
  const rows = list.rows

  const remove = async (p: Party): Promise<void> => {
    const ok = await confirm({
      title: 'Delete party?',
      message: `Delete "${p.name}"? Parties with transactions cannot be deleted; make them inactive instead.`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await call('parties.delete', { id: p.id })
      toast('Party deleted')
      list.reload()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  return (
    <div className="page fill">
      <div className="page-head">
        <h1>Parties</h1>
        <button className="primary" onClick={() => setEditing('new')}>
          New Party <kbd>Alt+N</kbd>
        </button>
      </div>
      <div className="list-toolbar">
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <label className="field inline grow">
            <span>Search</span>
            <input value={filters.draft.search} onChange={(e) => filters.setDraft({ search: e.target.value })} placeholder="Name or phone" />
          </label>
          <label className="field inline">
            <span>Type</span>
            <select value={filters.draft.type} onChange={(e) => filters.setDraft({ type: e.target.value as '' | PartyType })}>
              <option value="">All</option>
              <option value="supplier">Suppliers</option>
              <option value="customer">Customers</option>
              <option value="both">Both</option>
              <option value="investor">Investors</option>
            </select>
          </label>
          <label className="field inline check">
            <span>Show inactive</span>
            <input type="checkbox" checked={filters.draft.showInactive} onChange={(e) => filters.setDraft({ showInactive: e.target.checked })} />
          </label>
        </FiltersButton>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={rows}
        onOpen={(p) => setEditing(p)}
        onDelete={(p) => void remove(p)}
        loading={list.firstLoad}
        busy={list.loading && !list.firstLoad}
        skeletonRows={Math.min(list.pageSize, 12)}
        emptyText={filters.activeCount ? 'No parties match these filters' : 'No parties yet. Press Alt+N to add one.'}
      />
      <Pager
        page={list.page}
        pageSize={list.pageSize}
        total={list.data?.total ?? 0}
        loading={list.loading}
        onPage={list.setPage}
        onPageSize={list.setPageSize}
        sort={list.sort}
        onSort={list.setSort}
        sortLabels={['Name A → Z', 'Name Z → A']}
        noun="parties"
      />
      {editing && (
        <PartyForm party={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={list.reload} />
      )}
    </div>
  )
}

function PartyForm(props: { party: Party | null; onClose: () => void; onSaved: () => void }): ReactNode {
  const { toast } = useApp()
  const navigate = useNavigate()
  const p = props.party
  const [name, setName] = useState(p?.name ?? '')
  const [type, setType] = useState<PartyType>(p?.type ?? 'customer')
  const [phone, setPhone] = useState(p?.phone ?? '')
  const [address, setAddress] = useState(p?.address ?? '')
  const [ntnGst, setNtnGst] = useState(p?.ntnGst ?? '')
  const [opening, setOpening] = useState(p ? toEditText(p.openingBalancePaisa) : '0')
  // suppliers and investors usually start with us owing them (Cr); customers owing us (Dr)
  const defaultSide = (t: PartyType): Side => (t === 'supplier' || t === 'investor' ? 'Cr' : 'Dr')
  const [side, setSide] = useState<Side>(p?.openingSide ?? defaultSide(type))
  const [isActive, setIsActive] = useState(p?.isActive ?? true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async (): Promise<void> => {
    if (busy) return
    const e: Record<string, string> = {}
    if (!name.trim()) e.name = 'Required'
    const openingBalancePaisa = opening.trim() === '' ? 0 : parseMoney(opening)
    if (openingBalancePaisa === null) e.opening = 'Invalid amount'
    setErrors(e)
    if (Object.keys(e).length) return
    const input: PartyInput = {
      name: name.trim(),
      type,
      phone: phone.trim() || null,
      address: address.trim() || null,
      ntnGst: ntnGst.trim() || null,
      openingBalancePaisa: openingBalancePaisa!,
      openingSide: side,
      isActive
    }
    setBusy(true)
    setFormError(null)
    try {
      if (p) await call('parties.update', { ...input, id: p.id })
      else await call('parties.create', input)
      toast(p ? 'Party updated' : 'Party added')
      props.onSaved()
      props.onClose()
    } catch (err) {
      setFormError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={p ? 'Edit Party' : 'New Party'} onClose={props.onClose}>
      <Form onSubmit={() => void save()}>
        <div className="grid-form cols-2">
          <Field label="Name" error={errors.name} className="span-2">
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={120} />
          </Field>
          <Field label="Type">
            <select
              value={type}
              onChange={(e) => {
                const t = e.target.value as PartyType
                setType(t)
                if (!p && (opening === '0' || opening === '')) setSide(defaultSide(t))
              }}
            >
              <option value="customer">Customer</option>
              <option value="supplier">Supplier</option>
              <option value="both">Both (buys and sells)</option>
              <option value="investor">Investor (puts money into purchases)</option>
            </select>
          </Field>
          <Field label="Phone">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
          </Field>
          <Field label="Address" className="span-2">
            <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} />
          </Field>
          <Field label="NTN / GST No. (optional)">
            <input value={ntnGst} onChange={(e) => setNtnGst(e.target.value)} maxLength={40} />
          </Field>
          <label className="field check">
            <span>Active</span>
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          </label>
          <Field label="Opening Balance (Rs)" error={errors.opening}>
            <DecimalInput value={opening} onChange={setOpening} />
          </Field>
          <Field label="Opening Side">
            <select value={side} onChange={(e) => setSide(e.target.value as Side)}>
              <option value="Dr">Dr (party owes us)</option>
              <option value="Cr">Cr (we owe party)</option>
            </select>
          </Field>
        </div>
        {type === 'investor' && (
          <p className="muted small">
            Money received from an investor (Payments Received) is capital we owe them; money paid to them (Payments
            Paid) is a return or profit share. Attach the purchases they fund on the purchase itself or under Investors.
          </p>
        )}
        {formError && <div className="form-error">{formError}</div>}
        <div className="actions">
          {p?.type === 'investor' ? (
            <button type="button" onClick={() => navigate(`/investors?id=${p.id}`)}>
              Open investments
            </button>
          ) : (
            <span className="muted small">Enter = Save · Esc = Close</span>
          )}
          <button type="button" onClick={props.onClose}>
            Close
          </button>
          <button type="submit" className={`primary ${busy ? 'busy' : ''}`} disabled={busy}>
            Save
          </button>
        </div>
      </Form>
    </Modal>
  )
}
