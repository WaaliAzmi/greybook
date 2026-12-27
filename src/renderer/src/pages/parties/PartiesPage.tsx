import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatBalance, parseMoney, sideText, toEditText } from '@shared/money'
import {
  ACCOUNT_TYPES,
  PARTY_TYPE_LABEL,
  PARTY_TYPES,
  hasType,
  partyTypesText,
  type AccountType,
  type Openings,
  type Party,
  type PartyInput,
  type PartyType,
  type Side
} from '@shared/types'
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
  { header: 'Type', type: 'text', value: (p) => partyTypesText(p.types) },
  { header: 'Phone', type: 'text', value: (p) => p.phone },
  { header: 'Address', type: 'text', value: (p) => p.address },
  { header: 'NTN / GST No.', type: 'text', value: (p) => p.ntnGst },
  { header: 'Opening Balance', type: 'text', value: (p) => openingsText(p.openings) },
  { header: 'Status', type: 'text', value: (p) => (p.isActive ? 'Active' : 'Inactive') }
]

/** "Supplier Rs 1,000 Cr · Investor Rs 500 Cr" (only the accounts that have one) */
function openingsText(o: Openings): string | null {
  const parts = ACCOUNT_TYPES.flatMap((t) => {
    const x = o[t]
    return x ? [`${PARTY_TYPE_LABEL[t]} ${formatBalance(x.side === 'Dr' ? x.amountPaisa : -x.amountPaisa)}`] : []
  })
  return parts.length ? parts.join(' · ') : null
}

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
              <option value="investor">Investors</option>
              <option value="broker">Brokers</option>
              <option value="account">Other accounts</option>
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

/** suppliers and investors usually start with us owing them (Cr); customers owing us (Dr) */
const defaultSide = (t: AccountType): Side => (t === 'customer' ? 'Dr' : 'Cr')

const TYPE_HINT: Record<PartyType, string> = {
  supplier: 'we buy from them',
  customer: 'we sell to them',
  investor: 'puts money into purchases',
  broker: 'we pay them brokerage',
  account: 'not a trading party, e.g. a loan'
}

