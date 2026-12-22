import { useMemo, useState, type ReactNode } from 'react'
import { formatDate } from '@shared/dates'
import type { BillDetail } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp } from '../../context'
import { Modal } from '../../components/Modal'
import { ReportToolbar, ReportView } from '../../components/ReportView'
import { billDoc } from './billDoc'

/** A bill as it prints, with Print / PDF, and Cancel bill. */
export function BillModal(props: { bill: BillDetail; onClose: () => void; onChanged?: (b: BillDetail) => void }): ReactNode {
  const { toast, confirm } = useApp()
  const [bill, setBill] = useState(props.bill)
  const [busy, setBusy] = useState(false)
  const doc = useMemo(() => billDoc(bill), [bill])

  const cancel = async (): Promise<void> => {
    const ok = await confirm({
      title: `Cancel bill ${bill.billNo}?`,
      message: `The bill stays on the list as "Cancelled" and its number is not used again. Its entries are free to go on a new bill.`,
      confirmLabel: 'Cancel bill',
      danger: true
    })
    if (!ok) return
    setBusy(true)
    try {
      const b = await call('bills.cancel', { id: bill.id })
      setBill(b)
      props.onChanged?.(b)
      toast(`Bill ${b.billNo} cancelled`)
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Bill ${bill.billNo} · ${bill.partyName}`} onClose={props.onClose} wide tone={bill.kind}>
      <div className="bill-head">
        {bill.cancelledAt ? (
          <span className="tag tag-cancelled">Cancelled {formatDate(bill.cancelledAt.slice(0, 10))}</span>
        ) : bill.revisedAt ? (
          <span className="tag tag-waiting" title="Its entries changed after the bill was made; it shows them as they are now">
            Revised {formatDate(bill.revisedAt.slice(0, 10))}
          </span>
        ) : null}
        <span className="grow" />
        <ReportToolbar doc={doc} />
        {!bill.cancelledAt && (
          <button className="danger-text" disabled={busy} onClick={() => void cancel()}>
            Cancel bill
          </button>
        )}
      </div>
      <div className="bill-preview">
        <ReportView doc={doc} />
      </div>
    </Modal>
  )
}
