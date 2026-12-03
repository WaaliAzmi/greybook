import { useState, type ReactNode } from 'react'
import { today } from '@shared/dates'
import { call } from '../../api'
import { useLoader } from '../../context'
import { QualityCombobox } from '../../components/QualityCombobox'
import { DateInput } from '../../components/inputs'
import { outstandingDoc } from './docs'
import { ReportPage } from './ReportPage'

export function OutstandingPage(): ReactNode {
  const [asOf, setAsOf] = useState(today())
  const [hideZero, setHideZero] = useState(true)
  const [qualityId, setQualityId] = useState<number | null>(null)
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])
  return (
    <ReportPage
      title="Outstanding Summary"
      deps={[asOf, hideZero, qualityId]}
      build={async () =>
        asOf
          ? outstandingDoc(await call('reports.outstanding', { asOf, qualityId: qualityId ?? undefined }), hideZero)
          : null
      }
      filters={
        <>
          <label className="field inline">
            <span>As of</span>
            <DateInput value={asOf} onChange={setAsOf} />
          </label>
          <label className="field inline grow">
            <span>Quality</span>
            <QualityCombobox
              qualities={qualities.data ?? []}
              value={qualityId}
              onChange={setQualityId}
              allowCreate={false}
              placeholder="All"
            />
          </label>
          {/* with a quality only parties billed in it are listed, so this option does not apply */}
          {qualityId === null && (
            <label className="field inline check">
              <span>Hide zero balances</span>
              <input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} />
            </label>
          )}
        </>
      }
    />
  )
}
