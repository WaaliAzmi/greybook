import type Database from 'better-sqlite3'
import { buildLedger, paymentDebitCredit, signedOpening, tradeDebitCredit, type LedgerTxn } from '@shared/ledger'
import { PAYMENT_MODES, PAYMENT_MODE_LABEL } from '@shared/types'
import type {
  InvestorReport,
  LotReport,
  OutstandingReport,
  OutstandingRow,
  PartyActivity,
  PartyLedgerReport,
  PaymentFilter,
  PaymentsLedgerReport,
  QualityBillingRow,
  TradeEntry
} from '@shared/types'
import { isIsoDate } from '@shared/validation'
import { AppError } from '../errors'
import { getParty } from '../db/repos/parties'
import { getQuality } from '../db/repos/qualities'
import { listEntriesByLot, listEntriesForParty } from '../db/repos/entries'
import { listPayments, listPaymentsByLot, mapPayment, PAYMENT_SELECT } from '../db/repos/payments'
import { investmentsOf } from '../db/repos/investments'

function checkRange(from: string, to: string): void {
  if (!isIsoDate(from) || !isIsoDate(to)) throw new AppError('Select a valid date range.')
  if (from > to) throw new AppError('"From" date must be on or before "To" date.')
}

export function paymentInfo(p: { mode: string; reference: string | null }): string {
  const mode = PAYMENT_MODE_LABEL[p.mode as keyof typeof PAYMENT_MODE_LABEL] ?? p.mode
  return p.reference ? `${mode} / ${p.reference}` : mode
}

/**
 * Party ledger for a date range. The opening line is the party's opening balance
 * plus every sale, purchase and payment dated before `from`.
 */
export function partyLedger(
  db: Database.Database,
  partyId: number,
  fromDate: string | undefined,
  toDate: string | undefined,
  qualityId?: number
): PartyLedgerReport {
  if (fromDate && toDate) checkRange(fromDate, toDate)
  else if ((fromDate && !isIsoDate(fromDate)) || (toDate && !isIsoDate(toDate))) throw new AppError('Select a valid date.')
  // no limits: nothing is dated before / after these, so the opening line is the opening balance
  const from = fromDate ?? '0000-01-01'
  const to = toDate ?? '9999-12-31'
  const party = getParty(db, partyId)
  if (!party) throw new AppError('Party not found.')
  let qualityName: string | null = null
  if (qualityId) {
    const q = getQuality(db, qualityId)
    if (!q) throw new AppError('Quality not found.')
    qualityName = q.name
  }

  const prior = db
    .prepare(
      `SELECT
         COALESCE((SELECT SUM(CASE kind WHEN 'sale' THEN amount_inc_gst_paisa ELSE -amount_inc_gst_paisa END)
                   FROM trade_entries WHERE party_id=@id AND date < @from), 0) +
         COALESCE((SELECT SUM(CASE direction WHEN 'paid' THEN amount_paisa ELSE -amount_paisa END)
                   FROM payments WHERE party_id=@id AND date < @from), 0) AS movement`
    )
    .get({ id: partyId, from }) as { movement: number }
  // Filtered to one quality: payments and the opening balance cover all qualities and cannot be
  // split, so the view lists that quality's sales/purchases only (opening 0, no payments).
  const openingPaisa = qualityId ? 0 : signedOpening(party.openingBalancePaisa, party.openingSide) + prior.movement

  const trades = listEntriesForParty(db, partyId, from, to, qualityId)

  const pays = qualityId
    ? []
    : (
        db
          .prepare(`${PAYMENT_SELECT} WHERE y.party_id=@id AND y.date BETWEEN @from AND @to`)
          .all({ id: partyId, from, to }) as Parameters<typeof mapPayment>[0][]
      ).map(mapPayment)

  const txns: LedgerTxn[] = [
    ...trades.map(
      (e): LedgerTxn => ({
        source: 'trade',
        id: e.id,
        date: e.date,
        type: e.kind === 'sale' ? 'Sale' : 'Purchase',
        lotNo: e.lotNo,
        lotPaid: e.paidInFull,
        po: e.po,
        quality: e.qualityName,
        metersCm: e.metersCm,
        lShortCm: e.lShortCm,
        rejectionCm: e.rejectionCm,
        netMetersCm: e.netMetersCm,
        ratePaisa: e.ratePaisa,
        amountExGstPaisa: e.amountExGstPaisa,
        gstAmountPaisa: e.gstAmountPaisa,
        amountIncGstPaisa: e.amountIncGstPaisa,
        paymentInfo: null,
        ...tradeDebitCredit(e.kind, e.amountIncGstPaisa)
      })
    ),
    ...pays.map(
      (p): LedgerTxn => ({
        source: 'payment',
        id: p.id,
        date: p.date,
        type: 'Payment',
        lotNo: p.againstLotNo,
        lotPaid: p.lotPaidInFull,
        po: null,
        quality: null,
        metersCm: null,
        lShortCm: null,
        rejectionCm: null,
        netMetersCm: null,
        ratePaisa: null,
        amountExGstPaisa: null,
        gstAmountPaisa: null,
        amountIncGstPaisa: null,
        paymentInfo: paymentInfo(p),
        ...paymentDebitCredit(p.direction, p.amountPaisa)
      })
    )
  ]

  const ledger = buildLedger(openingPaisa, txns)
  return { party, from: fromDate ?? null, to: toDate ?? null, qualityName, ...ledger }
}

