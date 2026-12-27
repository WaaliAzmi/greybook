import { useEffect, useRef, useState, type ReactNode } from 'react'
import { today } from '@shared/dates'
import { shareOf } from '@shared/calc'
import { formatRs, parseMoney, parsePercent, sideText, toEditText } from '@shared/money'
import {
  PAYMENT_MODES,
  PAYMENT_MODE_LABEL,
  MAX_PERCENT_BP,
  type Party,
  type Payment,
  type PaymentDirection,
  type PaymentInput,
  type PaymentAccount,
  type PaymentMode
} from '@shared/types'
import { BalanceCards, BalanceViewSelect, PartyBalances, useBalanceView } from '../reports/BalanceView'
import { isIsoDate } from '@shared/dates'
import { paidTag, paymentForText } from '../reports/docs'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { okIfLooksSaved, useSaveKey } from '../../hooks/useSaveKey'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Calc, Field, Form } from '../../components/Form'
import { DateInput, DateRange, DecimalInput, IntInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { PartyCombobox } from '../../components/PartyCombobox'
import { PickList } from '../reports/PickList'
import { brokerParties, partySearchText, paymentParties, usePartyRows } from '../reports/partyRows'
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
  { header: 'For', type: 'text', value: (p) => (p.account === 'other' ? 'Other' : 'Cloth') },
  { header: 'Remarks', type: 'text', value: (p) => paymentForText(p) }
]

/**
 * Payments Received / Paid (customers' and suppliers' trade payments), and Brokers (brokerage paid):
 * the parties first; click one to see and filter its payments.
 */
export function PaymentsPage({ direction }: { direction: PaymentDirection }): ReactNode {
  return <PaymentsByParty key={direction} direction={direction} broker={false} />
}

/** Brokers: the brokers and what has been paid to each (brokerage, an expense on the P&L). */
export function BrokersPage(): ReactNode {
  return <PaymentsByParty direction="paid" broker />
}

function PaymentsByParty({ direction, broker }: { direction: PaymentDirection; broker: boolean }): ReactNode {
  const received = direction === 'received'
  const [party, setParty] = useState<{ id: number; name: string } | null>(null)
  const [editing, setEditing] = useState<Payment | 'new' | null>(null)
  // bumped after each save so whichever list is showing loads again
  const [saved, setSaved] = useState(0)

  // investors' payments are recorded under Investors, brokers' under Brokers
  const parties = useLoader(
    () => call('parties.list', { usage: broker ? 'broker' : received ? 'customer' : 'supplier', includeInactive: true }),
    [direction, broker]
  )
  useAltKey('n', () => setEditing('new'))

  const formParties = (parties.data ?? []).filter(
    (p) => p.isActive || (editing !== 'new' && editing !== null && editing.partyId === p.id)
  )
  const title = broker ? 'Brokers' : received ? 'Payments Received' : 'Payments Paid'
  const newButton = (
    <button className="primary" onClick={() => setEditing('new')}>
      New Payment <kbd>Alt+N</kbd>
    </button>
  )

  return (
    <>
      {party ? (
        <PartyPayments
          key={party.id}
          direction={direction}
          broker={broker}
          title={title}
          party={party}
          saved={saved}
          newButton={newButton}
          onBack={() => setParty(null)}
          onEdit={setEditing}
        />
      ) : (
        <PaymentParties direction={direction} broker={broker} title={title} saved={saved} newButton={newButton} onOpen={setParty} />
      )}
      {editing && (
        <PaymentForm
          direction={direction}
          broker={broker}
          payment={editing === 'new' ? null : editing}
          parties={formParties}
          defaultPartyId={party?.id}
          onClose={() => setEditing(null)}
          onSaved={() => setSaved((n) => n + 1)}
        />
      )}
    </>
  )
}

