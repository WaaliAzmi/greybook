import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { calculateTrade, shareOf } from '@shared/calc'
import { daysBetween, formatDate, today } from '@shared/dates'
import { partyNamedIn } from '@shared/partyMatch'
import { sameQualityKey } from '@shared/statements'
import { baseGstRate, effectiveGstRate } from '@shared/gst'
import {
  formatAmount,
  formatMeters,
  formatPercent,
  parseMeters,
  parseMoney,
  parsePercent,
  toEditText
} from '@shared/money'
import { FULL_SHARE_BP, PARTY_TYPE_LABEL, PARTY_TYPES, partyTypesText, type Party, type Quality, type TradeEntry, type TradeEntryInput, type TradeKind } from '@shared/types'
import { QualityCombobox } from '../../components/QualityCombobox'
import { isIsoDate } from '@shared/dates'
import { call, errorText } from '../../api'
import { useApp } from '../../context'
import { okIfLooksSaved, useSaveKey } from '../../hooks/useSaveKey'
import { Calc, Field, Form } from '../../components/Form'
import { DateInput, DecimalInput, IntInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { PartyCombobox } from '../../components/PartyCombobox'

interface InvestorRowState {
  investorId: number | null
  /** share % text */
  share: string
}

interface FormState {
  /** contract no.; several qualities and waves can share one */
  reference: string
  tempSlipDate: string
  originalSlipDate: string
  lotNo: string
  po: string
  partyId: number | null
  qualityId: number | null
  meters: string
  lShort: string
  rejection: string
  rate: string
  gstApplicable: boolean
  /** true = this entry uses its own GST rate (gstPct) instead of the base rate */
  gstOverride: boolean
  /** override rate text; only used when gstOverride is on */
  gstPct: string
  remarks: string
  /** sales: the purchase its cloth came from; null = matched automatically */
  stockFromId: number | null
  investors: InvestorRowState[]
}

type Errors = Partial<Record<keyof FormState, string>>

const fromEntry = (e: TradeEntry): FormState => ({
  reference: e.reference ?? '',
  tempSlipDate: e.tempSlipDate ?? '',
  originalSlipDate: e.originalSlipDate ?? '',
  lotNo: e.lotNo === null ? '' : String(e.lotNo),
  po: e.po ?? '',
  partyId: e.partyId,
  qualityId: e.qualityId,
  meters: toEditText(e.metersCm),
  lShort: toEditText(e.lShortCm),
  rejection: toEditText(e.rejectionCm),
  rate: e.ratePaisa === null ? '' : toEditText(e.ratePaisa),
  gstApplicable: e.gstApplicable,
  gstOverride: false,
  gstPct: '',
  remarks: e.remarks ?? '',
  stockFromId: e.stockFromEntryId,
  investors: e.investors.map((i) => ({ investorId: i.investorId, share: toEditText(i.shareBp) }))
})

const blank = (keep?: Partial<FormState>): FormState => ({
  reference: '',
  tempSlipDate: today(),
  originalSlipDate: '',
  lotNo: '',
  po: '',
  partyId: null,
  qualityId: null,
  meters: '',
  lShort: '0',
  rejection: '0',
  rate: '',
  gstApplicable: false,
  gstOverride: false,
  gstPct: '',
  remarks: '',
  stockFromId: null,
  investors: [],
  ...keep
})

/** Blank optional decimals count as 0. */
const optDec = (s: string): number | null => (s.trim() === '' ? 0 : parseMeters(s))

export function TradeEntryForm(props: {
  kind: TradeKind
  entry: TradeEntry | null
  parties: Party[]
  /** purchases: investors that can be added (active ones, plus any already on this entry) */
  investors: Party[]
  qualities: Quality[]
  onQualityAdded: (q: Quality) => void
  onClose: () => void
  onSaved: () => void
  /** a party's type was changed (e.g. a supplier made "Both" to use it on a sale) */
  onPartyChanged?: () => void
  /** a new entry starts with this party (opened from inside that party's list) */
  defaultPartyId?: number
}): ReactNode {
  const { settings, toast, confirm } = useApp()
  const isSale = props.kind === 'sale'
  const noun = isSale ? 'Sale' : 'Purchase'
  const [f, setF] = useState<FormState>(() => (props.entry ? fromEntry(props.entry) : blank({ partyId: props.defaultPartyId ?? null })))
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const saveKeys = useSaveKey()
  const lotRef = useRef<HTMLInputElement>(null)
  const gstRef = useRef<HTMLInputElement>(null)
  const set = <K extends keyof FormState>(k: K, v: FormState[K]): void => setF((s) => ({ ...s, [k]: v }))

  // New entries use the Settings rate; saved entries keep the rate they were saved with.
  const baseBp = baseGstRate(props.entry, settings.defaultGstBp)
  const usingSavedRate = !!props.entry?.gstApplicable
  const gstRateBp = effectiveGstRate(baseBp, f.gstOverride, parsePercent(f.gstPct))

  const toggleOverride = (on: boolean): void => {
    setF((s) => ({ ...s, gstOverride: on, gstPct: on ? toEditText(baseBp) : '' }))
    if (on) setTimeout(() => gstRef.current?.select(), 0)
  }

  const setInvestor = (i: number, patch: Partial<InvestorRowState>): void =>
    setF((s) => ({ ...s, investors: s.investors.map((r, j) => (j === i ? { ...r, ...patch } : r)) }))
  const sharesBp = f.investors.map((r) => parsePercent(r.share) ?? 0)
  const fundedBp = sharesBp.reduce((n, x) => n + x, 0)
  const addInvestor = (): void =>
    setF((s) => ({
      ...s,
      investors: [
        ...s.investors,
        { investorId: null, share: toEditText(Math.max(0, FULL_SHARE_BP - fundedBp)) }
      ]
    }))

  const calc = useMemo(() => {
    const metersCm = parseMeters(f.meters)
    const lShortCm = optDec(f.lShort)
    const rejectionCm = optDec(f.rejection)
    const ratePaisa = parseMoney(f.rate)
    if (metersCm === null || lShortCm === null || rejectionCm === null) return null
    const r = calculateTrade({
      metersCm,
      lShortCm,
      rejectionCm,
      ratePaisa: ratePaisa ?? 0,
      gstApplicable: f.gstApplicable,
      gstRateBp: gstRateBp ?? 0
    })
    return { ...r, hasRate: ratePaisa !== null }
  }, [f.meters, f.lShort, f.rejection, f.rate, f.gstApplicable, gstRateBp])

  const validate = (): TradeEntryInput | null => {
    const e: Errors = {}
    const temp = f.tempSlipDate.trim() ? f.tempSlipDate : null
    const original = f.originalSlipDate.trim() ? f.originalSlipDate : null
    if (temp !== null && !isIsoDate(temp)) e.tempSlipDate = 'Invalid date'
    if (original !== null && !isIsoDate(original)) e.originalSlipDate = 'Invalid date'
    if (temp === null && original === null) e.tempSlipDate = 'Enter the temporary or the original slip date'
    if (temp && original && original < temp) e.originalSlipDate = 'Cannot be before the temporary slip'
    // Lot No. is optional (it sometimes comes later)
    const lotNo = f.lotNo.trim() ? Number(f.lotNo) : null
    if (lotNo !== null && (!Number.isInteger(lotNo) || lotNo <= 0)) e.lotNo = 'Positive whole number'
    if (!f.partyId) e.partyId = `Select a ${isSale ? 'customer' : 'supplier'}`
    if (!f.qualityId) e.qualityId = 'Select a quality, or type a new one and save it'
    const metersCm = parseMeters(f.meters)
    if (metersCm === null || metersCm <= 0) e.meters = 'Must be greater than 0'
    const lShortCm = optDec(f.lShort)
    if (lShortCm === null) e.lShort = 'Invalid'
    const rejectionCm = optDec(f.rejection)
    if (rejectionCm === null) e.rejection = 'Invalid'
    if (metersCm && lShortCm !== null && rejectionCm !== null && metersCm - lShortCm - rejectionCm <= 0) {
      e.lShort = 'Rejection + L-Short must be less than Meters'
    }
    // the rate can wait for the original slip
    const ratePaisa = f.rate.trim() ? parseMoney(f.rate) : null
    if (f.rate.trim() && (ratePaisa === null || ratePaisa <= 0)) e.rate = 'Must be greater than 0'
    else if (ratePaisa === null && original !== null) e.rate = 'Required with the original slip date'
    if (f.gstApplicable && gstRateBp === null) e.gstPct = 'Enter a rate from 0 to 100'
    if (!isSale) {
      const ids = f.investors.map((r) => r.investorId)
      if (ids.some((x) => x === null)) e.investors = 'Select an investor on each row, or remove the row'
      else if (new Set(ids).size !== ids.length) e.investors = 'Each investor can be added only once'
      else if (f.investors.some((r) => !(parsePercent(r.share)! > 0) || parsePercent(r.share)! > FULL_SHARE_BP)) {
        e.investors = 'Enter each share as a % from 0.01 to 100'
      } else if (fundedBp > FULL_SHARE_BP) e.investors = "Investors' shares add up to more than 100%"
    }
    setErrors(e)
    if (Object.keys(e).length) return null
    return {
      kind: props.kind,
      tempSlipDate: temp,
      originalSlipDate: original,
      reference: f.reference.trim() || null,
      lotNo,
      po: isSale ? f.po.trim() || null : null,
      partyId: f.partyId!,
      qualityId: f.qualityId,
      metersCm: metersCm!,
      lShortCm: lShortCm!,
      rejectionCm: rejectionCm!,
      ratePaisa,
      gstApplicable: f.gstApplicable,
      gstRateBp: f.gstApplicable ? gstRateBp! : 0,
      remarks: f.remarks.trim() || null,
      stockFromEntryId: isSale ? f.stockFromId : undefined,
      investors: isSale
        ? undefined
        : f.investors.map((r) => ({ investorId: r.investorId!, shareBp: parsePercent(r.share)! }))
    }
  }

  const save = async (): Promise<void> => {
    if (busy) return
    const input = validate()
    if (!input) return
    setBusy(true)
    setFormError(null)
    try {
      // a party without this type (a supplier on a sale, an investor on a purchase): ask, then add the type
      const party = props.parties.find((p) => p.id === input.partyId)
      const side = isSale ? 'customer' : 'supplier'
      if (party && !party.types.includes(side)) {
        if (party.types.includes('broker')) {
          setFormError(`${party.name} is a broker. A broker cannot be on a ${noun.toLowerCase()}; pick another party.`)
          return
        }
        const label = PARTY_TYPE_LABEL[side]
        const ok = await confirm({
          title: `Make ${party.name} a ${side} too?`,
          message: `${party.name} is set up as ${partyTypesText(party.types)}. To use it on this ${noun.toLowerCase()}, "${label}" will be added to its types. It keeps a separate ${side} balance; its existing entries and balances stay as they are.`,
          confirmLabel: `Add ${label} and save`
        })
        if (!ok) return
        await call('parties.update', {
          id: party.id,
          name: party.name,
          types: PARTY_TYPES.filter((t) => t === side || party.types.includes(t)),
          phone: party.phone,
          address: party.address,
          ntnGst: party.ntnGst,
          openings: party.openings,
          isActive: party.isActive
        })
        props.onPartyChanged?.()
        toast(`${party.name} is now also a ${side}`)
      }
      // the same new entry sent again after its answer was lost: it was already checked
      const again = !props.entry && saveKeys.sentBefore(input)
      if (props.kind === 'purchase' && input.lotNo !== null && !again) {
        const dup = await call('entries.lotInUse', {
          kind: 'purchase',
          lotNo: input.lotNo,
          excludeId: props.entry?.id
        })
        if (
          dup &&
          !(await confirm({
            title: 'Lot already purchased',
            message: `Lot ${input.lotNo} already has a purchase entry. Save this one as well?`,
            confirmLabel: 'Save anyway'
          }))
        ) {
          return
        }
      }
      if (
        !props.entry &&
        !again &&
        input.qualityId !== null &&
        !(await okIfLooksSaved(
          {
            kind: 'entry',
            entryKind: props.kind,
            partyId: input.partyId,
            qualityId: input.qualityId,
            metersCm: input.metersCm,
            date: (input.originalSlipDate ?? input.tempSlipDate)!
          },
          noun.toLowerCase(),
          confirm
        ))
      ) {
        return
      }
      const lotText = input.lotNo !== null ? `Lot ${input.lotNo}` : 'no Lot No. yet'
      if (props.entry) {
        await call('entries.update', { ...input, id: props.entry.id })
        toast(`${noun} updated (${lotText})`)
        props.onSaved()
        props.onClose()
      } else {
        await call('entries.create', { ...input, saveKey: saveKeys.keyFor(input) })
        saveKeys.saved()
        toast(`${noun} saved (${lotText})`)
        props.onSaved()
        // ready for the next entry (often the next quality of the same contract and slip): keep the
        // Reference, slip dates, party, quality and whether GST applies. An override is for one
        // entry only, so the next entry starts at the Settings rate again.
        setF(
          blank({
            reference: f.reference,
            tempSlipDate: f.tempSlipDate,
            originalSlipDate: f.originalSlipDate,
            partyId: f.partyId,
            qualityId: f.qualityId,
            gstApplicable: f.gstApplicable
          })
        )
        setErrors({})
        setTimeout(() => lotRef.current?.focus(), 0)
      }
    } catch (err) {
      setFormError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const money = (v: number | undefined): string => (calc && calc.hasRate && v !== undefined ? formatAmount(v) : '—')
  const slipDays =
    isIsoDate(f.tempSlipDate) && isIsoDate(f.originalSlipDate) && f.originalSlipDate >= f.tempSlipDate
      ? daysBetween(f.tempSlipDate, f.originalSlipDate)
      : null
  const waitingDays = isIsoDate(f.tempSlipDate) && !f.originalSlipDate.trim() ? daysBetween(f.tempSlipDate, today()) : null

  return (
    <Modal title={`${props.entry ? 'Edit' : 'New'} ${noun}`} onClose={props.onClose} wide tone={props.kind}>
      <Form onSubmit={() => void save()} className="entry-form">
        <div className="grid-form">
          <Field label="Reference (contract no.)" error={errors.reference}>
            <input
              value={f.reference}
              onChange={(e) => set('reference', e.target.value)}
              maxLength={60}
              autoFocus={!props.entry}
              placeholder="Optional"
            />
          </Field>
          <div className={`field ${errors.tempSlipDate ? 'has-error' : ''}`}>
            <span>Temporary slip date</span>
            <DateInput value={f.tempSlipDate} onChange={(v) => set('tempSlipDate', v)} allowEmpty />
            {errors.tempSlipDate ? (
              <small className="field-error">{errors.tempSlipDate}</small>
            ) : waitingDays !== null ? (
              <small className="field-hint">Waiting {waitingDays} {waitingDays === 1 ? 'day' : 'days'} so far</small>
            ) : null}
          </div>
          <div className={`field ${errors.originalSlipDate ? 'has-error' : ''}`}>
            <span>Original slip date</span>
            <DateInput value={f.originalSlipDate} onChange={(v) => set('originalSlipDate', v)} allowEmpty />
            {errors.originalSlipDate ? (
              <small className="field-error">{errors.originalSlipDate}</small>
            ) : slipDays !== null ? (
              <small className="field-hint">{slipDays} {slipDays === 1 ? 'day' : 'days'} after the temporary slip</small>
            ) : (
              <small className="field-hint">Blank while waiting</small>
            )}
          </div>
          <Field label="Lot No. (optional)" error={errors.lotNo}>
            <IntInput ref={lotRef} value={f.lotNo} onChange={(v) => set('lotNo', v)} autoFocus={!!props.entry} />
          </Field>

          <Field label={isSale ? 'Customer' : 'Supplier'} error={errors.partyId} className="span-2">
            <PartyCombobox
              parties={props.parties}
              value={f.partyId}
              onChange={(id) => set('partyId', id)}
              side={isSale ? 'customer' : 'supplier'}
            />
          </Field>
          <div className={`field ${isSale ? '' : 'span-2'} ${errors.qualityId ? 'has-error' : ''}`}>
            <span>Quality</span>
            <QualityCombobox
              qualities={props.qualities}
              value={f.qualityId}
              onChange={(id) => set('qualityId', id)}
              onAdded={props.onQualityAdded}
            />
            {errors.qualityId && <small className="field-error">{errors.qualityId}</small>}
          </div>
          {isSale && (
            <Field label="PO" error={errors.po}>
              <input value={f.po} onChange={(e) => set('po', e.target.value)} maxLength={60} />
            </Field>
          )}

          <Field label="Meters" error={errors.meters} className="row-start">
            <DecimalInput value={f.meters} onChange={(v) => set('meters', v)} />
          </Field>
          <Field label="Rejection (m)" error={errors.rejection}>
            <DecimalInput value={f.rejection} onChange={(v) => set('rejection', v)} />
          </Field>
          <Field label="L-Short (m)" error={errors.lShort}>
            <DecimalInput value={f.lShort} onChange={(v) => set('lShort', v)} />
          </Field>
          <Calc label="Net Meters" value={calc ? formatMeters(calc.netMetersCm) : '—'} />

          <div className={`field ${errors.rate ? 'has-error' : ''}`}>
            <span>Rate (Rs / m)</span>
            <DecimalInput value={f.rate} onChange={(v) => set('rate', v)} />
            {errors.rate ? (
              <small className="field-error">{errors.rate}</small>
            ) : (
              !f.originalSlipDate.trim() && <small className="field-hint">Can wait for the original slip</small>
            )}
          </div>
          <label className="field check">
            <span>GST Applicable</span>
            <input
              type="checkbox"
              checked={f.gstApplicable}
              onChange={(e) => set('gstApplicable', e.target.checked)}
            />
          </label>
          {f.gstApplicable && (
            <div className={`field ${errors.gstPct ? 'has-error' : ''}`}>
              <span>GST %</span>
              <div className="gst-rate">
                <DecimalInput
                  ref={gstRef}
                  aria-label="GST %"
                  value={f.gstOverride ? f.gstPct : toEditText(baseBp)}
                  onChange={(v) => set('gstPct', v)}
                  readOnly={!f.gstOverride}
                  tabIndex={f.gstOverride ? 0 : -1}
                />
                <label className="inline-check" title="Use a different GST rate for this entry only">
                  <input type="checkbox" checked={f.gstOverride} onChange={(e) => toggleOverride(e.target.checked)} />
                  Override
                </label>
              </div>
              {errors.gstPct ? (
                <small className="field-error">{errors.gstPct}</small>
              ) : (
                <small className="field-hint">
                  {f.gstOverride
                    ? 'This entry only'
                    : usingSavedRate
                      ? baseBp === settings.defaultGstBp
                        ? 'Rate saved on this entry'
                        : `Saved rate (Settings now ${formatPercent(settings.defaultGstBp)}%)`
                      : 'From Settings'}
                </small>
              )}
            </div>
          )}
          <Field label="Remarks" className={f.gstApplicable ? '' : 'span-2'}>
            <input value={f.remarks} onChange={(e) => set('remarks', e.target.value)} maxLength={300} />
          </Field>
        </div>

        {isSale && (
          <StockFrom
            value={f.stockFromId}
            onChange={(id) => set('stockFromId', id)}
            saleDate={(f.originalSlipDate.trim() || f.tempSlipDate.trim()) ?? ''}
            quality={props.qualities.find((q) => q.id === f.qualityId)?.name ?? null}
            remarks={f.remarks}
          />
        )}

        {!isSale && (
          <div className="investors-box">
            <div className="investors-head">
              <strong>Investors</strong>
              <span className="muted small">
                {f.investors.length === 0
                  ? 'None: bought with own money'
                  : `${formatPercent(fundedBp)}% from investors · ${formatPercent(Math.max(0, FULL_SHARE_BP - fundedBp))}% own money`}
              </span>
              <button type="button" className="small" onClick={addInvestor} disabled={fundedBp >= FULL_SHARE_BP}>
                + Add investor
              </button>
            </div>
            {f.investors.map((r, i) => (
              <div className="investor-row" key={i}>
                <PartyCombobox
                  parties={props.investors.filter(
                    (p) => p.id === r.investorId || !f.investors.some((x) => x.investorId === p.id)
                  )}
                  value={r.investorId}
                  onChange={(id) => setInvestor(i, { investorId: id })}
                  placeholder="Investor"
                  autoFocus={r.investorId === null}
                />
                <DecimalInput aria-label="Share %" value={r.share} onChange={(v) => setInvestor(i, { share: v })} placeholder="Share %" />
                <span className="amount">{calc && calc.hasRate ? `Rs ${formatAmount(shareOf(calc.amountIncGstPaisa, sharesBp[i] ?? 0))}` : '—'}</span>
                <button
                  type="button"
                  className="small danger-text"
                  title="Remove this investor"
                  onClick={() => setF((s) => ({ ...s, investors: s.investors.filter((_, j) => j !== i) }))}
                >
                  ✕
                </button>
              </div>
            ))}
            {errors.investors && <small className="field-error">{errors.investors}</small>}
          </div>
        )}

        {calc && !calc.hasRate && (
          <p className="muted small no-rate-note">
            No rate yet: the meters count in stock now; the amount joins the balance once the rate is entered.
          </p>
        )}
        <div className="totals-strip">
          <Calc label="Total (Without GST)" value={money(calc?.amountExGstPaisa)} />
          {f.gstApplicable && <Calc label="GST Amount" value={money(calc?.gstAmountPaisa)} />}
          <Calc label="Total (With GST)" value={money(calc?.amountIncGstPaisa)} strong />
        </div>

        {formError && <div className="form-error">{formError}</div>}
        <div className="actions">
          <span className="muted small">Enter = Save · Esc = Close{props.entry ? '' : ' · form stays open for the next entry'}</span>
          <button type="button" onClick={props.onClose}>
            Close
          </button>
          <button type="submit" className={`primary ${busy ? 'busy' : ''}`} disabled={busy}>
            Save
          </button>
        </div>
      </Form>
    </Modal>
  )
}

/**
 * A sale's "Stock from": the purchase its cloth came from. Left on Automatic, stock comes from its
 * Lot No., the supplier its Remarks name, else the oldest stock of its quality. Purchases of the
 * sale's quality, from the supplier its Remarks name, come first; newest first.
 */
function StockFrom(props: {
  value: number | null
  onChange: (id: number | null) => void
  /** the date the sale is filed under; only purchases on or before it can be picked */
  saleDate: string
  quality: string | null
  remarks: string
}): ReactNode {
  const [purchases, setPurchases] = useState<TradeEntry[] | null>(null)
  useEffect(() => {
    let live = true
    call('entries.list', { kind: 'purchase' })
      .then((list) => live && setPurchases(list))
      .catch(() => live && setPurchases([]))
    return () => {
      live = false
    }
  }, [])

  const options = useMemo(() => {
    const list = (purchases ?? []).filter((p) => !props.saleDate || p.date <= props.saleDate || p.id === props.value)
    const qk = props.quality ? sameQualityKey(props.quality) : null
    const named = partyNamedIn(props.remarks, list.map((p) => p.partyName))
    const rank = (p: TradeEntry): number =>
      (qk !== null && p.qualityName !== null && sameQualityKey(p.qualityName) === qk ? 0 : 2) + (p.partyName === named ? 0 : 1)
    return [...list].sort((a, b) => rank(a) - rank(b) || b.date.localeCompare(a.date) || b.id - a.id)
  }, [purchases, props.saleDate, props.quality, props.remarks, props.value])

  const label = (p: TradeEntry): string =>
    [
      formatDate(p.date),
      p.partyName,
      p.lotNo === null ? null : `Lot ${p.lotNo}`,
      p.qualityName,
      `${formatMeters(p.netMetersCm)} m`,
      props.saleDate && p.date > props.saleDate ? '(dated after the sale)' : null
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <Field
      label="Stock from"
      className="span-2"
      hint={
        props.value === null
          ? 'Automatic: its Lot No., then the supplier named in Remarks, then the oldest stock of its quality'
          : 'This purchase is held back for this sale and used first for its cost'
      }
    >
      <select
        value={props.value ?? ''}
        onChange={(e) => props.onChange(e.target.value ? Number(e.target.value) : null)}
        disabled={purchases === null}
      >
        <option value="">{purchases === null ? 'Loading purchases…' : 'Automatic'}</option>
        {options.map((p) => (
          <option key={p.id} value={p.id}>
            {label(p)}
          </option>
        ))}
      </select>
    </Field>
  )
}
