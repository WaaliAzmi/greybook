import type Database from 'better-sqlite3'
import { shareOf } from '@shared/calc'
import { averageDays } from '@shared/statements'
import {
  buildLedger,
  openingOf,
  otherDebitCredit,
  outstandingRow,
  paymentAccountOf,
  paymentDebitCredit,
  tradeDebitCredit,
  type LedgerTxn,
  type PartyTotals
} from '@shared/ledger'
import { PAYMENT_ACCOUNT_LABEL, PAYMENT_MODES, PAYMENT_MODE_LABEL } from '@shared/types'
import type {
  InvestorReport,
  LedgerView,
  LotReport,
  OutstandingReport,
  Party,
  PartyActivity,
  PartyLedgerReport,
  Payment,
  PaymentFilter,
  PaymentsLedgerReport,
  QualityBillingRow,
  ReceivedForRow,
  TradeEntry
} from '@shared/types'
import { isIsoDate } from '@shared/validation'
import { AppError } from '../errors'
import { getParty, listParties } from '../db/repos/parties'
import { getQuality } from '../db/repos/qualities'
import { listEntriesByLot, listEntriesForParty } from '../db/repos/entries'
import { listPayments, listPaymentsByLot, receivedFor as receivedForRows } from '../db/repos/payments'
import { investmentsOf } from '../db/repos/investments'
import { listProfits } from '../db/repos/profits'
import { listOthers } from '../db/repos/others'

const BEGINNING = '0000-01-01'
const END = '9999-12-31'

export function checkRange(from: string, to: string): void {
  if (!isIsoDate(from) || !isIsoDate(to)) throw new AppError('Select a valid date range.')
  if (from > to) throw new AppError('"From" date must be on or before "To" date.')
}

/** Either end may be missing; each one given must be a real date, and from ≤ to. */
export function checkDates(from: string | undefined, to: string | undefined): void {
  if (from && to) checkRange(from, to)
  else if ((from && !isIsoDate(from)) || (to && !isIsoDate(to))) throw new AppError('Select a valid date.')
}

/** "Cash / 123", and the account when it isn't a trade payment: "Investor · Cash / 123". */
export function paymentInfo(p: { mode: string; reference: string | null; account?: string }): string {
  const mode = PAYMENT_MODE_LABEL[p.mode as keyof typeof PAYMENT_MODE_LABEL] ?? p.mode
  const text = p.reference ? `${mode} / ${p.reference}` : mode
  return p.account && p.account !== 'trade' ? `${PAYMENT_ACCOUNT_LABEL[p.account as 'investor']} · ${text}` : text
}

/* ---------- Party ledger ---------- */

/** Does this payment belong to the ledger's account? */
function paymentInView(p: Payment, view: LedgerView): boolean {
  return view === null || paymentAccountOf(p) === view
}

/**
 * Party ledger for a date range: every account of the party together (`view` null), or one of them.
 * The opening line is the opening balance plus everything dated before `from`.
 */
