import { useState, type ReactNode } from 'react'
import { formatDate, isIsoDate, today } from '@shared/dates'
import { formatAmount, formatMeters } from '@shared/money'
import type { BillDetail, TradeKind } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { Field, Form } from '../../components/Form'
import { DateInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { Skeleton } from '../../components/ListControls'
import { BillModal } from './BillModal'

/**
 * Make a bill for one party: either one Reference (contract) — its rated waves, and later waves
 * join the bill by themselves — or entries without a Reference, ticked by hand.
 */
export function MakeBillModal(props: {
  kind: TradeKind
  party: { id: number; name: string }
  onClose: () => void
  onMade: () => void
}): ReactNode {
  const { toast } = useApp()
  const isSale = props.kind === 'sale'
  const candidates = useLoader(() => call('bills.candidates', { kind: props.kind, partyId: props.party.id }), [])
  // null until the person picks a way: then whichever way has something to bill
  const [mode, setMode] = useState<'reference' | 'pick' | null>(null)
  const [reference, setReference] = useState<string | null>(null)
  const [picked, setPicked] = useState<number[]>([])
  const [date, setDate] = useState(today())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<BillDetail | null>(null)

  const c = candidates.data
  const refs = c?.references ?? []
  const entries = c?.entries ?? []
  const billable = refs.filter((r) => !r.bill && r.entryCount > r.unratedCount)
  const nothingByReference = billable.length === 0
  // one Reference to bill: it is already chosen
  const chosen = reference ?? (billable.length === 1 ? billable[0]!.reference : null)
  const shownMode = mode ?? (nothingByReference && entries.length ? 'pick' : 'reference')

  const toggle = (id: number): void => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const pickedTotal = entries.filter((e) => picked.includes(e.id)).reduce((n, e) => n + e.amountIncGstPaisa, 0)

  const save = async (): Promise<void> => {
    if (busy) return
    if (!isIsoDate(date)) return setError('Enter the bill date')
    if (shownMode === 'reference' && !chosen) return setError('Select a Reference')
    if (shownMode === 'pick' && picked.length === 0) return setError('Tick the entries to bill')
    setBusy(true)
    setError(null)
    try {
      const bill = await call('bills.create', {
        kind: props.kind,
        partyId: props.party.id,
        date,
        ...(shownMode === 'reference' ? { reference: chosen } : { entryIds: picked })
      })
      toast(`Bill ${bill.billNo} made`)
      props.onMade()
      setMade(bill)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  if (made) return <BillModal bill={made} onClose={props.onClose} />

  return (
    <Modal title={`Make bill · ${props.party.name}`} onClose={props.onClose} wide tone={props.kind}>
      <Form onSubmit={() => void save()}>
        {candidates.loading && !c ? (
          <Skeleton lines={6} />
        ) : candidates.error ? (
          <div className="form-error">{candidates.error}</div>
        ) : (
          <>
            <div className="segmented" role="tablist">
              <button type="button" className={shownMode === 'reference' ? 'active' : ''} onClick={() => setMode('reference')}>
                By Reference ({refs.length})
              </button>
              <button type="button" className={shownMode === 'pick' ? 'active' : ''} onClick={() => setMode('pick')}>
                Pick entries without a Reference ({entries.length})
              </button>
            </div>

            {shownMode === 'reference' ? (
              refs.length === 0 ? (
                <p className="muted">No {isSale ? 'sales' : 'purchases'} of {props.party.name} have a Reference.</p>
              ) : (
                <div className="table-wrap pick-table">
                  <table className="grid">
                    <thead>
                      <tr>
                        <th />
                        <th>Reference</th>
                        <th className="num">Entries</th>
                        <th className="num">Total with GST</th>
                        <th>Bill</th>
                      </tr>
                    </thead>
                    <tbody>
                      {refs.map((r) => {
                        const allUnrated = r.entryCount === r.unratedCount
                        const disabled = !!r.bill || allUnrated
                        return (
                          <tr key={r.reference} className={disabled ? 'muted' : 'clickable'} onClick={() => !disabled && setReference(r.reference)}>
                            <td>
                              <input
                                type="radio"
                                name="reference"
                                checked={chosen === r.reference}
                                disabled={disabled}
                                onChange={() => setReference(r.reference)}
                                aria-label={r.reference}
                              />
                            </td>
                            <td>{r.reference}</td>
                            <td className="num">
                              {r.entryCount}
                              {r.unratedCount > 0 && <span className="muted small"> ({r.unratedCount} without rate)</span>}
                            </td>
                            <td className="num">{formatAmount(r.amountIncGstPaisa)}</td>
                            <td>
                              {r.bill ? (
                                <span className="muted small">On {r.bill.billNo}: new waves join it</span>
                              ) : allUnrated ? (
                                <span className="muted small">No rate yet</span>
                              ) : null}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : entries.length === 0 ? (
              <p className="muted">Every rated entry of {props.party.name} without a Reference is already on a bill.</p>
            ) : (
              <div className="table-wrap pick-table">
                <table className="grid">
                  <thead>
                    <tr>
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Tick all"
                          checked={picked.length === entries.length}
                          onChange={(e) => setPicked(e.target.checked ? entries.map((x) => x.id) : [])}
                        />
                      </th>
                      <th>Date</th>
                      <th className="num">Lot No.</th>
                      <th>Quality</th>
                      <th className="num">Net Meters</th>
                      <th className="num">Rate</th>
                      <th className="num">Total with GST</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((e) => (
                      <tr key={e.id} className="clickable" onClick={() => toggle(e.id)}>
                        <td>
                          <input type="checkbox" checked={picked.includes(e.id)} onChange={() => toggle(e.id)} onClick={(x) => x.stopPropagation()} />
                        </td>
                        <td>{formatDate(e.date)}</td>
                        <td className="num">{e.lotNo ?? ''}</td>
                        <td>{e.qualityName}</td>
                        <td className="num">{formatMeters(e.netMetersCm)}</td>
                        <td className="num">{e.ratePaisa === null ? '' : formatAmount(e.ratePaisa)}</td>
                        <td className="num">{formatAmount(e.amountIncGstPaisa)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid-form bill-form">
              <Field label="Bill date">
                <DateInput value={date} onChange={setDate} />
              </Field>
              {shownMode === 'pick' && picked.length > 0 && (
                <div className="field">
                  <span>Ticked</span>
                  <strong>
                    {picked.length} · Rs {formatAmount(pickedTotal)}
                  </strong>
                </div>
              )}
            </div>
          </>
        )}

        {error && <div className="form-error">{error}</div>}
        <div className="actions">
          <span className="muted small">Entries need a rate to be billed. A wave waiting for its original slip is billed with its temporary slip meters.</span>
          <button type="button" onClick={props.onClose}>
            Close
          </button>
          <button type="submit" className={`primary ${busy ? 'busy' : ''}`} disabled={busy || !c}>
            Make bill
          </button>
        </div>
      </Form>
    </Modal>
  )
}
