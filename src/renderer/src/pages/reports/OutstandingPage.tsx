import { useState, type ReactNode } from 'react'
import type { BalanceAccount } from '@shared/types'
import { today } from '@shared/dates'
import { call } from '../../api'
import { useLoader } from '../../context'
import { QualityCombobox } from '../../components/QualityCombobox'
import { DateInput } from '../../components/inputs'
import { FiltersButton } from '../../components/ListControls'
import { useFilters } from '../../hooks/usePagedList'
import { outstandingDoc } from './docs'
import { ReportPage } from './ReportPage'
import { AccountTypeSelect } from './BalanceView'

/**
 * Every party's balance as of today: each party's accounts netted into one balance (Type All), or
 * one account (a type). Another date, a quality or hiding zero balances behind Filters.
 */
export function OutstandingPage(): ReactNode {
  const filters = useFilters({ asOf: '', qualityId: null as number | null, hideZero: false })
  const { asOf, qualityId, hideZero } = filters.applied
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])
  const [view, setView] = useState<'' | BalanceAccount>('')
  return (
    <ReportPage
      title="Outstanding Summary"
      deps={[asOf, hideZero, qualityId, view]}
      build={async () =>
        outstandingDoc(await call('reports.outstanding', { asOf: asOf || today(), qualityId: qualityId ?? undefined }), hideZero, view)
      }
      filters={
        <>
        {qualityId === null && <AccountTypeSelect value={view} onChange={setView} />}
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <label className="field inline">
            <span>As of</span>
            <DateInput value={filters.draft.asOf} onChange={(v) => filters.setDraft({ asOf: v })} allowEmpty placeholder="Today" />
          </label>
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
          {/* with a quality only parties billed in it are listed, so this option does not apply */}
          {filters.draft.qualityId === null && (
            <label className="field inline check">
              <span>Hide zero balances</span>
              <input
                type="checkbox"
                checked={filters.draft.hideZero}
                onChange={(e) => filters.setDraft({ hideZero: e.target.checked })}
              />
            </label>
          )}
        </FiltersButton>
        </>
      }
    />
  )
}