export function partyLedger(
  db: Database.Database,
  partyId: number,
  fromDate: string | undefined,
  toDate: string | undefined,
  qualityId?: number,
  view: LedgerView = null
): PartyLedgerReport {
  checkDates(fromDate, toDate)
  const from = fromDate ?? BEGINNING
  const to = toDate ?? END
  const party = getParty(db, partyId)
  if (!party) throw new AppError('Party not found.')
  if (view && view !== 'other' && !party.types.includes(view)) throw new AppError(`${party.name} is not set up as a ${view}.`)
  let qualityName: string | null = null
  if (qualityId) {
    const q = getQuality(db, qualityId)
    if (!q) throw new AppError('Quality not found.')
    qualityName = q.name
  }

  const trades = listEntriesForParty(db, partyId, BEGINNING, to, qualityId).filter(
    (e) => view === null || (view === 'supplier' && e.kind === 'purchase') || (view === 'customer' && e.kind === 'sale')
  )
  // Filtered to one quality: payments and the opening balance cover all qualities and cannot be
  // split, so the view lists that quality's sales/purchases only (opening 0, no payments).
  const pays = qualityId
    ? []
    : listPayments(db, { partyId, from: BEGINNING, to }).filter((p) => paymentInView(p, view))
  const profits = qualityId || !(view === null || view === 'investor') ? [] : listProfits(db, partyId, BEGINNING, to)
  const otherEntries = qualityId || !(view === null || view === 'other') ? [] : listOthers(db, { partyId, to })

  const txns: LedgerTxn[] = [
    ...trades.map(
      (e): LedgerTxn => ({
        source: 'trade',
        id: e.id,
        date: e.date,
        type: e.kind === 'sale' ? 'Sale' : 'Purchase',
        reference: e.reference,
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
        ...emptyTxn,
        source: 'payment',
        id: p.id,
        date: p.date,
        type: 'Payment',
        lotNo: p.againstLotNo,
        lotPaid: p.lotPaidInFull,
        paymentInfo: paymentInfo(p),
        ...paymentDebitCredit(p.direction, p.amountPaisa)
      })
    ),
    ...otherEntries.map(
      (o): LedgerTxn => ({
        ...emptyTxn,
        source: 'other',
        id: o.id,
        date: o.date,
        type: 'Other entry',
        paymentInfo: otherInfo(o),
        ...otherDebitCredit(o.side, o.amountPaisa)
      })
    ),
    ...profits.map(
      (x): LedgerTxn => ({
        ...emptyTxn,
        source: 'profit',
        id: x.id,
        date: x.date,
        type: 'Profit owed',
        paymentInfo: x.remarks ?? (x.againstPayment?.remarks ? `For: ${x.againstPayment.remarks}` : null),
        debitPaisa: 0,
        creditPaisa: x.amountPaisa
      })
    )
  ]
  const before = txns.filter((t) => t.date < from)
  const opening = qualityId
    ? 0
    : (view === null
        ? openingOf(party.openings, 'supplier') + openingOf(party.openings, 'customer') + openingOf(party.openings, 'investor')
        : view === 'broker' || view === 'other'
          ? 0
          : openingOf(party.openings, view)) + before.reduce((n, t) => n + t.debitPaisa - t.creditPaisa, 0)
  const ledger = buildLedger(
    opening,
    txns.filter((t) => t.date >= from)
  )
  return { party, account: view, from: fromDate ?? null, to: toDate ?? null, qualityName, ...ledger }
}

/** "Fixed asset bought: Tucson car", "Other income: commission" */
export function otherInfo(o: { kind: string; side: string; description: string; asset: { description: string } | null }): string {
  if (o.kind === 'asset') return o.side === 'Cr' ? `Fixed asset bought: ${o.description}` : `Fixed asset sold: ${o.asset?.description ?? o.description}${o.asset && o.description !== o.asset.description ? ` · ${o.description}` : ''}`
  return `${o.side === 'Dr' ? 'Other income' : 'Other expense'}: ${o.description}`
}

const emptyTxn: Omit<LedgerTxn, 'source' | 'id' | 'date' | 'type' | 'debitPaisa' | 'creditPaisa'> = {
  reference: null,
  lotNo: null,
  lotPaid: false,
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
  paymentInfo: null
}

/* ---------- Payments ledger ---------- */

