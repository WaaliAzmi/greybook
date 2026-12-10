import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { shareOf } from '@shared/calc'
import { formatDate, isIsoDate, today } from '@shared/dates'
import { formatRs, parseMoney, parsePercent, toEditText } from '@shared/money'
import {
  MAX_PERCENT_BP,
  PAYMENT_MODES,
  PAYMENT_MODE_LABEL,
  type Party,
  type Payment,
  type PaymentDirection,
  type PaymentInput,
  type PaymentMode
} from '@shared/types'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { Combobox } from '../../components/Combobox'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Field, Form } from '../../components/Form'
import { DateInput, DecimalInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { paymentForText } from '../reports/docs'

const columns: DataColumn<Payment>[] = [
  { header: 'Date', type: 'date', value: (p) => p.date },
  { header: 'Type', type: 'text', value: (p) => (p.direction === 'received' ? 'Received from' : 'Paid to') },
  { header: 'Amount', type: 'money', value: (p) => p.amountPaisa },
  { header: 'Mode / Ref', type: 'text', value: (p) => (p.reference ? `${PAYMENT_MODE_LABEL[p.mode]} / ${p.reference}` : PAYMENT_MODE_LABEL[p.mode]) },
  { header: '%', type: 'percent', value: (p) => p.percentBp },
  { header: 'For', type: 'text', value: (p) => paymentForText(p) }
]

/** "10 Dec 2026 · Rs 500,000.00 · For: Capital for Lot 12": how a received payment is picked and shown. */
const receivedLabel = (p: Payment): string =>
  `${formatDate(p.date)} · ${formatRs(p.amountPaisa)}${p.remarks ? ` · For: ${p.remarks}` : ''}`

/**
 * The investor's payments (in the period shown): money received from them, and paid to them,
 * with a search over the "For" line and the reference. Click one to change it.
 */
export function InvestorPaymentsList(props: {
  investor: Party
  payments: Payment[]
  onChanged: () => void
}): ReactNode {
  const { toast, confirm } = useApp()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Payment | null>(null)
  const q = search.trim().toLowerCase()
  const rows = q
    ? props.payments.filter((p) => `${paymentForText(p) ?? ''} ${p.reference ?? ''}`.toLowerCase().includes(q))
    : props.payments

  const remove = async (p: Payment): Promise<void> => {
    const ok = await confirm({
      title: 'Delete payment?',
      message: `${p.direction === 'received' ? 'Received from' : 'Paid to'} ${props.investor.name} · ${formatDate(p.date)} · ${formatRs(p.amountPaisa)}. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await call('payments.delete', { id: p.id })
      toast('Deleted')
      props.onChanged()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  const sum = (d: PaymentDirection): number => rows.filter((p) => p.direction === d).reduce((n, p) => n + p.amountPaisa, 0)
  return (
    <section className="investor-payments">
      <div className="list-toolbar">
        <h2>Payments</h2>
        <label className="field inline grow">
          <span>Search</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="For / reference" />
        </label>
        <span className="muted small">
          Received {formatRs(sum('received'))} · Paid {formatRs(sum('paid'))}
        </span>
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        onOpen={(p) => setEditing(p)}
        onDelete={(p) => void remove(p)}
        emptyText={q ? 'No payments match the search' : 'No payments in this period'}
      />
      {editing && (
        <InvestorPaymentForm
          investor={props.investor}
          direction={editing.direction}
          payment={editing}
          onClose={() => setEditing(null)}
          onSaved={props.onChanged}
        />
      )}
    </section>
  )
}

/**
 * "Payment received from <investor>" or "Payment paid to <investor>".
 * A payment paid can be against one of the investor's received payments: enter a percent and the
 * amount is worked out from that payment (and the other way round when the amount is typed).
 */
export function InvestorPaymentForm(props: {
  investor: Party
  direction: PaymentDirection
  payment: Payment | null
  onClose: () => void
  onSaved: () => void
}): ReactNode {
  const { toast } = useApp()
  const p = props.payment
  const paid = props.direction === 'paid'
  const [date, setDate] = useState(p?.date ?? today())
  const [amount, setAmount] = useState(p ? toEditText(p.amountPaisa) : '')
  const [mode, setMode] = useState<PaymentMode>(p?.mode ?? 'cash')
  const [reference, setReference] = useState(p?.reference ?? '')
  const [remarks, setRemarks] = useState(p?.remarks ?? '')
  const [againstId, setAgainstId] = useState<number | null>(p?.againstPaymentId ?? null)
  const [percent, setPercent] = useState(p?.againstPaymentId && p.percentBp ? toEditText(p.percentBp) : '')
  const [lead, setLead] = useState<'amount' | 'percent'>(p?.percentBp ? 'percent' : 'amount')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // all of this investor's payments: received ones to pick from, earlier "For" lines to suggest
  const history = useLoader(() => call('payments.list', { partyId: props.investor.id }), [props.investor.id])
  const receivedList = useMemo(
    () =>
      (history.data ?? [])
        .filter((x) => x.direction === 'received')
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id))
        .map((x) => ({ id: x.id, name: receivedLabel(x), payment: x })),
    [history.data]
  )
  const suggestions = useMemo(
    () => [...new Set((history.data ?? []).map((x) => x.remarks).filter((r): r is string => !!r))].sort(),
    [history.data]
  )
  const against = receivedList.find((x) => x.id === againstId)?.payment ?? null
  const base = against?.amountPaisa ?? 0

  const amountFromPercent = (text: string, basePaisa = base): void => {
    const bp = parsePercent(text)
    if (bp !== null && basePaisa > 0) setAmount(toEditText(shareOf(basePaisa, bp)))
  }
  const percentFromAmount = (text: string): void => {
    const paisa = parseMoney(text)
    setPercent(paisa !== null && paisa > 0 && base > 0 ? toEditText(Math.round((paisa * 10000) / base)) : '')
  }
  // a different received payment picked: keep whichever was typed and work out the other
  const seen = useRef(againstId)
  useEffect(() => {
    if (seen.current === againstId || !against) return
    seen.current = againstId
    if (lead === 'percent' && percent) amountFromPercent(percent, against.amountPaisa)
    else if (amount) {
      const paisa = parseMoney(amount)
      if (paisa) setPercent(toEditText(Math.round((paisa * 10000) / against.amountPaisa)))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [againstId, against])

  const save = async (): Promise<void> => {
    if (busy) return
    const e: Record<string, string> = {}
    if (!isIsoDate(date)) e.date = 'Required'
    const amountPaisa = parseMoney(amount)
    if (amountPaisa === null || amountPaisa <= 0) e.amount = 'Must be greater than 0'
    if (mode === 'cheque' && !reference.trim()) e.reference = 'Enter the cheque number'
    const percentBp = paid && againstId && percent ? parsePercent(percent) : null
    if (paid && againstId && percent && (percentBp === null || percentBp <= 0)) e.percent = 'Enter a percent above 0'
    else if (percentBp !== null && percentBp > MAX_PERCENT_BP) e.percent = 'Percent cannot exceed 1000'
    setErrors(e)
    if (Object.keys(e).length) return
    const input: PaymentInput = {
      direction: props.direction,
      date,
      partyId: props.investor.id,
      amountPaisa: amountPaisa!,
      mode,
      reference: reference.trim() || null,
      againstLotNo: null,
      percentBp,
      againstPaymentId: paid ? againstId : null,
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

  const title = `${p ? 'Edit payment' : 'Payment'} ${paid ? 'paid to' : 'received from'} ${props.investor.name}`
  const listId = `for-${props.investor.id}`
  return (
    <Modal title={title} onClose={props.onClose} tone={paid ? 'purchase' : 'sale'}>
      <Form onSubmit={() => void save()}>
        <div className="grid-form cols-2">
          <Field label="Date" error={errors.date}>
            <DateInput value={date} onChange={setDate} autoFocus />
          </Field>
          {paid && (
            <Field label="Against payment received (optional)" className="span-2">
              <Combobox
                items={receivedList}
                value={againstId}
                onChange={(id) => {
                  setAgainstId(id)
                  if (!id) setPercent('')
                }}
                placeholder="Search by date, amount or For"
                allowClear
                noMatchText={(t) => `No payment received from ${props.investor.name} matches "${t}"`}
              />
            </Field>
          )}
          {paid && against && (
            <Field label="Percent of that payment (%)" error={errors.percent}>
              <DecimalInput
                value={percent}
                onChange={(v) => {
                  setPercent(v)
                  setLead('percent')
                  amountFromPercent(v)
                }}
              />
            </Field>
          )}
          <Field label="Amount (Rs)" error={errors.amount} hint={paid && against ? `of ${formatRs(base)} received` : undefined}>
            <DecimalInput
              value={amount}
              onChange={(v) => {
                setAmount(v)
                setLead('amount')
                if (paid && against) percentFromAmount(v)
              }}
            />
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
          <Field label={paid ? 'Paid for' : 'Received for'} className="span-2">
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              maxLength={300}
              list={listId}
              placeholder={paid ? 'e.g. Profit share, Lot 12' : 'e.g. Capital for Lot 12'}
            />
            <datalist id={listId}>
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
        </div>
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