export function paymentsLedger(db: Database.Database, f: PaymentFilter): PaymentsLedgerReport {
  if (f.from && f.to) checkRange(f.from, f.to)
  else if ((f.from && !isIsoDate(f.from)) || (f.to && !isIsoDate(f.to))) throw new AppError('Select a valid date range.')
  const list = listPayments(db, f)
  const byMode = PAYMENT_MODES.map((mode) => ({ mode, receivedPaisa: 0, paidPaisa: 0 }))
  let totalReceivedPaisa = 0
  let totalPaidPaisa = 0
  for (const p of list) {
    const m = byMode.find((b) => b.mode === p.mode)!
    if (p.direction === 'received') {
      m.receivedPaisa += p.amountPaisa
      totalReceivedPaisa += p.amountPaisa
    } else {
      m.paidPaisa += p.amountPaisa
      totalPaidPaisa += p.amountPaisa
    }
  }
  return { from: f.from ?? null, to: f.to ?? null, payments: list, byMode, totalReceivedPaisa, totalPaidPaisa }
}

/**
 * One row per party; balance includes the opening balance and everything up to `asOf`.
 * With a quality: what each party was billed in that quality up to `asOf`. Payments and opening
 * balances are not recorded per quality, so no paid/balance figures are given in that case.
 */
