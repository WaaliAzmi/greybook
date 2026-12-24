import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { shareOf } from '@shared/calc'
import { formatDate, isIsoDate, today } from '@shared/dates'
import { formatAmount, formatPercent, formatRs, parseMoney, parsePercent, sideText, toEditText } from '@shared/money'
import {
  MAX_PERCENT_BP,
  PAYMENT_MODES,
  PAYMENT_MODE_LABEL,
  type InvestorProfit,
  type InvestorProfitInput,
  type Party,
  type Payment,
  type PaymentDirection,
  type PaymentInput,
  type PaymentMode,
  type ReceivedForRef,
  type ReceivedForRow
} from '@shared/types'
import { call, errorText } from '../../api'
import { useApp } from '../../context'
import { okIfLooksSaved, useSaveKey } from '../../hooks/useSaveKey'
import { Combobox } from '../../components/Combobox'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Calc, Field, Form } from '../../components/Form'
import { DateInput, DecimalInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'

/** How a "Received for" is picked: what it was for, when, and what is left to pay on it. */
const receivedForLabel = (r: ReceivedForRow): string =>
  `${r.remarks ?? 'No "Received for" note'} · ${formatDate(r.date)} · ${formatRs(r.receivedPaisa)} · left ${formatRs(r.leftPaisa)}`

/** "For: Capital for Lot 12 (10 Dec 2026) · note" */
function forText(against: ReceivedForRef | null, remarks: string | null): string | null {
  if (!against) return remarks
  const f = `For: ${against.remarks ?? 'received'} (${formatDate(against.date)}, ${formatRs(against.amountPaisa)})`
  return remarks ? `${f} · ${remarks}` : f
}

/* ---------- Received for ---------- */

/**
 * Every payment received from the investor ("Received for"), with the profit owed on it, what has
 * been paid for it and what is left. Each row can take a profit owed or a payment.
 */
export function ReceivedForTable(props: {
  rows: ReceivedForRow[]
  active: boolean
  onProfit: (r: ReceivedForRow) => void
  onPay: (r: ReceivedForRow) => void
  /** open the payment received, to change it */
  onEdit: (r: ReceivedForRow) => void
}): ReactNode {
  const sum = (f: (r: ReceivedForRow) => number): number => props.rows.reduce((n, r) => n + f(r), 0)
  return (
    <section>
      <h2>Received for</h2>
      <p className="muted small">
        Each payment received from the investor, the profit owed to them on it, and what has been paid for it. Left to pay
        = received + profit owed − paid. All dates.
      </p>
      <div className="table-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>Date</th>
              <th>Received for</th>
              <th className="num">Received</th>
              <th className="num">Profit Owed</th>
              <th className="num">Paid</th>
              <th className="num">Left to Pay</th>
              <th className="actions-col" />
            </tr>
          </thead>
          <tbody>
            {props.rows.length === 0 && (
              <tr>
                <td className="empty" colSpan={7}>
                  No payments received from this investor yet
                </td>
              </tr>
            )}
            {props.rows.map((r) => (
              <tr key={r.paymentId} className="editable" onDoubleClick={() => props.onEdit(r)} title="Double-click to edit the payment received">
                <td>{formatDate(r.date)}</td>
                <td>{r.remarks ?? <span className="muted">(no note)</span>}</td>
                <td className="num">{formatAmount(r.receivedPaisa)}</td>
                <td className="num">{r.profitOwedPaisa ? formatAmount(r.profitOwedPaisa) : ''}</td>
                <td className="num">{r.paidPaisa ? formatAmount(r.paidPaisa) : ''}</td>
                <td className="num strong">{formatAmount(r.leftPaisa)}</td>
                <td className="actions-col">
                  <button className="small" onClick={() => props.onEdit(r)}>
                    Edit
                  </button>{' '}
                  <button className="small" onClick={() => props.onProfit(r)} disabled={!props.active}>
                    Profit owed
                  </button>{' '}
                  <button className="small" onClick={() => props.onPay(r)} disabled={!props.active}>
                    Pay
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          {props.rows.length > 0 && (
            <tfoot>
              <tr>
                <td />
                <td>Total ({props.rows.length})</td>
                <td className="num">{formatAmount(sum((r) => r.receivedPaisa))}</td>
                <td className="num">{formatAmount(sum((r) => r.profitOwedPaisa))}</td>
                <td className="num">{formatAmount(sum((r) => r.paidPaisa))}</td>
                <td className="num">{formatAmount(sum((r) => r.leftPaisa))}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  )
}

/* ---------- payments and profit owed ---------- */

type Line =
  | { id: number; kind: 'payment'; date: string; payment: Payment }
  | { id: number; kind: 'profit'; date: string; profit: InvestorProfit }

const lineColumns: DataColumn<Line>[] = [
  { header: 'Date', type: 'date', value: (l) => l.date },
  {
    header: 'Type',
    type: 'text',
    value: (l) => (l.kind === 'profit' ? 'Profit owed' : l.payment.direction === 'received' ? 'Received from' : 'Paid to')
  },
  { header: 'Amount', type: 'money', value: (l) => (l.kind === 'profit' ? l.profit.amountPaisa : l.payment.amountPaisa) },
  {
    header: 'Mode / Ref',
    type: 'text',
    value: (l) =>
      l.kind === 'profit'
        ? null
        : l.payment.reference
          ? `${PAYMENT_MODE_LABEL[l.payment.mode]} / ${l.payment.reference}`
          : PAYMENT_MODE_LABEL[l.payment.mode]
  },
  { header: '%', type: 'percent', value: (l) => (l.kind === 'profit' ? l.profit.percentBp : l.payment.percentBp) },
  {
    header: 'For',
    type: 'text',
    value: (l) =>
      l.kind === 'profit'
        ? forText(l.profit.againstPayment, l.profit.remarks)
        : l.payment.direction === 'received'
          ? l.payment.remarks
          : forText(l.payment.againstPayment, l.payment.remarks)
  }
]

/**
 * The investor's payments and profit owed (in the period shown), newest first, with a search over
 * the "For" line and the reference. Click one to change it.
 */
export function InvestorPaymentsList(props: {
  investor: Party
  payments: Payment[]
  profits: InvestorProfit[]
  receivedFor: ReceivedForRow[]
  onChanged: () => void
}): ReactNode {
  const { toast, confirm } = useApp()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Line | null>(null)
  const lines = useMemo(
    () =>
      [
        ...props.payments.map((p): Line => ({ id: p.id, kind: 'payment', date: p.date, payment: p })),
        // negative ids: a profit and a payment never share a row key
        ...props.profits.map((x): Line => ({ id: -x.id, kind: 'profit', date: x.date, profit: x }))
      ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id)),
    [props.payments, props.profits]
  )
  const q = search.trim().toLowerCase()
  const rows = q
    ? lines.filter((l) => {
        const ref = l.kind === 'payment' ? (l.payment.reference ?? '') : ''
        return `${lineColumns[5]!.value(l) ?? ''} ${ref}`.toLowerCase().includes(q)
      })
    : lines

  const remove = async (l: Line): Promise<void> => {
    const what =
      l.kind === 'profit'
        ? `Profit owed to ${props.investor.name} · ${formatDate(l.date)} · ${formatRs(l.profit.amountPaisa)}`
        : `${l.payment.direction === 'received' ? 'Received from' : 'Paid to'} ${props.investor.name} · ${formatDate(l.date)} · ${formatRs(l.payment.amountPaisa)}`
    const ok = await confirm({
      title: l.kind === 'profit' ? 'Delete profit owed?' : 'Delete payment?',
      message: `${what}. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      if (l.kind === 'profit') await call('profits.delete', { id: l.profit.id })
      else await call('payments.delete', { id: l.payment.id })
      toast('Deleted')
      props.onChanged()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  const total = (f: (l: Line) => boolean): number =>
    rows.filter(f).reduce((n, l) => n + (l.kind === 'profit' ? l.profit.amountPaisa : l.payment.amountPaisa), 0)
  return (
    <section className="investor-payments">
      <div className="list-toolbar">
        <h2>Payments &amp; profit owed</h2>
        <label className="field inline grow">
          <span>Search</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="For / reference" />
        </label>
        <span className="muted small">
          Received {formatRs(total((l) => l.kind === 'payment' && l.payment.direction === 'received'))} · Profit owed{' '}
          {formatRs(total((l) => l.kind === 'profit'))} · Paid{' '}
          {formatRs(total((l) => l.kind === 'payment' && l.payment.direction === 'paid'))}
        </span>
      </div>
      <DataTable
        columns={lineColumns}
        rows={rows}
        onOpen={(l) => setEditing(l)}
        onDelete={(l) => void remove(l)}
        emptyText={q ? 'Nothing matches the search' : 'No payments or profit owed in this period'}
      />
      {editing?.kind === 'payment' && (
        <InvestorPaymentForm
          investor={props.investor}
          direction={editing.payment.direction}
          payment={editing.payment}
          receivedFor={props.receivedFor}
          onClose={() => setEditing(null)}
          onSaved={props.onChanged}
        />
      )}
      {editing?.kind === 'profit' && (
        <ProfitForm
          investor={props.investor}
          profit={editing.profit}
          receivedFor={props.receivedFor}
          onClose={() => setEditing(null)}
          onSaved={props.onChanged}
        />
      )}
    </section>
  )
}

/* ---------- amount or percent of a "Received for" ---------- */

/**
 * The amount and the optional percent of the picked "Received for": typing one works out the
 * other; picking another "Received for" keeps whichever was typed last.
 */
function useAmountPercent(initial: { amountPaisa?: number; percentBp?: number | null }, base: number) {
  const [amount, setAmount] = useState(initial.amountPaisa ? toEditText(initial.amountPaisa) : '')
  const [percent, setPercent] = useState(initial.percentBp ? toEditText(initial.percentBp) : '')
  const [lead, setLead] = useState<'amount' | 'percent'>(initial.percentBp ? 'percent' : 'amount')
  const typeAmount = (v: string): void => {
    setAmount(v)
    setLead('amount')
    const paisa = parseMoney(v)
    if (base > 0) setPercent(paisa !== null && paisa > 0 ? toEditText(Math.round((paisa * 10000) / base)) : '')
  }
  const typePercent = (v: string): void => {
    setPercent(v)
    setLead('percent')
    const bp = parsePercent(v)
    if (bp !== null && base > 0) setAmount(toEditText(shareOf(base, bp)))
  }
  const seen = useRef(base)
  useEffect(() => {
    if (seen.current === base) return
    seen.current = base
    if (base <= 0) return setPercent('')
    if (lead === 'percent' && percent) {
      const bp = parsePercent(percent)
      if (bp !== null) setAmount(toEditText(shareOf(base, bp)))
    } else if (amount) {
      const paisa = parseMoney(amount)
      setPercent(paisa ? toEditText(Math.round((paisa * 10000) / base)) : '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base])
  return { amount, percent, setAmount, typeAmount, typePercent }
}

function ReceivedForPicker(props: {
  investor: Party
  rows: ReceivedForRow[]
  value: number | null
  onChange: (id: number | null) => void
  label: string
  autoFocus?: boolean
}): ReactNode {
  const items = useMemo(() => props.rows.map((r) => ({ id: r.paymentId, name: receivedForLabel(r) })), [props.rows])
  return (
    <Field label={props.label} className="span-2">
      <Combobox
        items={items}
        value={props.value}
        onChange={props.onChange}
        placeholder="Search by what it was for, date or amount"
        allowClear
        autoFocus={props.autoFocus}
        noMatchText={(t) => `No payment received from ${props.investor.name} matches "${t}"`}
      />
    </Field>
  )
}

/* ---------- payment form ---------- */

/**
 * "Payment received from <investor>" (with what it is for), or "Payment paid to <investor>"
 * (optionally for one of the "Received for"s: capital back and/or profit; a percent of it works out
 * the amount).
 */
export function InvestorPaymentForm(props: {
  investor: Party
  direction: PaymentDirection
  payment: Payment | null
  receivedFor: ReceivedForRow[]
  /** a new payment for this "Received for" (from its Pay button): starts with what is left to pay */
  forRow?: ReceivedForRow
  onClose: () => void
  onSaved: () => void
}): ReactNode {
  const { toast, confirm } = useApp()
  const p = props.payment
  const saveKeys = useSaveKey()
  const paid = props.direction === 'paid'
  const [date, setDate] = useState(p?.date ?? today())
  const [mode, setMode] = useState<PaymentMode>(p?.mode ?? 'cash')
  const [reference, setReference] = useState(p?.reference ?? '')
  const [remarks, setRemarks] = useState(p?.remarks ?? '')
  const [againstId, setAgainstId] = useState<number | null>(p?.againstPaymentId ?? props.forRow?.paymentId ?? null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const against = props.receivedFor.find((r) => r.paymentId === againstId) ?? null
  const ap = useAmountPercent(
    { amountPaisa: p?.amountPaisa ?? (props.forRow && props.forRow.leftPaisa > 0 ? props.forRow.leftPaisa : undefined), percentBp: p?.percentBp },
    against?.receivedPaisa ?? 0
  )
  // what is left on that "Received for" before this payment (an edited payment is already counted in it)
  const leftBefore = against ? against.leftPaisa + (p && p.againstPaymentId === against.paymentId ? p.amountPaisa : 0) : 0
  const suggestions = useMemo(
    () => [...new Set(props.receivedFor.map((r) => r.remarks).filter((r): r is string => !!r))].sort(),
    [props.receivedFor]
  )

  const save = async (): Promise<void> => {
    if (busy) return
    const e: Record<string, string> = {}
    if (!isIsoDate(date)) e.date = 'Required'
    const amountPaisa = parseMoney(ap.amount)
    if (amountPaisa === null || amountPaisa <= 0) e.amount = 'Must be greater than 0'
    if (mode === 'cheque' && !reference.trim()) e.reference = 'Enter the cheque number'
    const percentBp = paid && against && ap.percent ? parsePercent(ap.percent) : null
    if (paid && against && ap.percent && (percentBp === null || percentBp <= 0)) e.percent = 'Enter a percent above 0'
    else if (percentBp !== null && percentBp > MAX_PERCENT_BP) e.percent = 'Percent cannot exceed 1000'
    setErrors(e)
    if (Object.keys(e).length) return
    const input: PaymentInput = {
      direction: props.direction,
      account: 'investor',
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
      else {
        // the same new payment sent again after its answer was lost: it was already checked
        const ok =
          saveKeys.sentBefore(input) ||
          (await okIfLooksSaved(
            { kind: 'payment', direction: input.direction, account: 'investor', partyId: input.partyId, amountPaisa: input.amountPaisa, date: input.date },
            'payment',
            confirm
          ))
        if (!ok) return
        await call('payments.create', { ...input, saveKey: saveKeys.keyFor(input) })
        saveKeys.saved()
      }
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
            <ReceivedForPicker
              investor={props.investor}
              rows={props.receivedFor}
              value={againstId}
              onChange={setAgainstId}
              label="Paid for (optional: which payment received)"
            />
          )}
          {paid && against && (
            <>
              <Calc label="Left to pay on it" value={formatRs(leftBefore)} />
              <Field label="Percent of the amount received (%)" error={errors.percent}>
                <DecimalInput value={ap.percent} onChange={ap.typePercent} />
              </Field>
            </>
          )}
          <Field label="Amount (Rs)" error={errors.amount}>
            <DecimalInput value={ap.amount} onChange={ap.typeAmount} />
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
          <Field label={paid ? 'Remarks (optional)' : 'Received for'} className="span-2">
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              maxLength={300}
              list={paid ? undefined : listId}
              placeholder={paid ? 'e.g. Capital back and profit' : 'e.g. Capital for Lot 12'}
            />
            {!paid && (
              <datalist id={listId}>
                {suggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            )}
          </Field>
        </div>
        {paid && !against && (
          <p className="muted small">Not linked to a payment received: it still counts in the investor's balance.</p>
        )}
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

/* ---------- profit owed form ---------- */

/** Profit owed to the investor: an amount, or a percent of one of the "Received for"s. */
export function ProfitForm(props: {
  investor: Party
  profit: InvestorProfit | null
  receivedFor: ReceivedForRow[]
  /** a new profit on this "Received for" (from its Profit owed button) */
  forRow?: ReceivedForRow
  onClose: () => void
  onSaved: () => void
}): ReactNode {
  const { toast } = useApp()
  const x = props.profit
  const [date, setDate] = useState(x?.date ?? today())
  const [againstId, setAgainstId] = useState<number | null>(x?.againstPaymentId ?? props.forRow?.paymentId ?? null)
  const [remarks, setRemarks] = useState(x?.remarks ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const against = props.receivedFor.find((r) => r.paymentId === againstId) ?? null
  const ap = useAmountPercent({ amountPaisa: x?.amountPaisa, percentBp: x?.percentBp }, against?.receivedPaisa ?? 0)

  const save = async (): Promise<void> => {
    if (busy) return
    const e: Record<string, string> = {}
    if (!isIsoDate(date)) e.date = 'Required'
    const amountPaisa = parseMoney(ap.amount)
    if (amountPaisa === null || amountPaisa <= 0) e.amount = 'Must be greater than 0'
    const percentBp = against && ap.percent ? parsePercent(ap.percent) : null
    if (against && ap.percent && (percentBp === null || percentBp <= 0)) e.percent = 'Enter a percent above 0'
    else if (percentBp !== null && percentBp > MAX_PERCENT_BP) e.percent = 'Percent cannot exceed 1000'
    setErrors(e)
    if (Object.keys(e).length) return
    const input: InvestorProfitInput = {
      date,
      investorId: props.investor.id,
      amountPaisa: amountPaisa!,
      percentBp,
      againstPaymentId: againstId,
      remarks: remarks.trim() || null
    }
    setBusy(true)
    setFormError(null)
    try {
      if (x) await call('profits.update', { ...input, id: x.id })
      else await call('profits.create', input)
      toast(x ? 'Profit owed updated' : 'Profit owed saved')
      props.onSaved()
      props.onClose()
    } catch (err) {
      setFormError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`${x ? 'Edit profit' : 'Profit'} owed to ${props.investor.name}`} onClose={props.onClose}>
      <Form onSubmit={() => void save()}>
        <div className="grid-form cols-2">
          <Field label="Date" error={errors.date}>
            <DateInput value={date} onChange={setDate} autoFocus />
          </Field>
          <ReceivedForPicker
            investor={props.investor}
            rows={props.receivedFor}
            value={againstId}
            onChange={setAgainstId}
            label="On (optional: which payment received)"
          />
          {against && (
            <Field label="Percent of the amount received (%)" error={errors.percent} hint={`of ${formatRs(against.receivedPaisa)}`}>
              <DecimalInput value={ap.percent} onChange={ap.typePercent} />
            </Field>
          )}
          <Field label="Profit owed (Rs)" error={errors.amount}>
            <DecimalInput value={ap.amount} onChange={ap.typeAmount} />
          </Field>
          <Field label="Remarks (optional)" className="span-2">
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={300} placeholder="e.g. Profit on Lot 12" />
          </Field>
        </div>
        <p className="muted small">
          Profit owed adds to what you owe the investor ({sideText('Cr')}) and counts as an expense ("Investors' profit") on the Profit
          &amp; Loss. Record what you pay them with "Pay".
          {against && against.profitOwedPaisa > 0 && !x
            ? ` Already owed on this one: ${formatRs(against.profitOwedPaisa)} (${formatPercent(Math.round((against.profitOwedPaisa * 10000) / against.receivedPaisa))}%).`
            : ''}
        </p>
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
