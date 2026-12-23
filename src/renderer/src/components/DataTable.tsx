import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { formatCell, isNumericType, type CellValue, type ColType } from '@shared/report'

export interface DataColumn<T> {
  header: string
  type: ColType
  value: (row: T) => CellValue
  /** a short label shown beside the value, e.g. "Paid" beside a Lot No. */
  tag?: (row: T) => string | null
}

const TAG_STYLE: Record<string, { cls: string; title?: string }> = {
  Paid: { cls: 'paid', title: 'Paid in full' },
  Received: { cls: 'received', title: 'Received in full' },
  Waiting: { cls: 'waiting', title: 'Waiting for the original slip' },
  Revised: { cls: 'waiting', title: 'Its entries changed after the bill was made' },
  Cancelled: { cls: 'cancelled' }
}

/**
 * A short label beside a value: "Paid" / "Received" beside a Lot No. (paid or received in full),
 * "Waiting" beside the days of a wave without its original slip, a bill number, and so on.
 */
export function PaidTag({ text }: { text: string }): ReactNode {
  const style = TAG_STYLE[text] ?? { cls: 'bill' }
  return (
    <span className={`tag tag-${style.cls}`} title={style.title}>
      {text}
    </span>
  )
}

/**
 * List screen table. One line per row. Rows are focusable:
 * ↑/↓ to move, Enter to edit, Delete to delete.
 */
export function DataTable<T extends { id: number }>(props: {
  columns: DataColumn<T>[]
  rows: T[]
  totals?: Record<number, CellValue>
  onOpen?: (row: T) => void
  onDelete?: (row: T) => void
  emptyText?: string
  /** the first batch is loading: show skeleton rows instead of "No records" */
  loading?: boolean
  /** a newer batch is loading while these rows still show: thin progress bar */
  busy?: boolean
  /** how many skeleton rows (default 10) */
  skeletonRows?: number
  /** text of the open button (default "Edit") */
  openLabel?: string
  /** one more button before the open button (e.g. "Edit purchase") */
  extraAction?: { label: string; run: (row: T) => void }
  /** a single click opens the row (lists you pick from), not only a double click */
  openOnClick?: boolean
}): ReactNode {
  const [focused, setFocused] = useState<number | null>(null)

  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, row: T, idx: number): void => {
    if (e.key === 'Enter' && props.onOpen) {
      e.preventDefault()
      props.onOpen(row)
    } else if (e.key === 'Delete' && props.onDelete) {
      e.preventDefault()
      props.onDelete(row)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = e.currentTarget.parentElement?.children[idx + (e.key === 'ArrowDown' ? 1 : -1)] as HTMLElement | undefined
      next?.focus()
    }
  }

  return (
    <div className={`table-wrap ${props.busy ? 'busy' : ''}`} aria-busy={props.busy || props.loading}>
      <table className="grid">
        <thead>
          <tr>
            {props.columns.map((c, i) => (
              <th key={i} className={isNumericType(c.type) ? 'num' : ''}>
                {c.header}
              </th>
            ))}
            {(props.onOpen || props.onDelete) && <th className="actions-col" />}
          </tr>
        </thead>
        <tbody>
          {props.rows.length === 0 && props.loading &&
            Array.from({ length: props.skeletonRows ?? 10 }, (_, r) => (
              <tr key={`skel${r}`} aria-hidden>
                {props.columns.map((c, i) => (
                  <td key={i} className={isNumericType(c.type) ? 'num' : ''}>
                    <span className="skel skel-cell" style={{ width: `${45 + (((r + 1) * (i + 3) * 17) % 50)}%` }} />
                  </td>
                ))}
                {(props.onOpen || props.onDelete) && <td />}
              </tr>
            ))}
          {props.rows.length === 0 && !props.loading && (
            <tr>
              <td className="empty" colSpan={props.columns.length + 1}>
                {props.emptyText ?? 'No records'}
              </td>
            </tr>
          )}
          {props.rows.map((r, idx) => (
            <tr
              key={r.id}
              tabIndex={0}
              onFocus={() => setFocused(r.id)}
              className={`${focused === r.id ? 'focused' : ''} ${props.openOnClick ? 'clickable' : ''}`}
              onClick={props.openOnClick ? () => props.onOpen?.(r) : undefined}
              onDoubleClick={props.openOnClick ? undefined : () => props.onOpen?.(r)}
              onKeyDown={(e) => onKey(e, r, idx)}
            >
              {props.columns.map((c, i) => {
                const tag = c.tag?.(r)
                return (
                  <td key={i} className={isNumericType(c.type) ? 'num' : ''}>
                    {formatCell(c.type, c.value(r))}
                    {tag && <PaidTag text={tag} />}
                  </td>
                )
              })}
              {(props.onOpen || props.onDelete) && (
                <td className="actions-col">
                  {props.extraAction && (
                    <button className="small" tabIndex={-1} onClick={(e) => (e.stopPropagation(), props.extraAction!.run(r))}>
                      {props.extraAction.label}
                    </button>
                  )}
                  {props.onOpen && (
                    <button className="small" tabIndex={-1} onClick={(e) => (e.stopPropagation(), props.onOpen?.(r))}>
                      {props.openLabel ?? 'Edit'}
                    </button>
                  )}
                  {props.onDelete && (
                    <button className="small danger-text" tabIndex={-1} onClick={() => props.onDelete?.(r)}>
                      Delete
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
        {props.totals && props.rows.length > 0 && (
          <tfoot>
            <tr>
              {props.columns.map((c, i) => (
                <td key={i} className={isNumericType(c.type) ? 'num' : ''}>
                  {i in props.totals! ? formatCell(c.type, props.totals![i] ?? null) : ''}
                </td>
              ))}
              {(props.onOpen || props.onDelete) && <td />}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
