import type Database from 'better-sqlite3'
import type { TradeCalcResult } from '@shared/calc'
import { daysBetween } from '@shared/dates'
import { billNoText, type EntryFilter, type EntryTotals, type PageOf, type PageQuery, type TradeEntry, type TradeKind } from '@shared/types'
import { cleanPageQuery, type ParsedTradeEntry } from '@shared/validation'
import { investorsForEntries } from './investments'

interface EntryRow {
  id: number
  kind: TradeKind
  date: string
  temp_slip_date: string | null
  original_slip_date: string | null
  reference: string | null
  lot_no: number | null
  po: string | null
  party_id: number
  party_name: string
  quality_id: number | null
  quality_name: string | null
  meters_cm: number
  l_short_cm: number
  rejection_cm: number
  net_meters_cm: number
  rate_paisa: number | null
  gst_applicable: number
  gst_rate_bp: number
  amount_ex_gst_paisa: number
  gst_amount_paisa: number
  amount_inc_gst_paisa: number
  remarks: string | null
  stock_from_entry_id: number | null
  paid_in_full: number
  bill_id: number | null
  bill_number: number | null
  created_at: string
  updated_at: string
}

/** Row → entry, without investors (see withInvestors). */
export const mapEntry = (r: EntryRow): TradeEntry => ({
  id: r.id,
  kind: r.kind,
  date: r.date,
  tempSlipDate: r.temp_slip_date,
  originalSlipDate: r.original_slip_date,
  reference: r.reference,
  stockFromEntryId: r.kind === 'sale' ? (r.stock_from_entry_id ?? null) : null,
  slipDays: r.temp_slip_date && r.original_slip_date ? daysBetween(r.temp_slip_date, r.original_slip_date) : null,
  billId: r.bill_id,
  billNo: r.bill_number === null ? null : billNoText(r.kind, r.bill_number),
  lotNo: r.lot_no,
  po: r.po,
  partyId: r.party_id,
  partyName: r.party_name,
  qualityId: r.quality_id,
  qualityName: r.quality_name,
  metersCm: r.meters_cm,
  lShortCm: r.l_short_cm,
  rejectionCm: r.rejection_cm,
  netMetersCm: r.net_meters_cm,
  ratePaisa: r.rate_paisa,
  gstApplicable: r.gst_applicable === 1,
  gstRateBp: r.gst_rate_bp,
  amountExGstPaisa: r.amount_ex_gst_paisa,
  gstAmountPaisa: r.gst_amount_paisa,
  amountIncGstPaisa: r.amount_inc_gst_paisa,
  remarks: r.remarks,
  paidInFull: r.paid_in_full === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  investors: []
})

/** Fill in each purchase's investors (one query for the whole list). */
export function withInvestors(db: Database.Database, list: TradeEntry[]): TradeEntry[] {
  const purchases = list.filter((e) => e.kind === 'purchase')
  const map = investorsForEntries(db, purchases)
  return list.map((e) => (map.has(e.id) ? { ...e, investors: map.get(e.id)! } : e))
}

/**
 * 1 when payments with the entry's party against its lot ('paid' for a purchase, 'received' for a
 * sale) cover that party's total with GST on the lot; 0 otherwise, and always 0 without a lot.
 */
export const PAID_IN_FULL = `(e.lot_no IS NOT NULL AND e.rate_paisa IS NOT NULL AND
  (SELECT COALESCE(SUM(y.amount_paisa), 0) FROM payments y
    WHERE y.party_id = e.party_id AND y.against_lot_no = e.lot_no
      AND y.direction = CASE e.kind WHEN 'purchase' THEN 'paid' ELSE 'received' END)
  >= (SELECT SUM(t.amount_inc_gst_paisa) FROM trade_entries t
    WHERE t.party_id = e.party_id AND t.lot_no = e.lot_no AND t.kind = e.kind))`

/**
 * The open bill an entry is on: a bill of its Reference (rated entries only), or a bill it was
 * picked onto. `b` is the bill.
 */
export const OPEN_BILL_OF_ENTRY = `b.cancelled_at IS NULL AND (
    (b.reference IS NULL AND EXISTS (SELECT 1 FROM bill_entries x WHERE x.bill_id = b.id AND x.entry_id = e.id AND x.active = 1))
    OR (b.reference IS NOT NULL AND e.reference IS NOT NULL AND e.rate_paisa IS NOT NULL AND b.kind = e.kind
        AND b.party_id = e.party_id AND b.reference = e.reference COLLATE NOCASE))`

