import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { parseMoney, toEditText } from '@shared/money'
import { PARTY_TYPE_LABEL, type Party, type PartyInput, type PartyType, type Side } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Field, Form } from '../../components/Form'
import { DecimalInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { useAltKey } from '../../hooks/useHotkey'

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
  const [type, setType] = useState<'' | PartyType>('')
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState<Party | 'new' | null>(null)
  const list = useLoader(() => call('parties.list', { includeInactive: true }), [])
  useAltKey('n', () => setEditing('new'))

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (list.data ?? []).filter(
      (p) =>
        (showInactive || p.isActive) &&
        (!type || p.type === type) &&
        (!q || p.name.toLowerCase().includes(q) || (p.phone ?? '').includes(q))
    )
  }, [list.data, type, search, showInactive])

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
    <div className="page">
      <div className="page-head">
        <h1>Parties</h1>
        <button className="primary" onClick={() => setEditing('new')}>
          New Party <kbd>Alt+N</kbd>
        </button>
      </div>
      <div className="filters">
        <label className="field inline grow">
          <span>Search</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or phone" />
        </label>
        <label className="field inline">
          <span>Type</span>
          <select value={type} onChange={(e) => setType(e.target.value as '' | PartyType)}>
            <option value="">All</option>
            <option value="supplier">Suppliers</option>
            <option value="customer">Customers</option>
            <option value="both">Both</option>
            <option value="investor">Investors</option>
          </select>
        </label>
        <label className="field inline check">
          <span>Show inactive</span>
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
        </label>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={rows}
        onOpen={(p) => setEditing(p)}
        onDelete={(p) => void remove(p)}
        emptyText={list.loading ? 'Loading…' : 'No parties yet. Press Alt+N to add one.'}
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
          <button type="submit" className="primary" disabled={busy}>
            Save
          </button>
        </div>
      </Form>
    </Modal>
  )
}
