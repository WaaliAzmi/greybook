import { useEffect, useState, type ReactNode } from 'react'
import { formatDate, today } from '@shared/dates'
import type { BookCheck, BookCheckItem, BookCheckReport, RecordRef } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp } from '../../context'
import { DateInput } from '../../components/inputs'
import { FiltersButton, Skeleton } from '../../components/ListControls'
import { ReportToolbar } from '../../components/ReportView'
import { useFilters } from '../../hooks/usePagedList'
import { EditRecord } from './EditRecord'
import { checkBooksDoc } from './statementDocs'

const DELETE: Record<'entry' | 'payment' | 'expense' | 'other', (id: number) => Promise<void>> = {
  entry: (id) => call('entries.delete', { id }),
  payment: (id) => call('payments.delete', { id }),
  expense: (id) => call('expenses.delete', { id }),
  other: (id) => call('others.delete', { id })
}

function Items(props: { check: BookCheck; onOpen: (r: RecordRef) => void; onDelete: (item: BookCheckItem) => void }): ReactNode {
  const { check } = props
  const grouped = check.items.some((i) => i.group !== undefined)
  const withRecords = check.items.some((i) => i.ref)
  if (check.items.length === 0) return null
  return (
    <table className="check-items">
      <tbody>
        {check.items.map((item, n) => (
          <tr
            key={n}
            className={grouped && n > 0 && check.items[n - 1].group !== item.group ? 'group-start' : ''}
            onDoubleClick={item.ref ? () => props.onOpen(item.ref!) : undefined}
          >
            {grouped && <td className="check-group">{item.group}</td>}
            <td>{item.text}</td>
            {withRecords && (
              <td className="actions-col">
                {item.ref && (
                  <>
                    <button className="small" onClick={() => props.onOpen(item.ref!)}>
                      Open
                    </button>
                    {item.ref.kind !== 'profit' && (
                      <button className="small danger-text" onClick={() => props.onDelete(item)}>
                        Delete
                      </button>
                    )}
                  </>
                )}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * Check books: possible double entries, and every figure on the reports worked out again from the
 * saved records. Open or delete a record from here; the checks run again after each change.
 */
export function CheckBooksPage(): ReactNode {
  const { toast, confirm } = useApp()
  const filters = useFilters({ asOf: '' })
  const asOf = filters.applied.asOf || today()
  const [report, setReport] = useState<BookCheckReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [run, setRun] = useState(0)
  const [editing, setEditing] = useState<RecordRef | null>(null)

  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    call('reports.checkBooks', { asOf })
      .then((r) => live && setReport(r))
      .catch((e: unknown) => live && setError(errorText(e)))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [asOf, run])

  const again = (): void => setRun((n) => n + 1)
  const remove = async (item: BookCheckItem): Promise<void> => {
    const ref = item.ref
    if (!ref || ref.kind === 'profit') return
    const ok = await confirm({ title: 'Delete this record?', message: item.text, confirmLabel: 'Delete', danger: true })
    if (!ok) return
    try {
      await DELETE[ref.kind](ref.id)
      toast('Deleted')
      again()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const failing = report?.checks.filter((c) => !c.ok).length ?? 0
  return (
    <div className="page">
      <div className="page-head">
        <h1>Check books</h1>
        <ReportToolbar doc={report ? checkBooksDoc(report) : null} />
      </div>
      <div className="list-toolbar">
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <label className="field inline">
            <span>As of</span>
            <DateInput value={filters.draft.asOf} onChange={(v) => filters.setDraft({ asOf: v })} allowEmpty placeholder="Today" />
          </label>
        </FiltersButton>
        <button onClick={again} disabled={loading}>
          Check again
        </button>
      </div>
      {error && <div className="form-error">{error}</div>}
      {!report && loading && (
        <div className="card" aria-busy="true">
          <Skeleton lines={8} />
        </div>
      )}
      {report && (
        <div className={`check-list${loading ? ' report-busy' : ''}`} aria-busy={loading}>
          <div className={`check-banner ${failing ? 'warn' : 'ok'}`}>
            {failing
              ? `${failing} of ${report.checks.length} checks need a look (as of ${formatDate(report.asOf)})`
              : `All ${report.checks.length} checks passed (as of ${formatDate(report.asOf)})`}
          </div>
          {report.checks.map((c) => (
            <section key={c.key} className={`card check-card ${c.ok ? 'ok' : 'warn'}`}>
              <h2>
                <span className="check-mark" aria-hidden>
                  {c.ok ? '✓' : '!'}
                </span>
                {c.title}
              </h2>
              <p>{c.summary}</p>
              <Items check={c} onOpen={setEditing} onDelete={(i) => void remove(i)} />
              {c.notes.length > 0 && (
                <ul className="check-notes muted">
                  {c.notes.map((n, k) => (
                    <li key={k}>{n.text}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
      {editing && <EditRecord target={editing} onClose={() => setEditing(null)} onSaved={again} />}
    </div>
  )
}
