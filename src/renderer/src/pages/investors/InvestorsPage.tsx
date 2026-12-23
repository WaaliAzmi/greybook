import { useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { formatDate, monthStart, today } from '@shared/dates'
import { formatAmount, formatBalance, formatPercent, parsePercent, sideText, toEditText } from '@shared/money'
import { FULL_SHARE_BP, type InvestmentRow, type ReceivedForRow, type TradeEntry } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Calc, Form } from '../../components/Form'
import { DateRange, DecimalInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { PartyCombobox } from '../../components/PartyCombobox'
import { PickList } from '../reports/PickList'
import { investorParties, partySearchText, usePartyRows } from '../reports/partyRows'
import { BalanceCards, BalanceViewSelect, PartyBalances, useBalanceView } from '../reports/BalanceView'
import { InvestorPaymentForm, InvestorPaymentsList, ProfitForm, ReceivedForTable } from './InvestorPayments'
import { EditRecord } from '../reports/EditRecord'

type Row = InvestmentRow & { id: number }

const columns: DataColumn<Row>[] = [
  { header: 'Date', type: 'date', value: (r) => r.date },
  { header: 'Lot No.', type: 'int', value: (r) => r.lotNo, tag: (r) => (r.paidInFull ? 'Paid' : null) },
  { header: 'Supplier', type: 'text', value: (r) => r.supplierName },
  { header: 'Quality', type: 'text', value: (r) => r.qualityName },
  { header: 'Net Meters', type: 'meters', value: (r) => r.netMetersCm },
  { header: 'Purchase Total', type: 'money', value: (r) => r.purchasePaisa },
  { header: 'Share %', type: 'percent', value: (r) => r.shareBp },
  { header: 'Investor Amount', type: 'money', value: (r) => r.amountPaisa },
  { header: 'All Investors %', type: 'percent', value: (r) => r.totalShareBp }
]

/**
 * Investors: every investor first (what they fund, received, profit owed, paid, balance); click one
 * to see the purchases they fund, each payment received from them ("Received for") with the profit
 * owed and what is paid for it, and all their payments and profit owed.
 */
export function InvestorsPage(): ReactNode {
  const [params, setParams] = useSearchParams()
  const investorId = Number(params.get('id')) || null
  const setInvestor = (id: number | null): void => setParams(id ? { id: String(id) } : {}, { replace: true })
  return investorId ? (
    <InvestorView key={investorId} investorId={investorId} onBack={() => setInvestor(null)} />
  ) : (
    <InvestorList onOpen={setInvestor} />
  )
}

function InvestorList(props: { onOpen: (id: number) => void }): ReactNode {
  const [balanceView, setBalanceView] = useBalanceView()
  const view = investorParties(balanceView)
  const list = usePartyRows(view.keep, [balanceView])
  return (
    <PickList
      title="Investors"
      rows={list.data}
      loading={list.loading}
      error={list.error}
      columns={view.columns}
      text={partySearchText}
      onOpen={(r) => props.onOpen(r.id)}
      searchPlaceholder="Name or phone"
      emptyText='No investors yet. Add one under Parties with the type "Investor".'
      totals={view.totals}
      summary={(rows) => (
        <BalanceCards balances={rows.map(view.balance!)} drLabel={`Investors owe us (${sideText('Dr')})`} crLabel={`We owe investors (${sideText('Cr')})`} />
      )}
      extra={<BalanceViewSelect value={balanceView} onChange={setBalanceView} typeLabel="As investor" />}
    />
  )
}

type Dialog =
  | { kind: 'received' }
  | { kind: 'paid'; forRow?: ReceivedForRow }
  | { kind: 'profit'; forRow?: ReceivedForRow }
  | { kind: 'attach' }
  | { kind: 'share'; row: Row }
  /** a purchase or a payment received, in its own form */
  | { kind: 'edit'; target: { kind: 'entry' | 'payment'; id: number } }

function InvestorView(props: { investorId: number; onBack: () => void }): ReactNode {
  const { toast, confirm } = useApp()
  const { investorId } = props
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  // bumped after each change so the balances at the top load again
  const [saved, setSaved] = useState(0)

  const report = useLoader(
    () => call('reports.investor', { investorId, from: from || undefined, to: to || undefined }),
    [investorId, from, to]
  )
  const changed = (): void => {
    report.reload()
    setSaved((n) => n + 1)
  }
  const r = report.data
  const investor = r?.investor ?? null
  const active = !!investor?.isActive
  const rows: Row[] = (r?.purchases ?? []).map((x) => ({ ...x, id: x.entryId }))

  const detach = async (row: Row): Promise<void> => {
    const ok = await confirm({
      title: 'Detach purchase?',
      message: `Remove ${investor?.name ?? 'the investor'}'s ${formatPercent(row.shareBp)}% share of ${
        row.lotNo !== null ? `Lot ${row.lotNo}` : 'the purchase'
      } (${row.supplierName}, ${formatDate(row.date)})? The purchase itself is kept.`,
      confirmLabel: 'Detach',
      danger: true
    })
    if (!ok) return
    try {
      await call('investments.detach', { investorId, entryId: row.entryId })
      toast('Purchase detached')
      changed()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  const sum = (f: (x: Row) => number): number => rows.reduce((n, x) => n + f(x), 0)
  return (
    <div className="page">
      <button className="link-button back-link" onClick={props.onBack}>
        ← Back to all investors
      </button>
      <div className="page-head">
        <h1>Investors · {investor?.name ?? '…'}</h1>
        <span className="head-actions">
          <button onClick={() => setDialog({ kind: 'received' })} disabled={!active}>
            Received from…
          </button>
          <button onClick={() => setDialog({ kind: 'profit' })} disabled={!active}>
            Profit owed…
          </button>
          <button onClick={() => setDialog({ kind: 'paid' })} disabled={!active}>
            Paid to…
          </button>
          <button className="primary" onClick={() => setDialog({ kind: 'attach' })} disabled={!active}>
            Attach purchases
          </button>
        </span>
      </div>
      {/* a party that is also a supplier or customer: its other balances too (the investor balance is below) */}
      {investor && investor.types.length > 1 && <PartyBalances partyId={investorId} account="investor" reloadKey={saved} />}
      <div className="filters">
        <DateRange from={from} to={to} onChange={(a, b) => (setFrom(a), setTo(b))} />
        {!from && <span className="muted small">From blank = from the beginning.</span>}
      </div>
      {report.error && <div className="form-error">{report.error}</div>}
      {r && (
        <div className="summary-strip cols-5">
          <Calc label="Invested in purchases" value={`Rs ${formatAmount(r.investedPaisa)}`} />
          <Calc label="Received" value={`Rs ${formatAmount(r.receivedPaisa)}`} />
          <Calc label="Profit owed" value={`Rs ${formatAmount(r.profitOwedPaisa)}`} />
          <Calc label="Paid" value={`Rs ${formatAmount(r.paidPaisa)}`} />
          <Calc label={`${from || to ? 'Balance at the end' : 'Balance'} (${sideText('Cr')} = we owe them)`} value={formatBalance(r.closingPaisa)} strong />
        </div>
      )}
      {r && (
        <ReceivedForTable
          rows={r.receivedFor}
          active={active}
          onProfit={(row) => setDialog({ kind: 'profit', forRow: row })}
          onPay={(row) => setDialog({ kind: 'paid', forRow: row })}
          onEdit={(row) => setDialog({ kind: 'edit', target: { kind: 'payment', id: row.paymentId } })}
        />
      )}
      <section>
        <h2>Purchases they fund</h2>
        <DataTable
          columns={columns}
          rows={rows}
          totals={{ 2: `${rows.length} purchase${rows.length === 1 ? '' : 's'}`, 4: sum((x) => x.netMetersCm), 5: sum((x) => x.purchasePaisa), 7: sum((x) => x.amountPaisa) }}
          onOpen={(row) => setDialog({ kind: 'share', row })}
          openLabel="Edit share"
          extraAction={{ label: 'Edit purchase', run: (row) => setDialog({ kind: 'edit', target: { kind: 'entry', id: row.entryId } }) }}
          onDelete={(row) => void detach(row)}
          emptyText={report.loading ? 'Loading…' : 'No purchases attached in this period. Use "Attach purchases", or add the investor on a purchase.'}
        />
      </section>
      {r && investor && (
        <InvestorPaymentsList
          investor={investor}
          payments={r.payments}
          profits={r.profits}
          receivedFor={r.receivedFor}
          onChanged={changed}
        />
      )}
      {dialog?.kind === 'attach' && <AttachDialog investorId={investorId} onClose={() => setDialog(null)} onDone={changed} />}
      {dialog?.kind === 'share' && (
        <ShareDialog investorId={investorId} row={dialog.row} onClose={() => setDialog(null)} onDone={changed} />
      )}
      {(dialog?.kind === 'received' || dialog?.kind === 'paid') && investor && r && (
        <InvestorPaymentForm
          investor={investor}
          direction={dialog.kind}
          payment={null}
          receivedFor={r.receivedFor}
          forRow={dialog.kind === 'paid' ? dialog.forRow : undefined}
          onClose={() => setDialog(null)}
          onSaved={changed}
        />
      )}
      {dialog?.kind === 'profit' && investor && r && (
        <ProfitForm
          investor={investor}
          profit={null}
          receivedFor={r.receivedFor}
          forRow={dialog.forRow}
          onClose={() => setDialog(null)}
          onSaved={changed}
        />
      )}
      {dialog?.kind === 'edit' && <EditRecord target={dialog.target} onClose={() => setDialog(null)} onSaved={changed} />}
    </div>
  )
}

/** Change the investor's share of one purchase. */
function ShareDialog(props: { investorId: number; row: Row; onClose: () => void; onDone: () => void }): ReactNode {
  const { toast } = useApp()
  const { row } = props
  const othersBp = row.totalShareBp - row.shareBp
  const [share, setShare] = useState(toEditText(row.shareBp))
  const [error, setError] = useState<string | null>(null)
  const save = async (): Promise<void> => {
    const bp = parsePercent(share)
    if (bp === null || bp <= 0 || bp > FULL_SHARE_BP) return setError('Enter a share % from 0.01 to 100')
    try {
      await call('investments.attach', { investorId: props.investorId, items: [{ entryId: row.entryId, shareBp: bp }] })
      toast('Share updated')
      props.onDone()
      props.onClose()
    } catch (err) {
      setError(errorText(err))
    }
  }
  return (
    <Modal title="Change share" onClose={props.onClose}>
      <Form onSubmit={() => void save()}>
        <p className="muted small">
          {row.lotNo !== null ? `Lot ${row.lotNo}` : 'No Lot No.'} · {row.supplierName} · {formatDate(row.date)} · Rs{' '}
          {formatAmount(row.purchasePaisa)}. Other investors hold {formatPercent(othersBp)}%; up to{' '}
          {formatPercent(FULL_SHARE_BP - othersBp)}% is available.
        </p>
        <label className="field">
          <span>Share %</span>
          <DecimalInput value={share} onChange={setShare} autoFocus />
        </label>
        {error && <div className="form-error">{error}</div>}
        <div className="actions">
          <span className="muted small">Enter = Save · Esc = Close</span>
          <button type="button" onClick={props.onClose}>
            Close
          </button>
          <button type="submit" className="primary">
            Save
          </button>
        </div>
      </Form>
    </Modal>
  )
}

/** Pick purchases to attach to the investor, each with a share %. */
function AttachDialog(props: { investorId: number; onClose: () => void; onDone: () => void }): ReactNode {
  const { toast } = useApp()
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [partyId, setPartyId] = useState<number | null>(null)
  const [unfunded, setUnfunded] = useState(true)
  const [picked, setPicked] = useState<Record<number, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const suppliers = useLoader(() => call('parties.list', { usage: 'supplier', includeInactive: true }), [])
  const list = useLoader(
    () =>
      call('entries.list', {
        kind: 'purchase',
        from: from || undefined,
        to: to || undefined,
        partyId: partyId ?? undefined,
        unfunded: unfunded || undefined
      }),
    [from, to, partyId, unfunded]
  )
  /** share already held by other investors / by this investor */
  const shares = (e: TradeEntry): { others: number; mine: number | null } => {
    const mine = e.investors.find((i) => i.investorId === props.investorId)
    const total = e.investors.reduce((n, i) => n + i.shareBp, 0)
    return { others: total - (mine?.shareBp ?? 0), mine: mine?.shareBp ?? null }
  }
  const entries = list.data ?? []
  const pickedIds = Object.keys(picked).map(Number)
  const toggle = (e: TradeEntry, on: boolean): void =>
    setPicked((p) => {
      const next = { ...p }
      if (on) {
        const s = shares(e)
        next[e.id] = toEditText(s.mine ?? FULL_SHARE_BP - s.others)
      } else delete next[e.id]
      return next
    })
  const allOn = entries.length > 0 && entries.every((e) => picked[e.id] !== undefined)
  const chosenTotal = useMemo(
    () => entries.filter((e) => picked[e.id] !== undefined).reduce((n, e) => n + e.amountIncGstPaisa, 0),
    [entries, picked]
  )

  const attach = async (): Promise<void> => {
    if (busy) return
    const items: { entryId: number; shareBp: number }[] = []
    for (const id of pickedIds) {
      const bp = parsePercent(picked[id] ?? '')
      if (bp === null || bp <= 0 || bp > FULL_SHARE_BP) return setError('Enter each share as a % from 0.01 to 100')
      items.push({ entryId: id, shareBp: bp })
    }
    if (items.length === 0) return setError('Tick at least one purchase')
    setBusy(true)
    setError(null)
    try {
      await call('investments.attach', { investorId: props.investorId, items })
      toast(`${items.length} purchase${items.length === 1 ? '' : 's'} attached`)
      props.onDone()
      props.onClose()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Attach purchases" onClose={props.onClose} wide>
      <Form onSubmit={() => void attach()}>
        <div className="filters">
          <DateRange from={from} to={to} onChange={(a, b) => (setFrom(a), setTo(b))} />
          <label className="field inline grow">
            <span>Supplier</span>
            <PartyCombobox parties={suppliers.data ?? []} value={partyId} onChange={setPartyId} placeholder="All" allowClear />
          </label>
          <label className="field inline check" title="Hide purchases that investors already fund 100%">
            <span>Not fully funded</span>
            <input type="checkbox" checked={unfunded} onChange={(e) => setUnfunded(e.target.checked)} />
          </label>
        </div>
        <div className="table-wrap" style={{ maxHeight: '50vh' }}>
          <table className="grid pick-table">
            <thead>
              <tr>
                <th className="check">
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={allOn}
                    onChange={(ev) => entries.forEach((e) => toggle(e, ev.target.checked))}
                  />
                </th>
                <th>Date</th>
                <th className="num">Lot No.</th>
                <th>Supplier</th>
                <th>Quality</th>
                <th className="num">Net Meters</th>
                <th className="num">Total</th>
                <th className="num">Funded</th>
                <th className="num">Share %</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 && (
                <tr>
                  <td className="empty" colSpan={9}>
                    {list.loading ? 'Loading…' : 'No purchases match'}
                  </td>
                </tr>
              )}
              {entries.map((e) => {
                const s = shares(e)
                const on = picked[e.id] !== undefined
                return (
                  <tr key={e.id}>
                    <td className="check">
                      <input type="checkbox" checked={on} onChange={(ev) => toggle(e, ev.target.checked)} />
                    </td>
                    <td>{formatDate(e.date)}</td>
                    <td className="num">{e.lotNo ?? ''}</td>
                    <td>{e.partyName}</td>
                    <td>{e.qualityName}</td>
                    <td className="num">{formatAmount(e.netMetersCm)}</td>
                    <td className="num">{formatAmount(e.amountIncGstPaisa)}</td>
                    <td className="num" title={e.investors.map((i) => `${i.investorName} ${formatPercent(i.shareBp)}%`).join(', ')}>
                      {formatPercent(s.others + (s.mine ?? 0))}%
                    </td>
                    <td className="num share">
                      {on ? (
                        <DecimalInput
                          aria-label="Share %"
                          value={picked[e.id] ?? ''}
                          onChange={(v) => setPicked((p) => ({ ...p, [e.id]: v }))}
                        />
                      ) : s.mine !== null ? (
                        `${formatPercent(s.mine)}% now`
                      ) : (
                        ''
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="actions">
          <span className="muted small">
            {pickedIds.length} selected · Rs {formatAmount(chosenTotal)} in purchases. Ticking a purchase this investor
            already has changes their share.
          </span>
          <button type="button" onClick={props.onClose}>
            Close
          </button>
          <button type="submit" className={`primary ${busy ? 'busy' : ''}`} disabled={busy || pickedIds.length === 0}>
            Attach
          </button>
        </div>
      </Form>
    </Modal>
  )
}