function PaymentParties(props: {
  direction: PaymentDirection
  broker: boolean
  title: string
  saved: number
  newButton: ReactNode
  onOpen: (p: { id: number; name: string }) => void
}): ReactNode {
  const received = props.direction === 'received'
  const [balanceView, setBalanceView] = useBalanceView()
  const view = props.broker ? brokerParties : paymentParties(props.direction, balanceView)
  const list = usePartyRows(view.keep, [props.direction, props.broker, balanceView, props.saved])
  return (
    <PickList
      title={props.title}
      actions={props.newButton}
      rows={list.data}
      loading={list.loading}
      error={list.error}
      columns={view.columns}
      text={partySearchText}
      onOpen={(r) => props.onOpen({ id: r.id, name: r.name })}
      searchPlaceholder="Name or phone"
      emptyText={props.broker ? 'No brokers yet. Add one under Parties (type Broker).' : 'No payments yet. Press Alt+N to add one.'}
      totals={view.totals}
      summary={
        view.balance
          ? (rows) => (
              <BalanceCards
                balances={rows.map(view.balance!)}
                drLabel={`${received ? 'Customers owe us' : 'Suppliers owe us'} (${sideText('Dr')})`}
                crLabel={`${received ? 'We owe customers' : 'We owe suppliers'} (${sideText('Cr')})`}
              />
            )
          : undefined
      }
      extra={
        props.broker ? undefined : (
          <BalanceViewSelect value={balanceView} onChange={setBalanceView} typeLabel={received ? 'As customer' : 'As supplier'} />
        )
      }
    />
  )
}

function PartyPayments(props: {
  direction: PaymentDirection
  broker: boolean
  title: string
  party: { id: number; name: string }
  saved: number
  newButton: ReactNode
  onBack: () => void
  onEdit: (p: Payment) => void
}): ReactNode {
  const { direction } = props
  const { toast, confirm } = useApp()
  // all of the party's payments by default; filters only if wanted
  const filters = useFilters({ from: '', to: '', search: '' })
  const { from, to, search } = filters.applied
  const account: PaymentAccount = props.broker ? 'broker' : 'trade'
  // Payments Received / Paid: For: Cloth (trade) and For: Other
  const list = usePagedList(`payments.${account}.${direction}`, (q) => call('payments.page', q), {
    direction,
    ...(props.broker ? { account } : { accounts: ['trade', 'other'] as PaymentAccount[] }),
    partyId: props.party.id,
    from: from || undefined,
    to: to || undefined,
    search: search.trim() || undefined
  })
  const { reload } = list
  useEffect(() => {
    if (props.saved) reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.saved])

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

  const n = list.data?.total ?? 0
  // every row is this party: no party column
  // every row is this party: no party column; a broker's payments are never against a lot
  const cols = columns.filter(
    (c) => c.header !== 'Party' && (!props.broker || (c.header !== 'Against Lot' && c.header !== '%' && c.header !== 'For'))
  )
  const idx = (h: string): number => cols.findIndex((c) => c.header === h)

  return (
    <div className="page fill">
      <button className="link-button back-link" onClick={props.onBack}>
        ← Back to all {props.broker ? 'brokers' : 'parties'}
      </button>
      <div className="page-head">
        <h1>
          {props.title} · {props.party.name}
        </h1>
        {props.newButton}
      </div>
      <PartyBalances
        partyId={props.party.id}
        account={props.broker ? 'broker' : direction === 'received' ? 'customer' : 'supplier'}
        reloadKey={props.saved}
      />
      <div className="list-toolbar">
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
          <label className="field inline grow">
            <span>Remarks / Ref</span>
            <input value={filters.draft.search} onChange={(e) => filters.setDraft({ search: e.target.value })} placeholder="Search" />
          </label>
        </FiltersButton>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={cols}
        rows={list.rows}
        totals={
          list.data
            ? { [idx('Mode')]: `Total of ${n.toLocaleString('en-PK')} payment${n === 1 ? '' : 's'}`, [idx('Amount')]: list.data.totals.amountPaisa }
            : undefined
        }
        onOpen={props.onEdit}
        onDelete={(p) => void remove(p)}
        loading={list.firstLoad}
        busy={list.loading && !list.firstLoad}
        skeletonRows={Math.min(list.pageSize, 12)}
        emptyText={filters.activeCount ? 'No payments match these filters' : 'No payments with this party yet. Press Alt+N to add one.'}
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
    </div>
  )
}

