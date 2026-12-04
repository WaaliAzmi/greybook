import { useState, type ReactNode } from 'react'
import { PAGE_SIZES, type SortDir } from '@shared/types'

/** Page numbers to show around the current page: 1 … 4 5 [6] 7 8 … 20 */
function pageWindow(page: number, last: number): (number | '…')[] {
  const out: (number | '…')[] = []
  const from = Math.max(2, page - 2)
  const to = Math.min(last - 1, page + 2)
  out.push(1)
  if (from > 2) out.push('…')
  for (let p = from; p <= to; p++) out.push(p)
  if (to < last - 1) out.push('…')
  if (last > 1) out.push(last)
  return out
}

/**
 * Below a list: "Showing 26–50 of 494", page buttons, batch size (25 / 50 / 75 / 100) and sort.
 * Every change asks the server for that batch.
 */
export function Pager(props: {
  page: number
  pageSize: number
  total: number
  loading?: boolean
  onPage: (p: number) => void
  onPageSize: (n: number) => void
  /** leave out sort / onSort for lists in a fixed order (reports) */
  sort?: SortDir
  onSort?: (s: SortDir) => void
  /** labels for asc / desc, e.g. ['Oldest first', 'Newest first'] */
  sortLabels?: [string, string]
  /** what is being counted, e.g. "entries" */
  noun?: string
}): ReactNode {
  const last = Math.max(1, Math.ceil(props.total / props.pageSize))
  const first = props.total === 0 ? 0 : (props.page - 1) * props.pageSize + 1
  const end = Math.min(props.total, props.page * props.pageSize)
  const [asc, desc] = props.sortLabels ?? ['Oldest first', 'Newest first']
  const go = (p: number): void => {
    if (p >= 1 && p <= last && p !== props.page) props.onPage(p)
  }
  return (
    <div className="pager" aria-busy={props.loading}>
      <span className="pager-count">
        {props.total === 0 ? `No ${props.noun ?? 'rows'}` : `Showing ${first}–${end} of ${props.total.toLocaleString('en-PK')}`}
      </span>
      {last > 1 && (
        <span className="pager-pages" role="navigation" aria-label="Pages">
          <button className="small" onClick={() => go(1)} disabled={props.page === 1} title="First page">
            «
          </button>
          <button className="small" onClick={() => go(props.page - 1)} disabled={props.page === 1} title="Previous page">
            ‹
          </button>
          {pageWindow(props.page, last).map((p, i) =>
            p === '…' ? (
              <span key={`gap${i}`} className="pager-gap">
                …
              </span>
            ) : (
              <button
                key={p}
                className={`small ${p === props.page ? 'current' : ''}`}
                onClick={() => go(p)}
                aria-current={p === props.page ? 'page' : undefined}
              >
                {p}
              </button>
            )
          )}
          <button className="small" onClick={() => go(props.page + 1)} disabled={props.page === last} title="Next page">
            ›
          </button>
          <button className="small" onClick={() => go(last)} disabled={props.page === last} title="Last page">
            »
          </button>
        </span>
      )}
      <span className="pager-options">
        <label className="field inline">
          <span>Show</span>
          <select value={props.pageSize} onChange={(e) => props.onPageSize(Number(e.target.value))} aria-label="Rows per batch">
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {props.sort && props.onSort && (
          <label className="field inline">
            <span>Sort</span>
            <select value={props.sort} onChange={(e) => props.onSort!(e.target.value as SortDir)} aria-label="Sort order">
              <option value="asc">{asc}</option>
              <option value="desc">{desc}</option>
            </select>
          </label>
        )}
      </span>
    </div>
  )
}

/**
 * The Filters button and its panel. Filters stay hidden until opened; the button shows how many
 * are in effect. The inputs (children) edit a draft that takes effect on Apply (or Enter).
 */
export function FiltersButton(props: {
  activeCount: number
  onApply: () => void
  onClear: () => void
  children: ReactNode
}): ReactNode {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className={`filters-toggle ${props.activeCount ? 'has-active' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        Filters{props.activeCount ? ` (${props.activeCount})` : ''} <span aria-hidden>{open ? '▴' : '▾'}</span>
      </button>
      {props.activeCount > 0 && !open && (
        <button className="link-button" onClick={props.onClear}>
          Clear filters
        </button>
      )}
      {open && (
        <form
          className="filters filters-panel"
          onSubmit={(e) => {
            e.preventDefault()
            props.onApply()
          }}
        >
          {props.children}
          <span className="filters-actions">
            <button type="button" onClick={props.onClear}>
              Clear
            </button>
            <button type="submit" className="primary">
              Apply
            </button>
          </span>
        </form>
      )}
    </>
  )
}

/** Grey placeholder blocks with a gentle shimmer (still when the person prefers reduced motion). */
export function Skeleton({ lines = 6, className = '' }: { lines?: number; className?: string }): ReactNode {
  return (
    <div className={`skeleton-block ${className}`} aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skel skel-line" style={{ width: `${70 + ((i * 37) % 30)}%` }} />
      ))}
    </div>
  )
}

/** Shown while the app starts: the shape of the sidebar and a page, before data arrives. */
export function AppSkeleton(): ReactNode {
  return (
    <div className="shell" aria-busy="true" aria-label="Loading GreyBook">
      <aside className="sidebar skeleton-sidebar">
        <div className="brand">
          <span className="skel skel-dark" style={{ width: 140, height: 26 }} />
        </div>
        <nav>
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i} className="skel skel-dark skel-nav" style={{ width: `${55 + ((i * 23) % 35)}%` }} />
          ))}
        </nav>
      </aside>
      <main className="content">
        <div className="page fill">
          <div className="page-head">
            <span className="skel" style={{ width: 180, height: 26 }} />
            <span className="skel" style={{ width: 150, height: 32 }} />
          </div>
          <div className="table-wrap">
            <TableSkeleton columns={8} rows={12} />
          </div>
        </div>
      </main>
    </div>
  )
}

/** Skeleton table rows while a list's first batch loads. */
export function TableSkeleton({ columns, rows }: { columns: number; rows: number }): ReactNode {
  return (
    <table className="grid skeleton-table" aria-hidden>
      <tbody>
        {Array.from({ length: rows }, (_, r) => (
          <tr key={r}>
            {Array.from({ length: columns }, (_, c) => (
              <td key={c}>
                <span className="skel skel-cell" style={{ width: `${45 + (((r + 1) * (c + 3) * 17) % 50)}%` }} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
