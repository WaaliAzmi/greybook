import { useEffect, useState, type ReactNode } from 'react'
import type { ReportDoc } from '@shared/report'
import { errorText } from '../../api'
import { ReportToolbar, ReportView } from '../../components/ReportView'
import { Skeleton } from '../../components/ListControls'
import type { RecordRef } from '@shared/types'
import { EditRecord } from './EditRecord'

/**
 * Common report layout: the Filters button on top, Print/Excel/PDF on the right, report below.
 * `build` runs whenever `deps` change; return null when nothing is chosen yet.
 */
export function ReportPage(props: {
  title: string
  filters: ReactNode
  build: () => Promise<ReportDoc | null>
  deps: unknown[]
  placeholder?: string
  /** "Back to all parties" and the like, shown above the title */
  back?: { label: string; onClick: () => void }
  /** red heading for purchases, green for sales, blue for the Party Ledger */
  tone?: 'purchase' | 'sale' | 'ledger'
  /** double-click a row to edit the entry, payment, profit or expense behind it */
  editable?: boolean
}): ReactNode {
  const [doc, setDoc] = useState<ReportDoc | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState<RecordRef | null>(null)
  // bumped after an edit is saved, to build the report again
  const [saved, setSaved] = useState(0)

  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    props
      .build()
      .then((d) => live && setDoc(d))
      .catch((e: unknown) => {
        if (live) {
          setDoc(null)
          setError(errorText(e))
        }
      })
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...props.deps, saved])

  return (
    <div className={`page fill${props.tone ? ` tone-${props.tone}` : ''}`}>
      {props.back && (
        <button className="link-button back-link" onClick={props.back.onClick}>
          ← {props.back.label}
        </button>
      )}
      <div className="page-head">
        <h1>{props.title}</h1>
        <ReportToolbar doc={doc} />
      </div>
      <div className="list-toolbar">{props.filters}</div>
      {error && <div className="form-error">{error}</div>}
      {doc ? (
        <div className={`report-holder${loading ? ' report-busy' : ''}`} aria-busy={loading}>
          <ReportView doc={doc} onEdit={props.editable ? setEditing : undefined} />
        </div>
      ) : (
        !error &&
        (loading ? (
          <div className="card" aria-busy="true">
            <Skeleton lines={10} />
          </div>
        ) : (
          <div className="placeholder muted">{props.placeholder ?? ''}</div>
        ))
      )}
      {editing && <EditRecord target={editing} onClose={() => setEditing(null)} onSaved={() => setSaved((n) => n + 1)} />}
    </div>
  )
}