export function PaymentForm(props: {
  direction: PaymentDirection
  broker: boolean
  payment: Payment | null
  parties: Party[]
  /** a new payment starts with this party (opened from inside that party's list) */
  defaultPartyId?: number
  onClose: () => void
  onSaved: () => void
}): ReactNode {
  const { toast, confirm } = useApp()
  const p = props.payment
  const saveKeys = useSaveKey()
  // For: Cloth (the party's supplier / customer account) or Other (its Other account: not for cloth)
  // a new payment from inside a party that is not a customer (supplier) here, e.g. an Other account, is For: Other
  const notTrade = props.defaultPartyId !== undefined && props.parties.length > 0 && !props.parties.some((x) => x.id === props.defaultPartyId)
  const [account, setAccount] = useState<PaymentAccount>(p?.account ?? (props.broker ? 'broker' : notTrade ? 'other' : 'trade'))
  const other = account === 'other'
  const everyone = useLoader(
    () => (other ? call('parties.list', { includeInactive: true }) : Promise.resolve(null)),
    [other]
  )
  const formParties = other
    ? (everyone.data ?? []).filter((x) => x.isActive || x.id === p?.partyId)
    : props.parties
  const [date, setDate] = useState(p?.date ?? today())
  const [partyId, setPartyId] = useState<number | null>(p?.partyId ?? props.defaultPartyId ?? null)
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
  const lotNo = lot && account === 'trade' ? Number(lot) : null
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
  const showPercent = !!lotNo && lotTotal > 0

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
      account,
      date,
      partyId: partyId!,
      amountPaisa: amountPaisa!,
      mode,
      reference: reference.trim() || null,
      againstLotNo: lotNo,
      percentBp,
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
            { kind: 'payment', direction: input.direction, account: input.account ?? 'trade', partyId: input.partyId, amountPaisa: input.amountPaisa, date: input.date },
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

  const title = `${p ? 'Edit' : 'New'} ${props.broker ? 'Broker Payment' : props.direction === 'received' ? 'Payment Received' : 'Payment Paid'}`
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
          {!props.broker && (
            <Field label="For" className="span-2">
              {p ? (
                <input value={other ? 'Other (not for cloth)' : 'Cloth'} readOnly />
              ) : (
                <select
                  value={account}
                  onChange={(e) => {
                    setAccount(e.target.value as PaymentAccount)
                    setLot('')
                    setPercent('')
                  }}
                >
                  <option value="trade">Cloth ({props.direction === 'received' ? 'from a customer' : 'to a supplier'})</option>
                  <option value="other">Other: not for cloth (settles the party's Other entries)</option>
                </select>
              )}
            </Field>
          )}
          <Field
            label={
              props.broker
                ? 'Paid to (Broker)'
                : other
                  ? props.direction === 'received'
                    ? 'Received from (any party)'
                    : 'Paid to (any party)'
                  : props.direction === 'received'
                    ? 'Received from (Customer)'
                    : 'Paid to (Supplier)'
            }
            error={errors.party}
            className="span-2"
          >
            <PartyCombobox
              parties={formParties}
              value={partyId}
              onChange={setPartyId}
              side={props.broker ? 'broker' : other ? undefined : props.direction === 'received' ? 'customer' : 'supplier'}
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
          {account === 'trade' && (
            <Field label="Against Lot No. (optional)">
              <IntInput value={lot} onChange={setLot} />
            </Field>
          )}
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
