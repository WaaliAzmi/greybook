import { useState, type ReactNode } from 'react'
import { accountsOf, hasOtherAccount } from '@shared/ledger'
import { BALANCE_ACCOUNT_LABEL, partyTypesText, type LedgerView as Account, type OutstandingRow } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import { DateRange } from '../../components/inputs'
import { FiltersButton } from '../../components/ListControls'
import { QualityCombobox } from '../../components/QualityCombobox'
import { useFilters } from '../../hooks/usePagedList'
import type { DataColumn } from '../../components/DataTable'
import { partyLedgerDoc } from './docs'
import { ALL_DATES } from './partyRows'
import { PickList } from './PickList'
import { AccountTypeSelect } from './BalanceView'
import { ReportPage } from './ReportPage'

type PartyRow = OutstandingRow & { id: number }

/** One party's opening, debits, credits and balance: of one account, or all of them (null). */
function amounts(r: PartyRow, account: Account): { opening: number; debit: number; credit: number; balance: number } {
  switch (account) {
    case 'supplier':
      return { opening: r.openings.supplier, debit: r.paidPaisa, credit: r.purchasesPaisa, balance: r.balances.supplier }
    case 'customer':
      return { opening: r.openings.customer, debit: r.salesPaisa, credit: r.receivedPaisa, balance: r.balances.customer }
    case 'investor':
      return {
        opening: r.openings.investor,
        debit: r.investorPaidPaisa,
        credit: r.investorReceivedPaisa + r.profitOwedPaisa,
        balance: r.balances.investor
      }
    case 'broker':
      return { opening: 0, debit: r.brokerPaidPaisa, credit: 0, balance: 0 }
    case 'other':
      return {
        opening: 0,
        debit: r.otherTheyOwePaisa + r.otherPaidPaisa,
        credit: r.otherWeOwePaisa + r.otherReceivedPaisa,
        balance: r.balances.other
      }
    default:
      // Debit: sold to them, paid to them, or they owe us (Other entry).
      // Credit: bought from them, received from them, profit owed to them, or we owe them (Other entry).
      return {
        opening: r.openingPaisa,
        debit: r.salesPaisa + r.paidPaisa + r.investorPaidPaisa + r.brokerPaidPaisa + r.otherTheyOwePaisa + r.otherPaidPaisa,
        credit: r.purchasesPaisa + r.receivedPaisa + r.investorReceivedPaisa + r.profitOwedPaisa + r.otherWeOwePaisa + r.otherReceivedPaisa,
        balance: r.balancePaisa
      }
  }
}

function columnsFor(account: Account): DataColumn<PartyRow>[] {
  const of = (r: PartyRow) => amounts(r, account)
  return [
    { header: 'Party', type: 'text', value: (r) => r.name },
    { header: 'Type', type: 'text', value: (r) => partyTypesText(r.types) },
    { header: 'Phone', type: 'text', value: (r) => r.phone },
    { header: 'Opening', type: 'balance', value: (r) => of(r).opening },
    { header: 'Total Debit', type: 'money', value: (r) => of(r).debit },
    { header: 'Total Credit', type: 'money', value: (r) => of(r).credit },
    { header: account ? 'Closing Balance' : 'Closing Balance (all accounts)', type: 'balance', value: (r) => of(r).balance }
  ]
}

/** Party Ledger: every party with its balance; click one to open its ledger. */
export function PartyLedgerPage(): ReactNode {
  const [party, setParty] = useState<{ row: PartyRow; account: Account } | null>(null)
  return party ? (
    <LedgerView key={party.row.id} party={party.row} account={party.account} onBack={() => setParty(null)} />
  ) : (
    <PartyList onOpen={(row, account) => setParty({ row, account })} />
  )
}

function PartyList(props: { onOpen: (r: PartyRow, account: Account) => void }): ReactNode {
  // a type picked: those parties, with that account's figures; All: every party, all accounts together
  const [type, setType] = useState<'' | Exclude<Account, null>>('')
  const account: Account = type || null
  const list = useLoader(
    async () => (await call('reports.outstanding', { asOf: ALL_DATES })).rows.map((r): PartyRow => ({ ...r, id: r.partyId })),
    []
  )
  const sum = (rows: PartyRow[], k: 'debit' | 'credit' | 'balance'): number => rows.reduce((n, r) => n + amounts(r, account)[k], 0)
  return (
    <PickList
      title="Party Ledger"
      tone="ledger"
      rows={list.data}
      loading={list.loading}
      error={list.error}
      columns={columnsFor(account)}
      text={(r) => `${r.name} ${r.phone ?? ''}`}
      onOpen={(r) => props.onOpen(r, account)}
      searchPlaceholder="Name or phone"
      emptyText="No parties yet"
      keep={type ? (r) => (type === 'other' ? hasOtherAccount(r) || r.balances.other !== 0 : r.types.includes(type)) : undefined}
      extra={<AccountTypeSelect value={type} onChange={setType} brokers />}
      totals={(rows) => ({
        0: `Total (${rows.length})`,
        4: sum(rows, 'debit'),
        5: sum(rows, 'credit'),
        6: sum(rows, 'balance')
      })}
    />
  )
}

function LedgerView(props: { party: PartyRow; account: Account; onBack: () => void }): ReactNode {
  const filters = useFilters({ from: '', to: '', qualityId: null as number | null })
  const { from, to, qualityId } = filters.applied
  // the party's accounts: those of its types, Other when it has Other entries or payments, and Broker
  const accounts: Exclude<Account, null>[] = [...accountsOf(props.party), ...(props.party.types.includes('broker') ? ['broker' as const] : [])]
  // one account (as picked on the list, or the party's only one), or all of them together
  const [account, setAccount] = useState<Account>(props.account ?? (accounts.length === 1 ? accounts[0]! : null))
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])

  return (
    <ReportPage
      editable
      title="Party Ledger"
      tone="ledger"
      back={{ label: 'Back to all parties', onClick: props.onBack }}
      deps={[props.party.id, account, from, to, qualityId]}
      build={async () =>
        partyLedgerDoc(
          await call('reports.partyLedger', {
            partyId: props.party.id,
            account: account ?? undefined,
            from: from || undefined,
            to: to || undefined,
            qualityId: qualityId ?? undefined
          })
        )
      }
      filters={
        <>
        {accounts.length > 1 && (
          <label className="field inline">
            <span>Account</span>
            <select value={account ?? ''} onChange={(e) => setAccount((e.target.value || null) as Account)}>
              <option value="">All accounts together</option>
              {accounts.map((t) => (
                <option key={t} value={t}>
                  {t === 'other' ? 'Other account' : t === 'broker' ? 'As broker' : `As ${BALANCE_ACCOUNT_LABEL[t].toLowerCase()}`}
                </option>
              ))}
            </select>
          </label>
        )}
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange
            from={filters.draft.from}
            to={filters.draft.to}
            onChange={(a, b) => filters.setDraft({ from: a, to: b })}
          />
          <label className="field inline grow">
            <span>Quality</span>
            <QualityCombobox
              qualities={qualities.data ?? []}
              value={filters.draft.qualityId}
              onChange={(q) => filters.setDraft({ qualityId: q })}
              allowCreate={false}
              placeholder="All"
            />
          </label>
        </FiltersButton>
        </>
      }
    />
  )
}
