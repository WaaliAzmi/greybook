import { useState, type ReactNode } from 'react'
import { formatDate, isIsoDate, today } from '@shared/dates'
import { formatRs, parseMoney, toEditText } from '@shared/money'
import { PAYMENT_MODE_LABEL, PAYMENT_MODES, isOtherAccount, type OtherEntry, type OtherEntryInput, type OtherKind, type Party, type PaymentMode, type Side } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { Combobox } from '../../components/Combobox'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Calc, Field, Form } from '../../components/Form'
import { DateInput, DateRange, DecimalInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { PartyCombobox } from '../../components/PartyCombobox'
import { FiltersButton, Pager } from '../../components/ListControls'
import { useFilters, usePagedList } from '../../hooks/usePagedList'
import { useAltKey } from '../../hooks/useHotkey'
import { okIfLooksSaved, useSaveKey } from '../../hooks/useSaveKey'

/** "Fixed asset bought", "Fixed asset sold", "Other income", "Other expense" */
export function otherForText(o: Pick<OtherEntry, 'kind' | 'side'>): string {
  if (o.kind === 'asset') return o.side === 'Cr' ? 'Fixed asset bought' : 'Fixed asset sold'
  return o.side === 'Dr' ? 'Other income' : 'Other expense'
}

/** "Demo Traders", "Car loan (Other account)", "No party: paid (cash)" */
export function otherWithText(o: Pick<OtherEntry, 'partyName' | 'partyIsAccount' | 'mode' | 'side'>): string {
  if (o.partyName === null) return `No party: ${o.side === 'Dr' ? 'received' : 'paid'} (${o.mode ? PAYMENT_MODE_LABEL[o.mode].toLowerCase() : '?'})`
  return o.partyIsAccount ? `${o.partyName} (Other account)` : o.partyName
}

const columns: DataColumn<OtherEntry>[] = [
  { header: 'Date', type: 'date', value: (o) => o.date },
  { header: 'Party / account', type: 'text', value: (o) => otherWithText(o) },
  { header: 'They owe us / received', type: 'money', value: (o) => (o.side === 'Dr' ? o.amountPaisa : null) },
  { header: 'We owe them / paid', type: 'money', value: (o) => (o.side === 'Cr' ? o.amountPaisa : null) },
  { header: 'For', type: 'text', value: (o) => otherForText(o) },
  {
    header: 'Description',
    type: 'text',
    value: (o) =>
      o.kind === 'asset' && o.side === 'Dr' && o.asset
        ? `${o.asset.description} (cost ${formatRs(o.asset.costPaisa)})${o.description !== o.asset.description ? ` · ${o.description}` : ''}`
        : o.description + (o.soldById ? ' (sold)' : '')
  }
]

/**
 * Other entries: amounts that are not for cloth, on a party's (or an Other account's) Other
 * account, or with no party, paid or received at once by cash, bank etc. A fixed asset
 * bought (we owe them) goes on the Balance Sheet at cost, and selling it (they owe us) puts the
 * gain or loss on the Profit & Loss; other income (they owe us) and other expenses (we owe them)
 * go on the Profit & Loss. Payments For: Other settle them.
 */
export function OtherEntriesPage(): ReactNode {
  const { toast, confirm } = useApp()
  const [editing, setEditing] = useState<OtherEntry | 'new' | null>(null)
  const parties = useLoader(() => call('parties.list', { includeInactive: true }), [])
  const filters = useFilters({ from: '', to: '', partyId: null as number | null, kind: '' as '' | OtherKind, search: '' })
  const { from, to, partyId, kind, search } = filters.applied
  const list = usePagedList('others', (q) => call('others.page', q), {
    from: from || undefined,
    to: to || undefined,
    partyId: partyId ?? undefined,
    kind: kind || undefined,
    search: search.trim() || undefined
  })
  useAltKey('n', () => setEditing('new'))

  const remove = async (o: OtherEntry): Promise<void> => {
    const ok = await confirm({
      title: 'Delete Other entry?',
      message: `${otherWithText(o)} · ${formatDate(o.date)} · ${o.description} · ${formatRs(o.amountPaisa)}. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await call('others.delete', { id: o.id })
      toast('Deleted')
      list.reload()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  const n = list.data?.total ?? 0
  const all = parties.data ?? []
  const formParties = all.filter((p) => p.isActive || (editing !== 'new' && editing !== null && editing.partyId === p.id))
  return (
    <div className="page fill">
      <div className="page-head">
        <h1>Other Entries</h1>
        <span className="head-actions">
          <button className="primary" onClick={() => setEditing('new')}>
            New Other Entry <kbd>Alt+N</kbd>
          </button>
        </span>
      </div>
      <p className="muted small">
        Amounts that are not for cloth: a fixed asset bought or sold (e.g. a car), other income or other expenses. With a party or an
        Other account (e.g. &quot;Car loan&quot;, added under Parties) they go on its Other account: record the money paid or received
        for them under Payments, For: Other. With no party they are paid or received at once, by cash, bank etc.
      </p>
      <div className="list-toolbar">
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
          <label className="field inline grow">
            <span>Party</span>
            <Combobox items={all} value={filters.draft.partyId} onChange={(v) => filters.setDraft({ partyId: v })} allowClear placeholder="All" />
          </label>
          <label className="field inline">
            <span>For</span>
            <select value={filters.draft.kind} onChange={(e) => filters.setDraft({ kind: e.target.value as '' | OtherKind })}>
              <option value="">All</option>
              <option value="asset">Fixed assets</option>
              <option value="other">Other income / expenses</option>
            </select>
          </label>
          <label className="field inline grow">
            <span>Description</span>
            <input value={filters.draft.search} onChange={(e) => filters.setDraft({ search: e.target.value })} placeholder="Search" />
          </label>
        </FiltersButton>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={list.rows}
        totals={
          list.data
            ? {
                1: `Total of ${n.toLocaleString('en-PK')} ${n === 1 ? 'entry' : 'entries'}`,
                2: list.data.totals.theyOwePaisa,
                3: list.data.totals.weOwePaisa
              }
            : undefined
        }
        onOpen={setEditing}
        onDelete={(o) => void remove(o)}
        loading={list.firstLoad}
        busy={list.loading && !list.firstLoad}
        skeletonRows={Math.min(list.pageSize, 12)}
        emptyText={filters.activeCount ? 'No Other entries match these filters' : 'No Other entries yet. Press Alt+N to add one.'}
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
        <OtherEntryForm
          entry={editing === 'new' ? null : editing}
          parties={formParties}
          onClose={() => setEditing(null)}
          onSaved={list.reload}
        />
      )}
    </div>
  )
}

/** who the entry is with: a party or an Other account (owed), or no one (paid or received at once) */
type With = 'party' | 'account' | 'none'

export function OtherEntryForm(props: { entry: OtherEntry | null; parties: Party[]; onClose: () => void; onSaved: () => void }): ReactNode {
  const { toast, confirm } = useApp()
  const x = props.entry
  const saveKeys = useSaveKey()
  const [date, setDate] = useState(x?.date ?? today())
  const [withWhom, setWithWhom] = useState<With>(!x ? 'party' : x.partyId === null ? 'none' : x.partyIsAccount ? 'account' : 'party')
  const [partyId, setPartyId] = useState<number | null>(x?.partyId ?? null)
  const [mode, setMode] = useState<PaymentMode>(x?.mode ?? 'cash')
  const choices = props.parties.filter((p) => (withWhom === 'account' ? isOtherAccount(p) : !isOtherAccount(p)))
  const pick = (w: With): void => {
    setWithWhom(w)
    // a party stays picked only if it is still one of the choices
    if (w === 'none' || !props.parties.some((p) => p.id === partyId && isOtherAccount(p) === (w === 'account'))) setPartyId(null)
  }
  const [side, setSide] = useState<Side>(x?.side ?? 'Cr')
  const [kind, setKind] = useState<OtherKind>(x?.kind ?? 'asset')
  const [assetId, setAssetId] = useState<number | null>(x?.assetEntryId ?? null)
  const [amount, setAmount] = useState(x ? toEditText(x.amountPaisa) : '')
  const [description, setDescription] = useState(x?.description ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const selling = kind === 'asset' && side === 'Dr'
  const assets = useLoader(() => (selling ? call('others.assets', { saleId: x?.id }) : Promise.resolve([])), [selling, x?.id])
  const assetItems = (assets.data ?? []).map((a) => ({
    id: a.entryId,
    name: `${a.description} · bought ${formatDate(a.date)} ${a.partyName ? `from ${a.partyName}` : 'for cash / bank'} · cost ${formatRs(a.costPaisa)}`
  }))
  const asset = (assets.data ?? []).find((a) => a.entryId === assetId)
  const price = parseMoney(amount)
  const sold = x?.soldById ? true : false

  const save = async (): Promise<void> => {
    if (busy) return
    const e: Record<string, string> = {}
    if (!isIsoDate(date)) e.date = 'Required'
    if (withWhom !== 'none' && !partyId) e.party = withWhom === 'account' ? 'Select an Other account' : 'Select a party'
    const amountPaisa = parseMoney(amount)
    if (amountPaisa === null || amountPaisa <= 0) e.amount = 'Must be greater than 0'
    if (selling && !assetId) e.asset = 'Select the asset sold'
    const text = description.trim() || (selling && asset ? asset.description : '')
    if (!text) e.description = kind === 'asset' ? 'Enter the asset, e.g. Tucson car' : 'Enter what it is for'
    setErrors(e)
    if (Object.keys(e).length) return
    const input: OtherEntryInput = {
      date,
      partyId: withWhom === 'none' ? null : partyId!,
      mode: withWhom === 'none' ? mode : null,
      side,
      kind,
      assetEntryId: selling ? assetId : null,
      amountPaisa: amountPaisa!,
      description: text
    }
    setBusy(true)
    setFormError(null)
    try {
      if (x) await call('others.update', { ...input, id: x.id })
      else {
        // the same new entry sent again after its answer was lost: it was already checked
        const ok =
          saveKeys.sentBefore(input) ||
          (await okIfLooksSaved(
            { kind: 'other', side: input.side, partyId: input.partyId, amountPaisa: input.amountPaisa, date: input.date },
            'Other entry',
            confirm
          ))
        if (!ok) return
        await call('others.create', { ...input, saveKey: saveKeys.keyFor(input) })
        saveKeys.saved()
      }
      toast(x ? 'Other entry updated' : 'Other entry saved')
      props.onSaved()
      props.onClose()
    } catch (err) {
      setFormError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const paidNow = withWhom === 'none'
  const how = PAYMENT_MODE_LABEL[mode].toLowerCase()
  const what = paidNow
    ? kind === 'asset'
      ? side === 'Cr'
        ? `A fixed asset bought and paid for at once (${how}). It shows on the Balance Sheet at cost.`
        : `A fixed asset sold for money received at once (${how}). The price less its cost is a gain or loss on the Profit & Loss.`
      : side === 'Dr'
        ? `Other income received at once (${how}). It shows on the Profit & Loss as other income.`
        : `Other expense paid at once (${how}). It shows on the Profit & Loss as an other expense.`
    : kind === 'asset'
      ? side === 'Cr'
        ? 'A fixed asset bought from the party: we owe them its price. It shows on the Balance Sheet at cost.'
        : 'A fixed asset sold to the party: they owe us its price. The price less its cost is a gain or loss on the Profit & Loss.'
      : side === 'Dr'
        ? 'Other income: the party owes us. It shows on the Profit & Loss as other income.'
        : 'Other expense: we owe the party. It shows on the Profit & Loss as an other expense.'
  return (
    <Modal title={x ? 'Edit Other Entry' : 'New Other Entry'} onClose={props.onClose}>
      <Form onSubmit={() => void save()}>
        <div className="grid-form cols-2">
          <Field label="Date" error={errors.date}>
            <DateInput value={date} onChange={setDate} autoFocus />
          </Field>
          <Field label="Amount (Rs)" error={errors.amount}>
            <DecimalInput value={amount} onChange={setAmount} />
          </Field>
          <Field label="With">
            <select value={withWhom} onChange={(e) => pick(e.target.value as With)}>
              <option value="party">A party (owed)</option>
              <option value="account">An Other account (owed)</option>
              <option value="none">No party: paid or received at once</option>
            </select>
          </Field>
          {paidNow ? (
            <Field label="Mode">
              <select value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_MODE_LABEL[m]}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label={withWhom === 'account' ? 'Other account' : 'Party'} error={errors.party}>
              <PartyCombobox parties={choices} value={partyId} onChange={setPartyId} />
            </Field>
          )}
          <Field label={paidNow ? 'Money' : 'Who owes'}>
            <select value={side} onChange={(e) => setSide(e.target.value as Side)} disabled={sold}>
              <option value="Cr">{paidNow ? 'Paid out (Cr)' : 'We owe them (Cr)'}</option>
              <option value="Dr">{paidNow ? 'Received (Dr)' : 'They owe us (Dr)'}</option>
            </select>
          </Field>
          <Field label="For">
            <select value={kind} onChange={(e) => setKind(e.target.value as OtherKind)} disabled={sold}>
              <option value="asset">{side === 'Cr' ? 'Fixed asset bought' : 'Fixed asset sold'}</option>
              <option value="other">{side === 'Dr' ? 'Other income' : 'Other expense'}</option>
            </select>
          </Field>
          {selling && (
            <Field label="Asset sold" error={errors.asset} className="span-2">
              <Combobox
                items={assetItems}
                value={assetId}
                onChange={setAssetId}
                placeholder={assets.loading ? 'Loading…' : assetItems.length ? 'Select the asset' : 'No fixed assets held'}
              />
            </Field>
          )}
          {selling && asset && price !== null && price > 0 && (
            <Calc
              label={price >= asset.costPaisa ? 'Gain on sale' : 'Loss on sale'}
              value={`${formatRs(Math.abs(price - asset.costPaisa))} (price ${formatRs(price)} − cost ${formatRs(asset.costPaisa)})`}
            />
          )}
          <Field label={kind === 'asset' && side === 'Cr' ? 'Asset' : 'Description'} error={errors.description} className="span-2">
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              placeholder={
                kind === 'asset' ? (side === 'Cr' ? 'e.g. Tucson car' : 'Optional: the asset’s name is used') : 'e.g. Commission, Rent received'
              }
            />
          </Field>
        </div>
        <p className="muted small">{what}</p>
        {withWhom === 'account' && !choices.length && (
          <p className="muted small">No Other accounts yet: add one under Parties with Type: Other account (e.g. &quot;Car loan&quot;).</p>
        )}
        {sold && <p className="muted small">This asset has been sold, so it stays a fixed asset bought.</p>}
        {formError && <div className="form-error">{formError}</div>}
        <div className="actions">
          <span className="muted small">Enter = Save · Esc = Close</span>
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
