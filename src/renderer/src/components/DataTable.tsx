import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { formatCell, isNumericType, type CellValue, type ColType } from '@shared/report'

export interface DataColumn<T> {
  header: string
  type: ColType
  value: (row: T) => CellValue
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
    <div className="table-wrap">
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
          {props.rows.length === 0 && (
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
              className={focused === r.id ? 'focused' : ''}
              onFocus={() => setFocused(r.id)}
              onDoubleClick={() => props.onOpen?.(r)}
              onKeyDown={(e) => onKey(e, r, idx)}
            >
              {props.columns.map((c, i) => (
                <td key={i} className={isNumericType(c.type) ? 'num' : ''}>
                  {formatCell(c.type, c.value(r))}
                </td>
              ))}
              {(props.onOpen || props.onDelete) && (
                <td className="actions-col">
                  {props.onOpen && (
                    <button className="small" tabIndex={-1} onClick={() => props.onOpen?.(r)}>
                      Edit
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