const SELECT = `SELECT e.*, p.name AS party_name, q.name AS quality_name, ${PAID_IN_FULL} AS paid_in_full,
    (SELECT b.id FROM bills b WHERE ${OPEN_BILL_OF_ENTRY} LIMIT 1) AS bill_id,
    (SELECT b.number FROM bills b WHERE ${OPEN_BILL_OF_ENTRY} LIMIT 1) AS bill_number
  FROM trade_entries e
  JOIN parties p ON p.id = e.party_id
  LEFT JOIN qualities q ON q.id = e.quality_id`

function entryWhere(f: EntryFilter): { sql: string; params: Record<string, unknown> } {
  const where = ['e.kind = @kind']
  if (f.from) where.push('e.date >= @from')
  if (f.to) where.push('e.date <= @to')
  if (f.partyId) where.push('e.party_id = @partyId')
  if (f.lotNo) where.push('e.lot_no = @lotNo')
  if (f.noLot) where.push('e.lot_no IS NULL')
  if (f.qualityId) where.push('e.quality_id = @qualityId')
  if (f.investorId) {
    where.push('EXISTS (SELECT 1 FROM purchase_investors x WHERE x.entry_id = e.id AND x.investor_id = @investorId)')
  }
  if (f.unfunded) {
    where.push('COALESCE((SELECT SUM(x.share_bp) FROM purchase_investors x WHERE x.entry_id = e.id), 0) < 10000')
  }
  if (f.paid === 'full') where.push(`${PAID_IN_FULL} = 1`)
  if (f.paid === 'notFull') where.push(`${PAID_IN_FULL} = 0`)
  if (f.reference) where.push('e.reference = @reference COLLATE NOCASE')
  if (f.awaiting) where.push('e.original_slip_date IS NULL')
  return {
    sql: where.join(' AND '),
    params: {
      kind: f.kind,
      from: f.from ?? null,
      to: f.to ?? null,
      partyId: f.partyId ?? null,
      lotNo: f.lotNo ?? null,
      qualityId: f.qualityId ?? null,
      investorId: f.investorId ?? null,
      reference: f.reference?.trim().replace(/\s+/g, ' ') ?? null
    }
  }
}

export function listEntries(db: Database.Database, f: EntryFilter): TradeEntry[] {
  const w = entryWhere(f)
  const rows = db.prepare(`${SELECT} WHERE ${w.sql} ORDER BY e.date, e.id`).all(w.params)
  return withInvestors(db, (rows as EntryRow[]).map(mapEntry))
}

/** One batch of entries by date (ties by entry order), with the count and totals of every match. */
export function listEntriesPage(
  db: Database.Database,
  f: EntryFilter & Partial<PageQuery>
): PageOf<TradeEntry, EntryTotals> {
  const q = cleanPageQuery(f)
  const w = entryWhere(f)
  const agg = db
    .prepare(
      `SELECT COUNT(*) AS n,
         COALESCE(SUM(e.meters_cm), 0) AS meters, COALESCE(SUM(e.l_short_cm), 0) AS lshort,
         COALESCE(SUM(e.rejection_cm), 0) AS rej, COALESCE(SUM(e.net_meters_cm), 0) AS net,
         COALESCE(SUM(e.amount_ex_gst_paisa), 0) AS ex, COALESCE(SUM(e.gst_amount_paisa), 0) AS gst,
         COALESCE(SUM(e.amount_inc_gst_paisa), 0) AS inc
       FROM trade_entries e WHERE ${w.sql}`
    )
    .get(w.params) as { n: number; meters: number; lshort: number; rej: number; net: number; ex: number; gst: number; inc: number }
  const dir = q.sort === 'desc' ? 'DESC' : 'ASC'
  const rows = db
    .prepare(`${SELECT} WHERE ${w.sql} ORDER BY e.date ${dir}, e.id ${dir} LIMIT @limit OFFSET @offset`)
    .all({ ...w.params, limit: q.pageSize, offset: q.offset }) as EntryRow[]
  return {
    rows: withInvestors(db, rows.map(mapEntry)),
    total: agg.n,
    page: q.page,
    pageSize: q.pageSize,
    totals: {
      metersCm: agg.meters,
      lShortCm: agg.lshort,
      rejectionCm: agg.rej,
      netMetersCm: agg.net,
      amountExGstPaisa: agg.ex,
      gstAmountPaisa: agg.gst,
      amountIncGstPaisa: agg.inc
    }
  }
}

/** All purchases and sales of one party in a date range (for the party ledger). */
export function listEntriesForParty(
  db: Database.Database,
  partyId: number,
  from: string,
  to: string,
  qualityId?: number
): TradeEntry[] {
  const quality = qualityId ? ' AND e.quality_id = @qualityId' : ''
  const rows = db
    .prepare(`${SELECT} WHERE e.party_id = @partyId AND e.date BETWEEN @from AND @to${quality}`)
    .all({ partyId, from, to, qualityId: qualityId ?? null })
  return (rows as EntryRow[]).map(mapEntry)
}

