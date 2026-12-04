import { useEffect, useState, type ReactNode } from 'react'
import type { ReportDoc } from '@shared/report'
import { errorText } from '../../api'
import { ReportToolbar, ReportView } from '../../components/ReportView'
import { Skeleton } from '../../components/ListControls'

/**
 * Common report layout: filters on top, Print/Excel/PDF on the right, report below.
 * `build` runs whenever `deps` change; return null when filters are incomplete.
 */
export function ReportPage(props: {
  title: string
  filters: ReactNode
  build: () => Promise<ReportDoc | null>
  deps: unknown[]
  placeholder?: string
}): ReactNode {
  const [doc, setDoc] = useState<ReportDoc | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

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
  }, props.deps)

  return (
    <div className="page">
      <div className="page-head">
        <h1>{props.title}</h1>
        <ReportToolbar doc={doc} />
      </div>
      <div className="filters">{props.filters}</div>
      {error && <div className="form-error">{error}</div>}
      {doc ? (
        <div className={loading ? 'report-busy' : ''} aria-busy={loading}>
          <ReportView doc={doc} />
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
    </div>
  )
}
