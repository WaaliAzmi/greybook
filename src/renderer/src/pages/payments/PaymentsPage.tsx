import { useState, type ReactNode } from 'react'
import { monthStart, today } from '@shared/dates'
import { formatRs, parseMoney, toEditText } from '@shared/money'
import {
  PAYMENT_MODES,
  PAYMENT_MODE_LABEL,
  type Party,
  type Payment,
  type PaymentDirection,
  type PaymentInput,
  type PaymentMode
} from '@shared/types'
import { isIsoDate } from '@shared/dates'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Field, Form } from '../../components/Form'
import { DateRange, DecimalInput, IntInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { PartyCombobox } from '../../components/PartyCombobox'
import { useAltKey } from '../../hooks/useHotkey'

const columns: DataColumn<Payment>[] = [
  { header: 'Date', type: 'date', value: (p) => p.date },
  { header: 'Party', type: 'text', value: (p) => p.partyName },
  { header: 'Amount', type: 'money', value: (p) => p.amountPaisa },
  { header: 'Mode', type: 'text', value: (p) => PAYMENT_MODE_LABEL[p.mode] },
  { header: 'Reference / Cheque No.', type: 'text', value: (p) => p.reference },
  { header: 'Against Lot', type: 'int', value: (p) => p.againstLotNo },
  { header: 'Remarks', type: 'text', value: (p) => p.remarks }
]

export function PaymentsPage({ direction }: { direction: PaymentDirection }): ReactNode {
  const { toast, confirm } = useApp()
  const received = direction === 'received'
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [partyId, setPartyId] = useState<number | null>(null)
  const [editing, setEditing] = useState<Payment | 'new' | null>(null)

  const parties = useLoader(
    // investors take part both ways: capital received from them, returns paid to them
    () => call('parties.list', { usage: received ? 'customer' : 'supplier', includeInvestors: true, includeInactive: true }),
    [direction]
  )
  const list = useLoader(
    () => call('payments.list', { direction, from, to, partyId: partyId ?? undefined }),
    [direction, from, to, partyId]
  )
  useAltKey('n', () => setEditing('new'))

  const remove = async (p: Payment): Promise<void> => {
    const ok = await confirm({
      title: 'Delete payment?',
      message: `${p.partyName} · ${p.date} · ${formatRs(p.amountPaisa)}. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await call('payments.delete', { id: p.id })
      toast('Deleted')
      list.reload()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  const rows = list.data ?? []
  const total = rows.reduce((n, p) => n + p.amountPaisa, 0)
  const formParties = (parties.data ?? []).filter(
    (p) => p.isActive || (editing !== 'new' && editing !== null && editing.partyId === p.id)
  )

  return (
    <div className="page">
      <div className="page-head">
        <h1>{received ? 'Payments Received' : 'Payments Paid'}</h1>
        <button className="primary" onClick={() => setEditing('new')}>
          New Payment <kbd>Alt+N</kbd>
        </button>
      </div>
      <div className="filters">
        <DateRange from={from} to={to} onChange={(a, b) => (setFrom(a), setTo(b))} />
        <label className="field inline grow">
          <span>Party</span>
          <PartyCombobox parties={parties.data ?? []} value={partyId} onChange={setPartyId} placeholder="All" allowClear />
        </label>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={rows}
        totals={{ 1: `${rows.length} payment${rows.length === 1 ? '' : 's'}`, 2: total }}
        onOpen={(p) => setEditing(p)}
        onDelete={(p) => void remove(p)}
        emptyText={list.loading ? 'Loading…' : 'No payments in this period'}
      />
      {editing && (
        <PaymentForm
          direction={direction}
          payment={editing === 'new' ? null : editing}
          parties={formParties}
          onClose={() => setEditing(null)}
          onSaved={list.reload}
        />
      )}
    </div>
  )
}

function PaymentForm(props: {
  direction: PaymentDirection
  payment: Payment | null
  parties: Party[]
  onClose: () => void
  onSaved: () => void
}): ReactNode {
  const { toast } = useApp()
  const p = props.payment
  const [date, setDate] = useState(p?.date ?? today())
  const [partyId, setPartyId] = useState<number | null>(p?.partyId ?? null)
  const [amount, setAmount] = useState(p ? toEditText(p.amountPaisa) : '')
  const [mode, setMode] = useState<PaymentMode>(p?.mode ?? 'cash')
  const [reference, setReference] = useState(p?.reference ?? '')
  const [lot, setLot] = useState(p?.againstLotNo ? String(p.againstLotNo) : '')
  const [remarks, setRemarks] = useState(p?.remarks ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async (): Promise<void> => {
    if (busy) return
    const e: Record<string, string> = {}
    if (!isIsoDate(date)) e.date = 'Required'
    if (!partyId) e.party = 'Select a party'
    const amountPaisa = parseMoney(amount)
    if (amountPaisa === null || amountPaisa <= 0) e.amount = 'Must be greater than 0'
    if (mode === 'cheque' && !reference.trim()) e.reference = 'Enter the cheque number'
    setErrors(e)
    if (Object.keys(e).length) return
    const input: PaymentInput = {
      direction: props.direction,
      date,
      partyId: partyId!,
      amountPaisa: amountPaisa!,
      mode,
      reference: reference.trim() || null,
      againstLotNo: lot ? Number(lot) : null,
      remarks: remarks.trim() || null
    }
    setBusy(true)
    setFormError(null)
    try {
      if (p) await call('payments.update', { ...input, id: p.id })
      else await call('payments.create', input)
      toast(p ? 'Payment updated' : 'Payment saved')
      props.onSaved()
      props.onClose()
    } catch (err) {
      setFormError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const title = `${p ? 'Edit' : 'New'} ${props.direction === 'received' ? 'Payment Received' : 'Payment Paid'}`
  return (
    <Modal title={title} onClose={props.onClose}>
      <Form onSubmit={() => void save()}>
        <div className="grid-form cols-2">
          <Field label="Date" error={errors.date}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
          </Field>
          <Field label="Amount (Rs)" error={errors.amount}>
            <DecimalInput value={amount} onChange={setAmount} />
          </Field>
          <Field
            label={
              props.direction === 'received' ? 'Received from (Customer or Investor)' : 'Paid to (Supplier or Investor)'
            }
            error={errors.party}
            className="span-2"
          >
            <PartyCombobox parties={props.parties} value={partyId} onChange={setPartyId} />
          </Field>
          <Field label="Mode">
            <select value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_MODE_LABEL[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reference / Cheque No." error={errors.reference}>
            <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} />
          </Field>
          <Field label="Against Lot No. (optional)">
            <IntInput value={lot} onChange={setLot} />
          </Field>
          <Field label="Remarks">
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={300} />
          </Field>
        </div>
        {formError && <div className="form-error">{formError}</div>}
        <div className="actions">
          <span className="muted small">Enter = Save · Esc = Close</span>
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