export function listEntriesByLot(db: Database.Database, lotNo: number, qualityId?: number): TradeEntry[] {
  const rows = qualityId
    ? db.prepare(`${SELECT} WHERE e.lot_no = ? AND e.quality_id = ? ORDER BY e.date, e.id`).all(lotNo, qualityId)
    : db.prepare(`${SELECT} WHERE e.lot_no = ? ORDER BY e.date, e.id`).all(lotNo)
  return withInvestors(db, (rows as EntryRow[]).map(mapEntry))
}

export function getEntry(db: Database.Database, id: number): TradeEntry | null {
  const r = db.prepare(`${SELECT} WHERE e.id = ?`).get(id) as EntryRow | undefined
  return r ? withInvestors(db, [mapEntry(r)])[0]! : null
}

const params = (e: ParsedTradeEntry, c: TradeCalcResult) => ({
  kind: e.kind,
  date: e.date,
  tempSlipDate: e.tempSlipDate,
  originalSlipDate: e.originalSlipDate,
  reference: e.reference,
  lotNo: e.lotNo,
  po: e.kind === 'sale' ? e.po : null,
  partyId: e.partyId,
  qualityId: e.qualityId,
  metersCm: e.metersCm,
  lShortCm: e.lShortCm,
  rejectionCm: e.rejectionCm,
  netMetersCm: c.netMetersCm,
  ratePaisa: e.ratePaisa,
  gstApplicable: e.gstApplicable ? 1 : 0,
  gstRateBp: e.gstApplicable ? e.gstRateBp : 0,
  amountExGst: c.amountExGstPaisa,
  gstAmount: c.gstAmountPaisa,
  amountIncGst: c.amountIncGstPaisa,
  remarks: e.remarks,
  stockFrom: e.kind === 'sale' ? (e.stockFromEntryId ?? null) : null,
  /** omitted on update = leave it as it is */
  keepStockFrom: e.kind === 'sale' && e.stockFromEntryId === undefined ? 1 : 0
})

export function insertEntry(db: Database.Database, e: ParsedTradeEntry, c: TradeCalcResult, userId: number | null): TradeEntry {
  const info = db
    .prepare(
      `INSERT INTO trade_entries (kind, date, temp_slip_date, original_slip_date, reference, lot_no, po, party_id, quality_id, meters_cm, l_short_cm, rejection_cm,
         net_meters_cm, rate_paisa, gst_applicable, gst_rate_bp, amount_ex_gst_paisa, gst_amount_paisa,
         amount_inc_gst_paisa, remarks, stock_from_entry_id, save_key, created_by)
       VALUES (@kind, @date, @tempSlipDate, @originalSlipDate, @reference, @lotNo, @po, @partyId, @qualityId, @metersCm, @lShortCm, @rejectionCm,
         @netMetersCm, @ratePaisa, @gstApplicable, @gstRateBp, @amountExGst, @gstAmount,
         @amountIncGst, @remarks, @stockFrom, @saveKey, @userId)`
    )
    .run({ ...params(e, c), saveKey: e.saveKey ?? null, userId })
  return getEntry(db, Number(info.lastInsertRowid))!
}

export function updateEntry(db: Database.Database, id: number, e: ParsedTradeEntry, c: TradeCalcResult): TradeEntry {
  db.prepare(
    `UPDATE trade_entries SET date=@date, temp_slip_date=@tempSlipDate, original_slip_date=@originalSlipDate,
       reference=@reference, lot_no=@lotNo, po=@po, party_id=@partyId, quality_id=@qualityId, meters_cm=@metersCm,
       l_short_cm=@lShortCm, rejection_cm=@rejectionCm, net_meters_cm=@netMetersCm, rate_paisa=@ratePaisa,
       gst_applicable=@gstApplicable, gst_rate_bp=@gstRateBp, amount_ex_gst_paisa=@amountExGst,
       gst_amount_paisa=@gstAmount, amount_inc_gst_paisa=@amountIncGst, remarks=@remarks,
       stock_from_entry_id=CASE WHEN @keepStockFrom = 1 THEN stock_from_entry_id ELSE @stockFrom END,
       updated_at=datetime('now','localtime')
     WHERE id=@id AND kind=@kind`
  ).run({ ...params(e, c), id })
  return getEntry(db, id)!
}

export function deleteEntry(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM trade_entries WHERE id = ?').run(id)
}

export function lotInUse(db: Database.Database, kind: TradeKind, lotNo: number, excludeId?: number): boolean {
  const r = db
    .prepare('SELECT 1 FROM trade_entries WHERE kind = ? AND lot_no = ? AND id <> ? LIMIT 1')
    .get(kind, lotNo, excludeId ?? 0)
  return r !== undefined
}
