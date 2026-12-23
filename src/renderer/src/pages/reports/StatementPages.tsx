import type { ReactNode } from 'react'
import { financialYearStart, monthStart, today } from '@shared/dates'
import type { CashBookKind } from '@shared/types'
import { call } from '../../api'
import { useLoader } from '../../context'
import { Combobox } from '../../components/Combobox'
import { DateInput, DateRange } from '../../components/inputs'
import { FiltersButton } from '../../components/ListControls'
import { useFilters } from '../../hooks/usePagedList'
import { ReportPage } from './ReportPage'
import {
  CASH_BOOK_LABEL,
  balanceSheetDoc,
  cashBookDoc,
  expenseReportDoc,
  gstSummaryDoc,
  profitLossDoc,
  trialBalanceDoc
} from './statementDocs'

/** A period report: this financial year so far unless other dates are picked (both blank = all dates). */
function usePeriod(defaultFrom = financialYearStart()): ReturnType<typeof useFilters<{ from: string; to: string }>> {
  return useFilters({ from: defaultFrom, to: today() })
}

function PeriodFilters(props: { filters: ReturnType<typeof usePeriod>; children?: ReactNode }): ReactNode {
  const f = props.filters
  return (
    <FiltersButton activeCount={f.activeCount} onApply={f.apply} onClear={f.clear}>
      <DateRange from={f.draft.from} to={f.draft.to} onChange={(a, b) => f.setDraft({ from: a, to: b })} />
      {props.children}
    </FiltersButton>
  )
}

export function ProfitLossPage(): ReactNode {
  const filters = usePeriod()
  const { from, to } = filters.applied
  return (
    <ReportPage
      title="Profit & Loss"
      deps={[from, to]}
      build={async () => profitLossDoc(await call('reports.profitLoss', { from: from || undefined, to: to || undefined }))}
      filters={<PeriodFilters filters={filters} />}
    />
  )
}

function AsOfFilters(props: { filters: ReturnType<typeof useFilters<{ asOf: string }>> }): ReactNode {
  const f = props.filters
  return (
    <FiltersButton activeCount={f.activeCount} onApply={f.apply} onClear={f.clear}>
      <label className="field inline">
        <span>As of</span>
        <DateInput value={f.draft.asOf} onChange={(v) => f.setDraft({ asOf: v })} allowEmpty placeholder="Today" />
      </label>
    </FiltersButton>
  )
}

export function BalanceSheetPage(): ReactNode {
  const filters = useFilters({ asOf: '' })
  const { asOf } = filters.applied
  return (
    <ReportPage
      title="Balance Sheet"
      deps={[asOf]}
      build={async () => balanceSheetDoc(await call('reports.balanceSheet', { asOf: asOf || today() }))}
      filters={<AsOfFilters filters={filters} />}
    />
  )
}

export function TrialBalancePage(): ReactNode {
  const filters = useFilters({ asOf: '' })
  const { asOf } = filters.applied
  return (
    <ReportPage
      title="Trial Balance"
      deps={[asOf]}
      build={async () => trialBalanceDoc(await call('reports.trialBalance', { asOf: asOf || today() }))}
      filters={<AsOfFilters filters={filters} />}
    />
  )
}

export function CashBookPage(): ReactNode {
  const filters = useFilters({ from: monthStart(), to: today(), book: 'all' as CashBookKind })
  const { from, to, book } = filters.applied
  return (
    <ReportPage
      title="Cash & Bank Book"
      deps={[from, to, book]}
      build={async () => cashBookDoc(await call('reports.cashBook', { from: from || undefined, to: to || undefined, book }))}
      filters={
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
          <label className="field inline">
            <span>Book</span>
            <select value={filters.draft.book} onChange={(e) => filters.setDraft({ book: e.target.value as CashBookKind })}>
              {(Object.keys(CASH_BOOK_LABEL) as CashBookKind[]).map((k) => (
                <option key={k} value={k}>
                  {CASH_BOOK_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
        </FiltersButton>
      }
    />
  )
}

export function GstSummaryPage(): ReactNode {
  const filters = usePeriod()
  const { from, to } = filters.applied
  return (
    <ReportPage
      title="GST Summary"
      deps={[from, to]}
      build={async () => gstSummaryDoc(await call('reports.gstSummary', { from: from || undefined, to: to || undefined }))}
      filters={<PeriodFilters filters={filters} />}
    />
  )
}

export function ExpenseReportPage(): ReactNode {
  const filters = useFilters({ from: financialYearStart(), to: today(), categoryId: null as number | null })
  const { from, to, categoryId } = filters.applied
  const categories = useLoader(() => call('expenseCategories.list', { includeInactive: true }), [])
  return (
    <ReportPage
      editable
      title="Expense Report"
      deps={[from, to, categoryId]}
      build={async () =>
        expenseReportDoc(
          await call('reports.expenses', { from: from || undefined, to: to || undefined, categoryId: categoryId ?? undefined })
        )
      }
      filters={
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
          <label className="field inline grow">
            <span>Category</span>
            <Combobox
              items={categories.data ?? []}
              value={filters.draft.categoryId}
              onChange={(v) => filters.setDraft({ categoryId: v })}
              allowClear
              placeholder="All"
            />
          </label>
        </FiltersButton>
      }
    />
  )
}
