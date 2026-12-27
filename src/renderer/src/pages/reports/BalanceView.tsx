import { useState, type ReactNode } from 'react'
import { formatBalance, formatRs, sideText } from '@shared/money'
import { accountsOf } from '@shared/ledger'
import { BALANCE_ACCOUNT_LABEL, type BalanceAccount } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import { Calc } from '../../components/Form'
import { ALL_DATES, type BalanceView } from './partyRows'

const KEY = 'greybook.balanceView'

/** The balance view chosen last (per type unless "All accounts" was picked), remembered on this computer. */
export function useBalanceView(): [BalanceView, (v: BalanceView) => void] {
  const [view, setView] = useState<BalanceView>(() => {
    try {
      return localStorage.getItem(KEY) === 'combined' ? 'combined' : 'type'
    } catch {
      return 'type'
    }
  })
  return [
    view,
    (v) => {
      setView(v)
      try {
        localStorage.setItem(KEY, v)
      } catch {
        // not remembered; the choice still applies now
      }
    }
  ]
}

/** "Balance: As supplier / All accounts" beside a party list's search box. */
export function BalanceViewSelect(props: { value: BalanceView; onChange: (v: BalanceView) => void; typeLabel: string }): ReactNode {
  return (
    <label className="field inline" title="Parties with more than one type (e.g. Supplier + Investor) have a balance for each">
      <span>Balance</span>
      <select value={props.value} onChange={(e) => props.onChange(e.target.value as BalanceView)}>
        <option value="type">{props.typeLabel}</option>
        <option value="combined">All accounts together</option>
      </select>
    </label>
  )
}

/**
 * "Type: All (all accounts together) / Suppliers / Customers / Investors / (Brokers) / Other account",
 * as on the Party Ledger list and the Outstanding Summary. All: each party's accounts netted.
 */
export function AccountTypeSelect<T extends '' | BalanceAccount | 'broker'>(props: {
  value: T
  onChange: (v: T) => void
  brokers?: boolean
}): ReactNode {
  return (
    <label className="field inline" title="A type shows that account's balance; All shows each party's accounts together (netted)">
      <span>Type</span>
      <select value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        <option value="">All (all accounts together)</option>
        <option value="supplier">Suppliers</option>
        <option value="customer">Customers</option>
        <option value="investor">Investors</option>
        {props.brokers && <option value="broker">Brokers</option>}
        <option value="other">Other account</option>
      </select>
    </label>
  )
}

/** Total Dr (owed to us), total Cr (we owe) and the net of the balances shown. */
export function BalanceCards(props: { balances: number[]; drLabel?: string; crLabel?: string }): ReactNode {
  const dr = props.balances.reduce((n, b) => n + (b > 0 ? b : 0), 0)
  const cr = props.balances.reduce((n, b) => n + (b < 0 ? -b : 0), 0)
  return (
    <div className="summary-strip">
      <Calc label={props.drLabel ?? `Total ${sideText('Dr')} (owed to us)`} value={formatBalance(dr)} />
      <Calc label={props.crLabel ?? `Total ${sideText('Cr')} (we owe)`} value={formatBalance(-cr)} />
      <Calc label="Net balance" value={formatBalance(dr - cr)} strong />
    </div>
  )
}

/**
 * A party's balance at the top of its own page: the account the page is about, then (for a party
 * with more than one type) each other account and all of them together.
 */
export function PartyBalances(props: { partyId: number; account: BalanceAccount | 'broker'; reloadKey?: unknown }): ReactNode {
  const out = useLoader(() => call('reports.outstanding', { asOf: ALL_DATES }), [props.partyId, props.reloadKey])
  const row = out.data?.rows.find((r) => r.partyId === props.partyId)
  if (!row) return null
  if (props.account === 'broker') {
    return (
      <div className="summary-strip">
        <Calc label="Total paid (brokerage)" value={formatRs(row.brokerPaidPaisa)} strong />
      </div>
    )
  }
  const accounts = accountsOf(row)
  const others = accounts.filter((t) => t !== props.account)
  const label = (t: BalanceAccount): string => (t === 'other' ? 'Other account' : `Balance as ${BALANCE_ACCOUNT_LABEL[t].toLowerCase()}`)
  return (
    <div className="summary-strip">
      <Calc label={others.length ? label(props.account) : 'Balance'} value={formatBalance(row.balances[props.account])} strong />
      {others.map((t) => (
        <Calc key={t} label={label(t)} value={formatBalance(row.balances[t])} />
      ))}
      {others.length > 0 && <Calc label="All accounts together" value={formatBalance(row.balancePaisa)} />}
    </div>
  )
}
