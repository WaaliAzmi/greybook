import { useEffect, useState, type ReactNode } from 'react'
import {
  hasType,
  type EditableRecord,
  type ExpenseCategory,
  type Party,
  type Quality,
  type ReceivedForRow,
  type RecordRef
} from '@shared/types'
import { call, errorText } from '../../api'
import { useApp } from '../../context'
import { TradeEntryForm } from '../trade/TradeEntryForm'
import { PaymentForm } from '../payments/PaymentsPage'
import { ExpenseForm } from '../expenses/ExpensesPage'
import { InvestorPaymentForm, ProfitForm } from '../investors/InvestorPayments'
import { OtherEntryForm } from '../others/OtherEntriesPage'

/** What a form needs besides the record: the lists to pick from. */
type Loaded =
  | { kind: 'entry'; rec: Extract<EditableRecord, { kind: 'entry' }>; parties: Party[]; investors: Party[]; qualities: Quality[] }
  | { kind: 'payment'; rec: Extract<EditableRecord, { kind: 'payment' }>; parties: Party[] }
  | { kind: 'investorPayment'; rec: Extract<EditableRecord, { kind: 'payment' }>; investor: Party; receivedFor: ReceivedForRow[] }
  | { kind: 'profit'; rec: Extract<EditableRecord, { kind: 'profit' }>; investor: Party; receivedFor: ReceivedForRow[] }
  | { kind: 'expense'; rec: Extract<EditableRecord, { kind: 'expense' }>; categories: ExpenseCategory[] }
  | { kind: 'other'; rec: Extract<EditableRecord, { kind: 'other' }>; parties: Party[] }

/** Active ones, plus the one the record already uses (so an old record still shows it). */
const usable = <T extends { id: number; isActive: boolean }>(list: T[], used: (x: T) => boolean): T[] =>
  list.filter((x) => x.isActive || used(x))

async function investorOf(id: number): Promise<{ investor: Party; receivedFor: ReceivedForRow[] }> {
  const [list, receivedFor] = await Promise.all([
    call('parties.list', { usage: 'investor', includeInactive: true }),
    call('investors.receivedFor', { investorId: id })
  ])
  const investor = list.find((p) => p.id === id)
  if (!investor) throw new Error('Investor not found.')
  return { investor, receivedFor }
}

async function load(target: RecordRef): Promise<Loaded> {
  const rec = await call('records.get', target)
  switch (rec.kind) {
    case 'entry': {
      const e = rec.entry
      const [parties, qualities, investors] = await Promise.all([
        call('parties.list', { includeInactive: true }),
        call('qualities.list', { includeInactive: true }),
        e.kind === 'purchase' ? call('parties.list', { usage: 'investor', includeInactive: true }) : Promise.resolve([])
      ])
      return {
        kind: 'entry',
        rec,
        parties: usable(
          parties.filter((p) => !hasType(p, 'broker')),
          (p) => p.id === e.partyId
        ),
        investors: usable(investors, (p) => e.investors.some((i) => i.investorId === p.id)),
        qualities: usable(qualities, (q) => q.id === e.qualityId)
      }
    }
    case 'payment': {
      const p = rec.payment
      if (p.account === 'investor') return { kind: 'investorPayment', rec, ...(await investorOf(p.partyId)) }
      const usage = p.account === 'broker' ? 'broker' : p.account === 'other' ? undefined : p.direction === 'received' ? 'customer' : 'supplier'
      const parties = await call('parties.list', { usage, includeInactive: true })
      return { kind: 'payment', rec, parties: usable(parties, (x) => x.id === p.partyId) }
    }
    case 'profit':
      return { kind: 'profit', rec, ...(await investorOf(rec.profit.investorId)) }
    case 'expense': {
      const categories = await call('expenseCategories.list', { includeInactive: true })
      return { kind: 'expense', rec, categories: usable(categories, (c) => c.id === rec.expense.categoryId) }
    }
    case 'other': {
      const parties = await call('parties.list', { includeInactive: true })
      return { kind: 'other', rec, parties: usable(parties, (x) => x.id === rec.other.partyId) }
    }
  }
}

/**
 * Opens the record behind a report row in its own form (the one its entry page uses).
 * `onSaved` runs after a save, so the report can be built again.
 */
export function EditRecord(props: { target: RecordRef; onClose: () => void; onSaved: () => void }): ReactNode {
  const { toast } = useApp()
  const [data, setData] = useState<Loaded | null>(null)

  useEffect(() => {
    let live = true
    load(props.target)
      .then((d) => live && setData(d))
      .catch((e: unknown) => {
        if (!live) return
        toast(errorText(e), 'error')
        props.onClose()
      })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.target.kind, props.target.id])

  if (!data) return null
  const close = props.onClose
  const saved = props.onSaved
  switch (data.kind) {
    case 'entry':
      return (
        <TradeEntryForm
          kind={data.rec.entry.kind}
          entry={data.rec.entry}
          parties={data.parties}
          investors={data.investors}
          qualities={data.qualities}
          onQualityAdded={(q) => setData({ ...data, qualities: [...data.qualities, q] })}
          onClose={close}
          onSaved={saved}
        />
      )
    case 'payment':
      return (
        <PaymentForm
          direction={data.rec.payment.direction}
          broker={data.rec.payment.account === 'broker'}
          payment={data.rec.payment}
          parties={data.parties}
          onClose={close}
          onSaved={saved}
        />
      )
    case 'investorPayment':
      return (
        <InvestorPaymentForm
          investor={data.investor}
          direction={data.rec.payment.direction}
          payment={data.rec.payment}
          receivedFor={data.receivedFor}
          onClose={close}
          onSaved={saved}
        />
      )
    case 'profit':
      return (
        <ProfitForm investor={data.investor} profit={data.rec.profit} receivedFor={data.receivedFor} onClose={close} onSaved={saved} />
      )
    case 'expense':
      return (
        <ExpenseForm
          expense={data.rec.expense}
          categories={data.categories}
          onCategoryAdded={(c) => setData({ ...data, categories: [...data.categories, c] })}
          onClose={close}
          onSaved={saved}
        />
      )
    case 'other':
      return <OtherEntryForm entry={data.rec.other} parties={data.parties} onClose={close} onSaved={saved} />
  }
}
