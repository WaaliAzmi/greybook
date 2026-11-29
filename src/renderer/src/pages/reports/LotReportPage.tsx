import { useState, type ReactNode } from 'react'
import { call } from '../../api'
import { useLoader } from '../../context'
import { Form } from '../../components/Form'
import { IntInput } from '../../components/inputs'
import { QualityCombobox } from '../../components/QualityCombobox'
import { lotDoc } from './docs'
import { ReportPage } from './ReportPage'

export function LotReportPage(): ReactNode {
  const [text, setText] = useState('')
  const [lot, setLot] = useState<number | null>(null)
  const [qualityId, setQualityId] = useState<number | null>(null)
  const qualities = useLoader(() => call('qualities.list', { includeInactive: true }), [])

  return (
    <ReportPage
      title="Lot Report"
      deps={[lot, qualityId]}
      placeholder="Enter a Lot No. and press Enter."
      build={async () =>
        lot ? lotDoc(await call('reports.lot', { lotNo: lot, qualityId: qualityId ?? undefined })) : null
      }
      filters={
        <>
          <Form onSubmit={() => setLot(text ? Number(text) : null)} className="inline-form">
            <label className="field inline">
              <span>Lot No.</span>
              <IntInput value={text} onChange={setText} autoFocus style={{ width: 120 }} />
            </label>
            <button type="submit" className="primary">
              Search
            </button>
          </Form>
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
        </>
      }
    />
  )
}