export function outstanding(db: Database.Database, asOf: string, qualityId?: number): OutstandingReport {
  if (!isIsoDate(asOf)) throw new AppError('Select a valid date.')
  if (qualityId) {
    const q = getQuality(db, qualityId)
    if (!q) throw new AppError('Quality not found.')
    return { asOf, qualityName: q.name, rows: [], qualityRows: qualityBilling(db, asOf, qualityId) }
  }
  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.type, p.phone, p.opening_balance_paisa, p.opening_side,
         COALESCE((SELECT SUM(amount_inc_gst_paisa) FROM trade_entries WHERE party_id=p.id AND kind='sale' AND date<=@asOf),0) AS sales,
         COALESCE((SELECT SUM(amount_inc_gst_paisa) FROM trade_entries WHERE party_id=p.id AND kind='purchase' AND date<=@asOf),0) AS purchases,
         COALESCE((SELECT SUM(amount_paisa) FROM payments WHERE party_id=p.id AND direction='received' AND date<=@asOf),0) AS received,
         COALESCE((SELECT SUM(amount_paisa) FROM payments WHERE party_id=p.id AND direction='paid' AND date<=@asOf),0) AS paid
       FROM parties p ORDER BY p.name`
    )
    .all({ asOf }) as {
    id: number
    name: string
    type: OutstandingRow['type']
    phone: string | null
    opening_balance_paisa: number
    opening_side: 'Dr' | 'Cr'
    sales: number
    purchases: number
    received: number
    paid: number
  }[]

  return {
    asOf,
    qualityName: null,
    qualityRows: [],
    rows: rows.map((r) => {
      const openingPaisa = signedOpening(r.opening_balance_paisa, r.opening_side)
      return {
        partyId: r.id,
        name: r.name,
        type: r.type,
        phone: r.phone,
        openingPaisa,
        salesPaisa: r.sales,
        purchasesPaisa: r.purchases,
        receivedPaisa: r.received,
        paidPaisa: r.paid,
        balancePaisa: openingPaisa + r.sales - r.purchases - r.received + r.paid
      }
    })
  }
}

/** Counts behind the party lists: one row for each party with any purchase, sale or payment. */
export function partyActivity(db: Database.Database): PartyActivity[] {
  const rows = db
    .prepare(
      `SELECT party_id, SUM(pc) AS pc, SUM(pn) AS pn, SUM(sc) AS sc, SUM(sn) AS sn,
         SUM(rc) AS rc, MAX(rd) AS rd, SUM(yc) AS yc, MAX(yd) AS yd
       FROM (
         SELECT party_id,
           SUM(CASE WHEN kind='purchase' THEN 1 ELSE 0 END) AS pc,
           SUM(CASE WHEN kind='purchase' THEN net_meters_cm ELSE 0 END) AS pn,
           SUM(CASE WHEN kind='sale' THEN 1 ELSE 0 END) AS sc,
           SUM(CASE WHEN kind='sale' THEN net_meters_cm ELSE 0 END) AS sn,
           0 AS rc, NULL AS rd, 0 AS yc, NULL AS yd
         FROM trade_entries GROUP BY party_id
         UNION ALL
         SELECT party_id, 0, 0, 0, 0,
           SUM(CASE WHEN direction='received' THEN 1 ELSE 0 END),
           MAX(CASE WHEN direction='received' THEN date END),
           SUM(CASE WHEN direction='paid' THEN 1 ELSE 0 END),
           MAX(CASE WHEN direction='paid' THEN date END)
         FROM payments GROUP BY party_id
       ) GROUP BY party_id ORDER BY party_id`
    )
    .all() as { party_id: number; pc: number; pn: number; sc: number; sn: number; rc: number; rd: string | null; yc: number; yd: string | null }[]
  return rows.map((r) => ({
    partyId: r.party_id,
    purchaseCount: r.pc,
    purchaseNetMetersCm: r.pn,
    saleCount: r.sc,
    saleNetMetersCm: r.sn,
    receivedCount: r.rc,
    lastReceivedDate: r.rd,
    paidCount: r.yc,
    lastPaidDate: r.yd
  }))
}

function qualityBilling(db: Database.Database, asOf: string, qualityId: number): QualityBillingRow[] {
  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.type, p.phone,
         SUM(CASE WHEN e.kind='sale' THEN e.net_meters_cm ELSE 0 END)            AS s_net,
         SUM(CASE WHEN e.kind='sale' THEN e.amount_ex_gst_paisa ELSE 0 END)      AS s_ex,
         SUM(CASE WHEN e.kind='sale' THEN e.amount_inc_gst_paisa ELSE 0 END)     AS s_inc,
         SUM(CASE WHEN e.kind='purchase' THEN e.net_meters_cm ELSE 0 END)        AS p_net,
         SUM(CASE WHEN e.kind='purchase' THEN e.amount_ex_gst_paisa ELSE 0 END)  AS p_ex,
         SUM(CASE WHEN e.kind='purchase' THEN e.amount_inc_gst_paisa ELSE 0 END) AS p_inc
       FROM trade_entries e JOIN parties p ON p.id = e.party_id
       WHERE e.quality_id = @qualityId AND e.date <= @asOf
       GROUP BY p.id ORDER BY p.name`
    )
    .all({ qualityId, asOf }) as {
    id: number
    name: string
    type: QualityBillingRow['type']
    phone: string | null
    s_net: number
    s_ex: number
    s_inc: number
    p_net: number
    p_ex: number
    p_inc: number
  }[]
  return rows.map((r) => ({
    partyId: r.id,
    name: r.name,
    type: r.type,
    phone: r.phone,
    salesNetMetersCm: r.s_net,
    salesExGstPaisa: r.s_ex,
    salesPaisa: r.s_inc,
    purchasesNetMetersCm: r.p_net,
    purchasesExGstPaisa: r.p_ex,
    purchasesPaisa: r.p_inc
  }))
}

