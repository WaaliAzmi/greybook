import { useEffect, useRef, useState, type ReactNode } from 'react'
import { today } from '@shared/dates'
import { shareOf } from '@shared/calc'
import { formatRs, parseMoney, parsePercent, toEditText } from '@shared/money'
import {
  PAYMENT_MODES,
  PAYMENT_MODE_LABEL,
  MAX_PERCENT_BP,
  type Party,
  type Payment,
  type PaymentDirection,
  type PaymentInput,
  type PaymentMode
} from '@shared/types'
import { isIsoDate } from '@shared/dates'
import { paidTag, paymentForText } from '../reports/docs'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Calc, Field, Form } from '../../components/Form'
import { DateInput, DateRange, DecimalInput, IntInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { PartyCombobox } from '../../components/PartyCombobox'
import { FiltersButton, Pager } from '../../components/ListControls'
import { useFilters, usePagedList } from '../../hooks/usePagedList'
import { useAltKey } from '../../hooks/useHotkey'

const columns: DataColumn<Payment>[] = [
  { header: 'Date', type: 'date', value: (p) => p.date },
  { header: 'Party', type: 'text', value: (p) => p.partyName },
  { header: 'Amount', type: 'money', value: (p) => p.amountPaisa },
  { header: 'Mode', type: 'text', value: (p) => PAYMENT_MODE_LABEL[p.mode] },
  { header: 'Reference / Cheque No.', type: 'text', value: (p) => p.reference },
  {
    header: 'Against Lot',
    type: 'int',
    value: (p) => p.againstLotNo,
    tag: (p) => (p.lotPaidInFull && p.againstLotNo !== null ? paidTag(p.direction) : null)
  },
  { header: '%', type: 'percent', value: (p) => p.percentBp },
  { header: 'Remarks', type: 'text', value: (p) => paymentForText(p) }
]

export function PaymentsPage({ direction }: { direction: PaymentDirection }): ReactNode {
  const { toast, confirm } = useApp()
  const received = direction === 'received'
  // all payments from the start by default; filters only if wanted
  const filters = useFilters({ from: '', to: '', partyId: null as number | null, search: '' })
  const { from, to, partyId, search } = filters.applied
  const [editing, setEditing] = useState<Payment | 'new' | null>(null)

  const parties = useLoader(
    // investors take part both ways: capital received from them, returns paid to them
    () => call('parties.list', { usage: received ? 'customer' : 'supplier', includeInvestors: true, includeInactive: true }),
    [direction]
  )
  const list = usePagedList(`payments.${direction}`, (q) => call('payments.page', q), {
    direction,
    from: from || undefined,
    to: to || undefined,
    partyId: partyId ?? undefined,
    search: search.trim() || undefined
  })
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

  const rows = list.rows
  const n = list.data?.total ?? 0
  const formParties = (parties.data ?? []).filter(
    (p) => p.isActive || (editing !== 'new' && editing !== null && editing.partyId === p.id)
  )

  return (
    <div className="page fill">
      <div className="page-head">
        <h1>{received ? 'Payments Received' : 'Payments Paid'}</h1>
        <button className="primary" onClick={() => setEditing('new')}>
          New Payment <kbd>Alt+N</kbd>
        </button>
      </div>
      <div className="list-toolbar">
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
          <label className="field inline grow">
            <span>Party</span>
            <PartyCombobox
              parties={parties.data ?? []}
              value={filters.draft.partyId}
              onChange={(v) => filters.setDraft({ partyId: v })}
              placeholder="All"
              allowClear
            />
          </label>
          <label className="field inline grow">
            <span>Remarks / Ref</span>
            <input value={filters.draft.search} onChange={(e) => filters.setDraft({ search: e.target.value })} placeholder="Search" />
          </label>
        </FiltersButton>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={rows}
        totals={list.data ? { 1: `Total of ${n.toLocaleString('en-PK')} payment${n === 1 ? '' : 's'}`, 2: list.data.totals.amountPaisa } : undefined}
        onOpen={(p) => setEditing(p)}
        onDelete={(p) => void remove(p)}
        loading={list.firstLoad}
        busy={list.loading && !list.firstLoad}
        skeletonRows={Math.min(list.pageSize, 12)}
        emptyText={filters.activeCount ? 'No payments match these filters' : 'No payments yet. Press Alt+N to add one.'}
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
        noun="payments"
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
  const [percent, setPercent] = useState(p?.againstLotNo && p.percentBp ? toEditText(p.percentBp) : '')
  // which of amount / percent the person typed last: the other one follows it
  const [lead, setLead] = useState<'amount' | 'percent'>('amount')
  const [remarks, setRemarks] = useState(p?.remarks ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // the party's total with GST under this lot, and what's already paid / received against it
  const lotNo = lot ? Number(lot) : null
  const lotInfo = useLoader(
    () =>
      partyId && lotNo
        ? call('payments.lotTotal', { partyId, lotNo, direction: props.direction, excludeId: p?.id })
        : Promise.resolve(null),
    [partyId, lotNo, props.direction, p?.id]
  )
  const lotTotal = lotInfo.data?.totalPaisa ?? 0
  const amountFromPercent = (text: string): void => {
    const bp = parsePercent(text)
    if (bp !== null && lotTotal > 0) setAmount(toEditText(shareOf(lotTotal, bp)))
  }
  const percentFromAmount = (text: string): void => {
    const paisa = parseMoney(text)
    setPercent(paisa !== null && paisa > 0 && lotTotal > 0 ? toEditText(Math.round((paisa * 10000) / lotTotal)) : '')
  }
  // a different party or lot: keep whichever was typed and work out the other again
  // (not when an existing payment first opens: its saved amount and percent stay as they are)
  const seenTotal = useRef<number | null>(null)
  useEffect(() => {
    if (!lotInfo.data) return
    const first = seenTotal.current === null
    seenTotal.current = lotInfo.data.totalPaisa
    if (first && p) return
    if (lead === 'percent' && percent) amountFromPercent(percent)
    else if (amount) percentFromAmount(amount)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lotInfo.data])
  const showPercent = !!lotNo && lotTotal > 0 && !p?.againstPaymentId

  const save = async (): Promise<void> => {
    if (busy) return
    const e: Record<string, string> = {}
    if (!isIsoDate(date)) e.date = 'Required'
    if (!partyId) e.party = 'Select a party'
    const amountPaisa = parseMoney(amount)
    if (amountPaisa === null || amountPaisa <= 0) e.amount = 'Must be greater than 0'
    if (mode === 'cheque' && !reference.trim()) e.reference = 'Enter the cheque number'
    const percentBp = showPercent && percent ? parsePercent(percent) : null
    if (showPercent && percent && (percentBp === null || percentBp <= 0)) e.percent = 'Enter a percent above 0'
    else if (percentBp !== null && percentBp > MAX_PERCENT_BP) e.percent = 'Percent cannot exceed 1000'
    setErrors(e)
    if (Object.keys(e).length) return
    const input: PaymentInput = {
      direction: props.direction,
      date,
      partyId: partyId!,
      amountPaisa: amountPaisa!,
      mode,
      reference: reference.trim() || null,
      againstLotNo: lotNo,
      // an investor payment paid against a received one keeps its percent and link (edited on Investors)
      percentBp: p?.againstPaymentId ? p.percentBp : percentBp,
      againstPaymentId: p?.againstPaymentId ?? null,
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
    <Modal title={title} onClose={props.onClose} tone={props.direction === 'received' ? 'sale' : 'purchase'}>
      <Form onSubmit={() => void save()}>
        <div className="grid-form cols-2">
          <Field label="Date" error={errors.date}>
            <DateInput value={date} onChange={setDate} autoFocus />
          </Field>
          <Field label="Amount (Rs)" error={errors.amount}>
            <DecimalInput
              value={amount}
              onChange={(v) => {
                setAmount(v)
                setLead('amount')
                if (showPercent) percentFromAmount(v)
              }}
            />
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
            <IntInput value={lot} onChange={setLot} disabled={!!p?.againstPaymentId} />
          </Field>
          {lotNo && partyId && lotInfo.data ? (
            lotInfo.data.totalPaisa > 0 ? (
              <>
                <Calc
                  label={`Lot ${lotNo} total with GST`}
                  value={
                    formatRs(lotInfo.data.totalPaisa) +
                    (lotInfo.data.paidPaisa
                      ? ` · ${props.direction === 'received' ? 'received' : 'paid'} so far ${formatRs(lotInfo.data.paidPaisa)}`
                      : '')
                  }
                />
                {showPercent && (
                  <Field label="Percent of the lot (%)" error={errors.percent}>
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
              </>
            ) : (
              <Calc
                label={`Lot ${lotNo}`}
                value={`No ${props.direction === 'received' ? 'sales to' : 'purchases from'} this party under this lot`}
              />
            )
          ) : null}
          {p?.againstPayment && (
            <Calc label="For" value={paymentForText({ ...p, remarks: null }) ?? ''} />
          )}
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
          <button type="submit" className={`primary ${busy ? 'busy' : ''}`} disabled={busy}>
            Save
          </button>
        </div>
      </Form>
    </Modal>
  )
}