export function paymentsLedger(db: Database.Database, f: PaymentFilter): PaymentsLedgerReport {
  checkDates(f.from, f.to)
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

/* ---------- Balances ---------- */

/** Every party's totals up to `asOf` (all accounts), the input to the Outstanding Summary and statements. */
export function partyTotals(db: Database.Database, asOf: string): PartyTotals[] {
  const trade = new Map(
    (
      db
        .prepare(
          `SELECT party_id,
             SUM(CASE WHEN kind='sale' THEN amount_inc_gst_paisa ELSE 0 END) AS sales,
             SUM(CASE WHEN kind='purchase' THEN amount_inc_gst_paisa ELSE 0 END) AS purchases
           FROM trade_entries WHERE date <= @asOf GROUP BY party_id`
        )
        .all({ asOf }) as { party_id: number; sales: number; purchases: number }[]
    ).map((r) => [r.party_id, r])
  )
  const pays = new Map(
    (
      db
        .prepare(
          `SELECT party_id,
             SUM(CASE WHEN account='trade' AND direction='received' THEN amount_paisa ELSE 0 END) AS received,
             SUM(CASE WHEN account='trade' AND direction='paid' THEN amount_paisa ELSE 0 END) AS paid,
             SUM(CASE WHEN account='investor' AND direction='received' THEN amount_paisa ELSE 0 END) AS inv_received,
             SUM(CASE WHEN account='investor' AND direction='paid' THEN amount_paisa ELSE 0 END) AS inv_paid,
             SUM(CASE WHEN account='broker' THEN amount_paisa ELSE 0 END) AS broker_paid,
             SUM(CASE WHEN account='other' AND direction='received' THEN amount_paisa ELSE 0 END) AS oth_received,
             SUM(CASE WHEN account='other' AND direction='paid' THEN amount_paisa ELSE 0 END) AS oth_paid
           FROM payments WHERE date <= @asOf GROUP BY party_id`
        )
        .all({ asOf }) as {
        party_id: number
        received: number
        paid: number
        inv_received: number
        inv_paid: number
        broker_paid: number
        oth_received: number
        oth_paid: number
      }[]
    ).map((r) => [r.party_id, r])
  )
  const profit = new Map(
    (
      db
        .prepare('SELECT investor_id, SUM(amount_paisa) AS amount FROM investor_profits WHERE date <= @asOf GROUP BY investor_id')
        .all({ asOf }) as { investor_id: number; amount: number }[]
    ).map((r) => [r.investor_id, r.amount])
  )
  const other = new Map(
    (
      db
        .prepare(
          `SELECT party_id, SUM(CASE WHEN side='Dr' THEN amount_paisa ELSE 0 END) AS dr,
             SUM(CASE WHEN side='Cr' THEN amount_paisa ELSE 0 END) AS cr
           FROM other_entries WHERE date <= @asOf AND party_id IS NOT NULL GROUP BY party_id`
        )
        .all({ asOf }) as { party_id: number; dr: number; cr: number }[]
    ).map((r) => [r.party_id, r])
  )
  // each share is rounded on its own purchase, as on the investor statement
  const invested = new Map<number, number>()
  for (const r of db
    .prepare(
      `SELECT pi.investor_id, pi.share_bp, e.amount_inc_gst_paisa
       FROM purchase_investors pi JOIN trade_entries e ON e.id = pi.entry_id WHERE e.date <= @asOf`
    )
    .all({ asOf }) as { investor_id: number; share_bp: number; amount_inc_gst_paisa: number }[]) {
    invested.set(r.investor_id, (invested.get(r.investor_id) ?? 0) + shareOf(r.amount_inc_gst_paisa, r.share_bp))
  }
  return listParties(db, { includeInactive: true }).map((p): PartyTotals => {
    const t = trade.get(p.id)
    const y = pays.get(p.id)
    return {
      partyId: p.id,
      name: p.name,
      types: p.types,
      phone: p.phone,
      openings: p.openings,
      salesPaisa: t?.sales ?? 0,
      purchasesPaisa: t?.purchases ?? 0,
      receivedPaisa: y?.received ?? 0,
      paidPaisa: y?.paid ?? 0,
      investorReceivedPaisa: y?.inv_received ?? 0,
      investorPaidPaisa: y?.inv_paid ?? 0,
      profitOwedPaisa: profit.get(p.id) ?? 0,
      investedPaisa: invested.get(p.id) ?? 0,
      brokerPaidPaisa: y?.broker_paid ?? 0,
      otherTheyOwePaisa: other.get(p.id)?.dr ?? 0,
      otherWeOwePaisa: other.get(p.id)?.cr ?? 0,
      otherReceivedPaisa: y?.oth_received ?? 0,
      otherPaidPaisa: y?.oth_paid ?? 0
    }
  })
}

/**
 * One row per party with each account's balance (and all together) up to `asOf`.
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
  return { asOf, qualityName: null, qualityRows: [], rows: partyTotals(db, asOf).map(outstandingRow) }
}

/** Counts behind the party lists: one row for each party with any entry, payment, profit or share. */
/** Waiting entries and average days from temporary to original slip, per kind. */
function slipActivity(r: { pw: number; pn: number; pd: number; sw: number; sn: number; sd: number } | undefined) {
  return {
    purchaseAwaitingCount: r?.pw ?? 0,
    purchaseAvgSlipDays: averageDays(r?.pd ?? 0, r?.pn ?? 0),
    saleAwaitingCount: r?.sw ?? 0,
    saleAvgSlipDays: averageDays(r?.sd ?? 0, r?.sn ?? 0)
  }
}

export function partyActivity(db: Database.Database): PartyActivity[] {
  const rows = db
    .prepare(
      `SELECT party_id, SUM(pc) AS pc, SUM(pn) AS pn, SUM(sc) AS sc, SUM(sn) AS sn,
         SUM(rc) AS rc, MAX(rd) AS rd, SUM(yc) AS yc, MAX(yd) AS yd,
         SUM(ic) AS ic, SUM(fc) AS fc, SUM(vc) AS vc, SUM(bc) AS bc, MAX(bd) AS bd, SUM(ac) AS ac, MAX(ad) AS ad
       FROM (
         SELECT party_id,
           SUM(CASE WHEN kind='purchase' THEN 1 ELSE 0 END) AS pc,
           SUM(CASE WHEN kind='purchase' THEN net_meters_cm ELSE 0 END) AS pn,
           SUM(CASE WHEN kind='sale' THEN 1 ELSE 0 END) AS sc,
           SUM(CASE WHEN kind='sale' THEN net_meters_cm ELSE 0 END) AS sn,
           0 AS rc, NULL AS rd, 0 AS yc, NULL AS yd, 0 AS ic, 0 AS fc, 0 AS vc, 0 AS bc, NULL AS bd, 0 AS ac, NULL AS ad
         FROM trade_entries GROUP BY party_id
         UNION ALL
         SELECT party_id, 0, 0, 0, 0,
           SUM(CASE WHEN account IN ('trade','other') AND direction='received' THEN 1 ELSE 0 END),
           MAX(CASE WHEN account IN ('trade','other') AND direction='received' THEN date END),
           SUM(CASE WHEN account IN ('trade','other') AND direction='paid' THEN 1 ELSE 0 END),
           MAX(CASE WHEN account IN ('trade','other') AND direction='paid' THEN date END),
           SUM(CASE WHEN account='investor' THEN 1 ELSE 0 END), 0, 0,
           SUM(CASE WHEN account='broker' THEN 1 ELSE 0 END),
           MAX(CASE WHEN account='broker' THEN date END),
           COUNT(*), MAX(date)
         FROM payments GROUP BY party_id
         UNION ALL
         SELECT investor_id, 0, 0, 0, 0, 0, NULL, 0, NULL, 0, COUNT(*), 0, 0, NULL, 0, NULL
         FROM investor_profits GROUP BY investor_id
         UNION ALL
         SELECT investor_id, 0, 0, 0, 0, 0, NULL, 0, NULL, 0, 0, COUNT(*), 0, NULL, 0, NULL
         FROM purchase_investors GROUP BY investor_id
       ) GROUP BY party_id ORDER BY party_id`
    )
    .all() as {
    party_id: number
    pc: number
    pn: number
    sc: number
    sn: number
    rc: number
    rd: string | null
    yc: number
    yd: string | null
    ic: number
    fc: number
    vc: number
    bc: number
    bd: string | null
    ac: number
    ad: string | null
  }[]
  const slips = new Map(
    (
      db
        .prepare(
          `SELECT party_id,
             SUM(CASE WHEN kind='purchase' AND original_slip_date IS NULL THEN 1 ELSE 0 END) AS pw,
             SUM(CASE WHEN kind='purchase' AND temp_slip_date IS NOT NULL AND original_slip_date IS NOT NULL THEN 1 ELSE 0 END) AS pn,
             SUM(CASE WHEN kind='purchase' AND temp_slip_date IS NOT NULL AND original_slip_date IS NOT NULL
               THEN CAST(julianday(original_slip_date) - julianday(temp_slip_date) AS INTEGER) ELSE 0 END) AS pd,
             SUM(CASE WHEN kind='sale' AND original_slip_date IS NULL THEN 1 ELSE 0 END) AS sw,
             SUM(CASE WHEN kind='sale' AND temp_slip_date IS NOT NULL AND original_slip_date IS NOT NULL THEN 1 ELSE 0 END) AS sn,
             SUM(CASE WHEN kind='sale' AND temp_slip_date IS NOT NULL AND original_slip_date IS NOT NULL
               THEN CAST(julianday(original_slip_date) - julianday(temp_slip_date) AS INTEGER) ELSE 0 END) AS sd
           FROM trade_entries GROUP BY party_id`
        )
        .all() as { party_id: number; pw: number; pn: number; pd: number; sw: number; sn: number; sd: number }[]
    ).map((r) => [r.party_id, r])
  )
  return rows.map((r) => ({
    ...slipActivity(slips.get(r.party_id)),
    partyId: r.party_id,
    purchaseCount: r.pc,
    purchaseNetMetersCm: r.pn,
    saleCount: r.sc,
    saleNetMetersCm: r.sn,
    receivedCount: r.rc,
    lastReceivedDate: r.rd,
    paidCount: r.yc,
    lastPaidDate: r.yd,
    investorPaymentCount: r.ic,
    profitCount: r.fc,
    investmentCount: r.vc,
    brokerPaidCount: r.bc,
    lastBrokerPaidDate: r.bd,
    allPaymentCount: r.ac,
    lastPaymentDate: r.ad
  }))
}

function qualityBilling(db: Database.Database, asOf: string, qualityId: number): QualityBillingRow[] {
  const types = new Map(listParties(db, { includeInactive: true }).map((p) => [p.id, p.types]))
  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.phone,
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
    types: types.get(r.id) ?? [],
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

/* ---------- Investors ---------- */

function getInvestor(db: Database.Database, investorId: number): Party {
  const investor = getParty(db, investorId)
  if (!investor || !investor.types.includes('investor')) throw new AppError('Select an investor from the list.')
  return investor
}

/** The investor's "Received for" payments with profit owed and paid for each (all dates). */
export function receivedFor(db: Database.Database, investorId: number): ReceivedForRow[] {
  getInvestor(db, investorId)
  return receivedForRows(db, investorId)
}

/**
 * Investor statement: the purchases the investor has a share in (dated in the period), and their
 * account: opening balance (plus everything before `from`), capital received, profit owed, paid,
 * closing. `from` omitted = from the beginning.
 */
export function investorReport(
  db: Database.Database,
  investorId: number,
  from: string | undefined,
  toDate: string | undefined
): InvestorReport {
  checkDates(from, toDate)
  const to = toDate ?? END
  const investor = getInvestor(db, investorId)
  const start = from ?? null

  const purchases = investmentsOf(db, investorId, start, to)
  const prior = start
    ? (db
        .prepare(
          `SELECT
             COALESCE((SELECT SUM(CASE direction WHEN 'paid' THEN amount_paisa ELSE -amount_paisa END)
                       FROM payments WHERE party_id = @id AND account = 'investor' AND date < @from), 0)
           - COALESCE((SELECT SUM(amount_paisa) FROM investor_profits WHERE investor_id = @id AND date < @from), 0) AS movement`
        )
        .get({ id: investorId, from: start }) as { movement: number }).movement
    : 0
  const openingPaisa = openingOf(investor.openings, 'investor') + prior
  const payments = listPayments(db, { partyId: investorId, account: 'investor', from, to })
  const profits = listProfits(db, investorId, start, to)
  const receivedPaisa = payments.filter((p) => p.direction === 'received').reduce((n, p) => n + p.amountPaisa, 0)
  const paidPaisa = payments.filter((p) => p.direction === 'paid').reduce((n, p) => n + p.amountPaisa, 0)
  const profitOwedPaisa = profits.reduce((n, x) => n + x.amountPaisa, 0)
  return {
    investor,
    from: start,
    to: toDate ?? null,
    purchases,
    investedPaisa: purchases.reduce((n, r) => n + r.amountPaisa, 0),
    payments,
    profits,
    receivedFor: receivedForRows(db, investorId),
    openingPaisa,
    receivedPaisa,
    profitOwedPaisa,
    paidPaisa,
    closingPaisa: openingPaisa + paidPaisa - receivedPaisa - profitOwedPaisa
  }
}