/**
 * Purchase and sale side of one lot, optionally narrowed to one quality.
 * Payments are tagged by lot only, so all payments against the lot are always included.
 */
export function lotReport(db: Database.Database, lotNo: number, qualityId?: number): LotReport {
  if (!Number.isInteger(lotNo) || lotNo <= 0) throw new AppError('Enter a valid Lot No.')
  let qualityName: string | null = null
  if (qualityId) {
    const q = getQuality(db, qualityId)
    if (!q) throw new AppError('Quality not found.')
    qualityName = q.name
  }
  const all: TradeEntry[] = listEntriesByLot(db, lotNo, qualityId)
  return {
    lotNo,
    qualityName,
    purchases: all.filter((e) => e.kind === 'purchase'),
    sales: all.filter((e) => e.kind === 'sale'),
    payments: listPaymentsByLot(db, lotNo)
  }
}

/**
 * Investor statement: the purchases the investor has a share in (dated in the period), and their
 * account: opening balance (plus payments before `from`), capital received, returns paid, closing.
 * `from` omitted = from the beginning.
 */
export function investorReport(
  db: Database.Database,
  investorId: number,
  from: string | undefined,
  toDate: string | undefined
): InvestorReport {
  if (from && toDate) checkRange(from, toDate)
  else if ((from && !isIsoDate(from)) || (toDate && !isIsoDate(toDate))) throw new AppError('Select a valid date.')
  const to = toDate ?? '9999-12-31'
  const investor = getParty(db, investorId)
  if (!investor || investor.type !== 'investor') throw new AppError('Select an investor from the list.')
  const start = from ?? null

  const purchases = investmentsOf(db, investorId, start, to)
  const prior = db
    .prepare(
      `SELECT COALESCE(SUM(CASE direction WHEN 'paid' THEN amount_paisa ELSE -amount_paisa END), 0) AS movement
       FROM payments WHERE party_id = @id AND @from IS NOT NULL AND date < @from`
    )
    .get({ id: investorId, from: start }) as { movement: number }
  const openingPaisa = signedOpening(investor.openingBalancePaisa, investor.openingSide) + prior.movement
  const payments = listPayments(db, { partyId: investorId, from: from, to })
  const receivedPaisa = payments.filter((p) => p.direction === 'received').reduce((n, p) => n + p.amountPaisa, 0)
  const paidPaisa = payments.filter((p) => p.direction === 'paid').reduce((n, p) => n + p.amountPaisa, 0)
  return {
    investor,
    from: start,
    to: toDate ?? null,
    purchases,
    investedPaisa: purchases.reduce((n, r) => n + r.amountPaisa, 0),
    payments,
    openingPaisa,
    receivedPaisa,
    paidPaisa,
    closingPaisa: openingPaisa + paidPaisa - receivedPaisa
  }
}