function PartyForm(props: { party: Party | null; onClose: () => void; onSaved: () => void }): ReactNode {
  const { toast } = useApp()
  const navigate = useNavigate()
  const p = props.party
  const [name, setName] = useState(p?.name ?? '')
  const [types, setTypes] = useState<PartyType[]>(p?.types ?? ['customer'])
  const [phone, setPhone] = useState(p?.phone ?? '')
  const [address, setAddress] = useState(p?.address ?? '')
  const [ntnGst, setNtnGst] = useState(p?.ntnGst ?? '')
  // one opening per account; kept while a type is unticked so ticking it again brings it back
  const [openings, setOpenings] = useState<Record<AccountType, { amount: string; side: Side }>>(() => {
    const o = (t: AccountType): { amount: string; side: Side } => ({
      amount: p?.openings[t] ? toEditText(p.openings[t]!.amountPaisa) : '0',
      side: p?.openings[t]?.side ?? defaultSide(t)
    })
    return { supplier: o('supplier'), customer: o('customer'), investor: o('investor') }
  })
  const [isActive, setIsActive] = useState(p?.isActive ?? true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const broker = types.includes('broker')
  const account = types.includes('account')
  const toggle = (t: PartyType, on: boolean): void => {
    // a broker or an Other account is only that: ticking it clears the others, ticking another clears it
    const alone = (x: PartyType): boolean => x === 'broker' || x === 'account'
    if (on) setTypes(alone(t) ? [t] : [...types.filter((x) => !alone(x)), t])
    else setTypes(types.filter((x) => x !== t))
  }
  const accounts = ACCOUNT_TYPES.filter((t) => types.includes(t))
  const setOpening = (t: AccountType, v: Partial<{ amount: string; side: Side }>): void =>
    setOpenings({ ...openings, [t]: { ...openings[t], ...v } })

  const save = async (): Promise<void> => {
    if (busy) return
    const e: Record<string, string> = {}
    if (!name.trim()) e.name = 'Required'
    if (!types.length) e.types = 'Tick at least one'
    const out: Openings = {}
    for (const t of accounts) {
      const text = openings[t].amount.trim()
      const paisa = text === '' ? 0 : parseMoney(text)
      if (paisa === null || paisa < 0) e[`opening.${t}`] = 'Invalid amount'
      else if (paisa > 0) out[t] = { amountPaisa: paisa, side: openings[t].side }
    }
    setErrors(e)
    if (Object.keys(e).length) return
    const input: PartyInput = {
      name: name.trim(),
      types: PARTY_TYPES.filter((t) => types.includes(t)),
      phone: phone.trim() || null,
      address: address.trim() || null,
      ntnGst: ntnGst.trim() || null,
      openings: out,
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
          <Field label="Type (tick all that apply)" error={errors.types} className="span-2">
            <div className="check-row">
              {PARTY_TYPES.map((t) => (
                <label key={t} className="check-option" title={TYPE_HINT[t]}>
                  <input type="checkbox" checked={types.includes(t)} onChange={(e) => toggle(t, e.target.checked)} />
                  <span>
                    {PARTY_TYPE_LABEL[t]} <span className="muted small">({TYPE_HINT[t]})</span>
                  </span>
                </label>
              ))}
            </div>
          </Field>
          <Field label="Phone">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
          </Field>
          <Field label="NTN / GST No. (optional)">
            <input value={ntnGst} onChange={(e) => setNtnGst(e.target.value)} maxLength={40} />
          </Field>
          <Field label="Address" className="span-2">
            <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} />
          </Field>
          {accounts.map((t) => (
            <OpeningFields
              key={t}
              label={accounts.length > 1 ? `Opening Balance as ${PARTY_TYPE_LABEL[t]} (Rs)` : 'Opening Balance (Rs)'}
              value={openings[t]}
              error={errors[`opening.${t}`]}
              onChange={(v) => setOpening(t, v)}
            />
          ))}
          <label className="field check">
            <span>Active</span>
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          </label>
        </div>
        {account ? (
          <p className="muted small">
            An Other account is not a trading party (e.g. &quot;Car loan&quot; or &quot;Director&quot;). Record what it owes
            or is owed under Other Entries, and money paid or received under Payments, For: Other. It shows on its own lines
            on the Dashboard and the Balance Sheet.
          </p>
        ) : broker ? (
          <p className="muted small">
            A broker is only a broker. Record what you pay them under Brokers; it counts as brokerage (an expense) on the
            Profit &amp; Loss.
          </p>
        ) : types.includes('investor') ? (
          <p className="muted small">
            Record money received from and paid to an investor, and the profit owed to them, under Investors. Attach the
            purchases they fund on the purchase itself or under Investors.
          </p>
        ) : null}
        {accounts.length > 1 && (
          <p className="muted small">
            This party keeps a separate balance for each type. Reports show each one, or all of them together.
          </p>
        )}
        {formError && <div className="form-error">{formError}</div>}
        <div className="actions">
          {p && hasType(p, 'investor') ? (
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

function OpeningFields(props: {
  label: string
  value: { amount: string; side: Side }
  error?: string
  onChange: (v: Partial<{ amount: string; side: Side }>) => void
}): ReactNode {
  return (
    <>
      <Field label={props.label} error={props.error}>
        <DecimalInput value={props.value.amount} onChange={(amount) => props.onChange({ amount })} />
      </Field>
      <Field label="Opening Side">
        <select value={props.value.side} onChange={(e) => props.onChange({ side: e.target.value as Side })}>
          <option value="Dr">{sideText('Dr')} (party owes us)</option>
          <option value="Cr">{sideText('Cr')} (we owe party)</option>
        </select>
      </Field>
    </>
  )
}
