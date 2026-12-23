import { useMemo, useState, type ReactNode } from 'react'
import type { CellValue } from '@shared/report'
import { DataTable, type DataColumn } from '../../components/DataTable'

/**
 * The first view of a report that is about one thing (a party, a lot, an investor):
 * every one of them in a searchable list. Clicking a row opens its report.
 */
export function PickList<T extends { id: number }>(props: {
  title: string
  rows: T[] | null
  loading: boolean
  error: string | null
  columns: DataColumn<T>[]
  /** the text the search box looks in */
  text: (row: T) => string
  onOpen: (row: T) => void
  searchPlaceholder: string
  emptyText: string
  /** more controls beside the search box (e.g. a type filter) */
  extra?: ReactNode
  /** rows the extra controls leave out */
  keep?: (row: T) => boolean
  totals?: (rows: T[]) => Record<number, CellValue>
  /** cards above the list, worked out from the rows shown (e.g. total Dr / Cr) */
  summary?: (rows: T[]) => ReactNode
  intro?: string
  /** buttons on the right of the heading (New Purchase, Whole register…) */
  actions?: ReactNode
  /** red heading for purchases, green for sales */
  tone?: 'purchase' | 'sale' | 'ledger'
}): ReactNode {
  const [search, setSearch] = useState('')
  const { keep, text } = props
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (props.rows ?? []).filter((r) => (!keep || keep(r)) && (!q || text(r).toLowerCase().includes(q)))
  }, [props.rows, search, keep, text])

  return (
    <div className={`page fill${props.tone ? ` tone-${props.tone}` : ''}`}>
      <div className="page-head">
        <h1>{props.title}</h1>
        {props.actions && <div className="head-actions">{props.actions}</div>}
      </div>
      {props.intro && <p className="muted">{props.intro}</p>}
      {props.summary && props.rows && props.summary(shown)}
      <div className="list-toolbar">
        <label className="field inline grow">
          <span>Search</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={props.searchPlaceholder} autoFocus />
        </label>
        {props.extra}
        <span className="muted">{props.rows ? `${shown.length} of ${props.rows.length}` : ''}</span>
      </div>
      {props.error && <div className="form-error">{props.error}</div>}
      <DataTable
        columns={props.columns}
        rows={shown}
        loading={props.loading && !props.rows}
        busy={props.loading && !!props.rows}
        onOpen={props.onOpen}
        openLabel="Open"
        openOnClick
        emptyText={search ? 'Nothing matches the search' : props.emptyText}
        totals={props.totals?.(shown)}
      />
    </div>
  )
}
