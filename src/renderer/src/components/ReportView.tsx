import { useEffect, useState, type ReactNode } from 'react'
import { formatCell, isNumericType, type ReportDoc, type ReportSection } from '@shared/report'
import { PaidTag } from './DataTable'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, type RecordRef } from '@shared/types'
import { Pager } from './ListControls'

/** Batch size for reports on screen, remembered on this computer. Print / Excel / PDF use every row. */
function reportPageSize(): number {
  try {
    const n = Number(localStorage.getItem('greybook.list.report'))
    return (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_PAGE_SIZE
  } catch {
    return DEFAULT_PAGE_SIZE
  }
}
import { errorText } from '../api'
import { useApp } from '../context'
import { getPlatform } from '../platform'

/** `onEdit`: rows that point to a record open it on double-click. */
type OnEdit = ((ref: RecordRef) => void) | undefined

function Section({ s, onEdit }: { s: ReportSection; onEdit?: OnEdit }): ReactNode {
  const [pageSize, setPageSize] = useState(reportPageSize)
  const [page, setPage] = useState(1)
  // a new report (other filters) starts on page 1
  useEffect(() => setPage(1), [s])
  const paged = s.rows.length > PAGE_SIZES[0]
  const last = Math.max(1, Math.ceil(s.rows.length / pageSize))
  const shown = paged ? s.rows.slice((Math.min(page, last) - 1) * pageSize, Math.min(page, last) * pageSize) : s.rows
  return (
    <div className="report-section">
      {s.heading && <h3>{s.heading}</h3>}
      <div className="table-wrap">
        <table className="grid report">
          <thead hidden={s.hideHeader}>
            <tr>
              {s.columns.map((c) => (
                <th key={c.key} className={isNumericType(c.type) ? 'num' : ''}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.rows.length === 0 && (
              <tr>
                <td className="empty" colSpan={s.columns.length}>
                  {s.emptyText ?? 'No records'}
                </td>
              </tr>
            )}
            {shown.map((r, i) => (
              <tr
                key={i}
                className={[r.style ?? '', onEdit && r.ref ? 'editable' : ''].join(' ').trim()}
                onDoubleClick={onEdit && r.ref ? () => onEdit(r.ref!) : undefined}
                title={onEdit && r.ref ? 'Double-click to edit' : undefined}
              >
                {s.columns.map((c) => (
                  <td key={c.key} className={isNumericType(c.type) ? 'num' : ''}>
                    {formatCell(c.type, r.cells[c.key] ?? null)}
                    {r.tags?.[c.key] && <PaidTag text={r.tags[c.key]!} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {s.totals && (
            <tfoot>
              <tr>
                {s.columns.map((c) => (
                  <td key={c.key} className={isNumericType(c.type) ? 'num' : ''}>
                    {formatCell(c.type, s.totals!.cells[c.key] ?? null)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {paged && (
        <Pager
          page={Math.min(page, last)}
          pageSize={pageSize}
          total={s.rows.length}
          onPage={setPage}
          onPageSize={(n) => {
            setPageSize(n)
            setPage(1)
            try {
              localStorage.setItem('greybook.list.report', String(n))
            } catch {
              /* not remembered */
            }
          }}
          noun="rows"
        />
      )}
    </div>
  )
}

/** Renders a ReportDoc on screen exactly as it will print / export. */
export function ReportView({ doc, onEdit }: { doc: ReportDoc; onEdit?: OnEdit }): ReactNode {
  const [a, b, ...rest] = doc.sections
  // one table: it fills the page and scrolls inside, so its heading row stays in view
  const single = doc.sections.length === 1 && !doc.sideBySide
  return (
    <div className={`report-view${single ? ' single' : ''}`}>
      <div className="report-title">
        <h2>{doc.title}</h2>
        {(doc.subtitle ?? []).map((s, i) => (
          <div key={i} className="muted">
            {s}
          </div>
        ))}
      </div>
      {doc.sideBySide && a && b ? (
        <>
          <div className="side-by-side">
            <Section s={a} onEdit={onEdit} />
            <Section s={b} onEdit={onEdit} />
          </div>
          {rest.map((s, i) => (
            <Section key={i} s={s} onEdit={onEdit} />
          ))}
        </>
      ) : (
        doc.sections.map((s, i) => <Section key={i} s={s} onEdit={onEdit} />)
      )}
      {(doc.notes ?? []).map((n, i) => (
        <p key={i} className={n.startsWith('Warning:') ? 'report-warning' : 'muted small'}>
          {n}
        </p>
      ))}
    </div>
  )
}

/** Print / Excel / PDF buttons for a report. */
export function ReportToolbar({ doc }: { doc: ReportDoc | null }): ReactNode {
  const { toast, urduSides } = useApp()
  const [busy, setBusy] = useState(false)

  const run = async (kind: 'print' | 'xlsx' | 'pdf'): Promise<void> => {
    if (!doc) return
    setBusy(true)
    try {
      const platform = getPlatform()
      // print / PDF follow the person's Urdu Dr / Cr choice; Excel keeps Dr / Cr
      const result = await platform.exportReport(kind, kind === 'xlsx' ? doc : { ...doc, urduSides })
      if (result) {
        const path = result.openPath
        toast(
          result.message,
          'ok',
          path && platform.openPath ? { label: 'Open', run: () => void platform.openPath!(path) } : undefined
        )
      }
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="toolbar-group">
      <button disabled={!doc || busy} onClick={() => void run('print')}>
        Print
      </button>
      {!doc?.noExcel && (
        <button disabled={!doc || busy} onClick={() => void run('xlsx')}>
          Excel
        </button>
      )}
      <button disabled={!doc || busy} onClick={() => void run('pdf')}>
        PDF
      </button>
    </div>
  )
}
