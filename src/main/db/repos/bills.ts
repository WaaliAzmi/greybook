import type Database from 'better-sqlite3'
import {
  billNoText,
  type Bill,
  type BillCandidates,
  type BillFilter,
  type BillLine,
  type PageOf,
  type PageQuery,
  type TradeKind
} from '@shared/types'
import { cleanPageQuery } from '@shared/validation'
import { listEntries } from './entries'

/**
 * The entries on bill `b`: a Reference bill takes the party's rated entries with that Reference
 * (so later waves join it); a picked bill takes the entries linked to it (all of them once it is
 * cancelled, so a cancelled bill still shows what it held).
 */
const LINES_OF_BILL = `((b.reference IS NOT NULL AND e.kind = b.kind AND e.party_id = b.party_id
      AND e.reference = b.reference COLLATE NOCASE AND e.rate_paisa IS NOT NULL)
   OR (b.reference IS NULL AND EXISTS (SELECT 1 FROM bill_entries x
      WHERE x.bill_id = b.id AND x.entry_id = e.id AND (x.active = 1 OR b.cancelled_at IS NOT NULL))))`

interface BillRow {
  id: number
  kind: TradeKind
  number: number
  party_id: number
  party_name: string
  reference: string | null
  date: string
  revised_at: string | null
  cancelled_at: string | null
  created_at: string
  n: number
  net: number
  ex: number
  gst: number
  inc: number
}

const SELECT = `SELECT b.*, p.name AS party_name, COUNT(e.id) AS n,
    COALESCE(SUM(e.net_meters_cm), 0) AS net, COALESCE(SUM(e.amount_ex_gst_paisa), 0) AS ex,
    COALESCE(SUM(e.gst_amount_paisa), 0) AS gst, COALESCE(SUM(e.amount_inc_gst_paisa), 0) AS inc
  FROM bills b
  JOIN parties p ON p.id = b.party_id
  LEFT JOIN trade_entries e ON ${LINES_OF_BILL}`

const mapBill = (r: BillRow): Bill => ({
  id: r.id,
  kind: r.kind,
  number: r.number,
  billNo: billNoText(r.kind, r.number),
  partyId: r.party_id,
  partyName: r.party_name,
  reference: r.reference,
  date: r.date,
  revisedAt: r.revised_at,
  cancelledAt: r.cancelled_at,
  createdAt: r.created_at,
  lineCount: r.n,
  totals: { netMetersCm: r.net, amountExGstPaisa: r.ex, gstAmountPaisa: r.gst, amountIncGstPaisa: r.inc }
})

export function getBill(db: Database.Database, id: number): Bill | null {
  const r = db.prepare(`${SELECT} WHERE b.id = ? GROUP BY b.id`).get(id) as BillRow | undefined
  return r ? mapBill(r) : null
}

export function billLines(db: Database.Database, billId: number): BillLine[] {
  const rows = db
    .prepare(
      `SELECT e.*, q.name AS quality_name FROM bills b
       JOIN trade_entries e ON ${LINES_OF_BILL}
       LEFT JOIN qualities q ON q.id = e.quality_id
       WHERE b.id = ? ORDER BY e.date, e.id`
    )
    .all(billId) as {
    id: number
    date: string
    temp_slip_date: string | null
    original_slip_date: string | null
    reference: string | null
    lot_no: number | null
    po: string | null
    quality_name: string | null
    meters_cm: number
    l_short_cm: number
    rejection_cm: number
    net_meters_cm: number
    rate_paisa: number
    gst_rate_bp: number
    amount_ex_gst_paisa: number
    gst_amount_paisa: number
    amount_inc_gst_paisa: number
  }[]
  return rows.map((r) => ({
    entryId: r.id,
    date: r.date,
    tempSlipDate: r.temp_slip_date,
    originalSlipDate: r.original_slip_date,
    reference: r.reference,
    lotNo: r.lot_no,
    po: r.po,
    qualityName: r.quality_name,
    metersCm: r.meters_cm,
    lShortCm: r.l_short_cm,
    rejectionCm: r.rejection_cm,
    netMetersCm: r.net_meters_cm,
    ratePaisa: r.rate_paisa,
    gstRateBp: r.gst_rate_bp,
    amountExGstPaisa: r.amount_ex_gst_paisa,
    gstAmountPaisa: r.gst_amount_paisa,
    amountIncGstPaisa: r.amount_inc_gst_paisa
  }))
}

/** Bills by date (oldest first unless sorted newest first). Search matches a bill no. ("S-12", "12"), a party or a Reference. */
export function listBills(db: Database.Database, f: BillFilter & Partial<PageQuery>): PageOf<Bill> {
  const q = cleanPageQuery(f)
  const where = ['1 = 1']
  if (f.kind) where.push('b.kind = @kind')
  if (f.partyId) where.push('b.party_id = @partyId')
  if (!f.includeCancelled) where.push('b.cancelled_at IS NULL')
  const search = f.search?.trim() ?? ''
  const digits = /^[sp]?-?\s*0*(\d+)$/i.exec(search)
  if (search) where.push(`(b.number = @num OR b.reference LIKE @like ESCAPE '\\' OR p.name LIKE @like ESCAPE '\\')`)
  const params = {
    kind: f.kind ?? null,
    partyId: f.partyId ?? null,
    num: digits ? Number(digits[1]) : -1,
    like: `%${search.replace(/[\\%_]/g, (c) => '\\' + c)}%`
  }
  const sql = where.join(' AND ')
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM bills b JOIN parties p ON p.id = b.party_id WHERE ${sql}`).get(params) as { n: number }).n
  const dir = q.sort === 'asc' ? 'ASC' : 'DESC'
  const rows = db
    .prepare(`${SELECT} WHERE ${sql} GROUP BY b.id ORDER BY b.date ${dir}, b.kind, b.number ${dir} LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit: q.pageSize, offset: q.offset }) as BillRow[]
  return { rows: rows.map(mapBill), total, page: q.page, pageSize: q.pageSize, totals: null }
}

export function nextNumber(db: Database.Database, kind: TradeKind): number {
  return (db.prepare('SELECT COALESCE(MAX(number), 0) + 1 AS n FROM bills WHERE kind = ?').get(kind) as { n: number }).n
}

/** The open bill of a party's Reference, if any. */
export function openReferenceBill(db: Database.Database, kind: TradeKind, partyId: number, reference: string): Bill | null {
  const r = db
    .prepare(
      `SELECT id FROM bills WHERE kind = ? AND party_id = ? AND reference = ? COLLATE NOCASE AND cancelled_at IS NULL`
    )
    .get(kind, partyId, reference) as { id: number } | undefined
  return r ? getBill(db, r.id) : null
}

export function insertBill(
  db: Database.Database,
  b: { kind: TradeKind; number: number; partyId: number; reference: string | null; date: string },
  entryIds: number[],
  userId: number | null
): number {
  const id = Number(
    db
      .prepare(
        `INSERT INTO bills (kind, number, party_id, reference, date, created_by)
         VALUES (@kind, @number, @partyId, @reference, @date, @userId)`
      )
      .run({ ...b, userId }).lastInsertRowid
  )
  const link = db.prepare('INSERT INTO bill_entries (bill_id, entry_id) VALUES (?, ?)')
  for (const e of entryIds) link.run(id, e)
  return id
}

export function cancelBill(db: Database.Database, id: number): void {
  db.prepare(`UPDATE bills SET cancelled_at = datetime('now','localtime') WHERE id = ?`).run(id)
  db.prepare('UPDATE bill_entries SET active = 0 WHERE bill_id = ?').run(id)
}

/** An open bill's entries changed after it was made. */
export function markRevised(db: Database.Database, ids: (number | null)[]): void {
  const stmt = db.prepare(`UPDATE bills SET revised_at = datetime('now','localtime') WHERE id = ? AND cancelled_at IS NULL`)
  for (const id of new Set(ids)) if (id) stmt.run(id)
}

/** The open bill a party's Reference would put an entry on (rated entries only). */
export function referenceBillId(db: Database.Database, kind: TradeKind, partyId: number, reference: string | null): number | null {
  if (!reference) return null
  return openReferenceBill(db, kind, partyId, reference)?.id ?? null
}

/** A party's References and the rated entries without one that are not billed yet. */
export function billCandidates(db: Database.Database, kind: TradeKind, partyId: number): BillCandidates {
  const refs = db
    .prepare(
      `SELECT MIN(e.reference) AS reference, COUNT(*) AS n,
         SUM(CASE WHEN e.rate_paisa IS NULL THEN 1 ELSE 0 END) AS unrated,
         COALESCE(SUM(e.amount_inc_gst_paisa), 0) AS inc
       FROM trade_entries e
       WHERE e.kind = @kind AND e.party_id = @partyId AND e.reference IS NOT NULL
       GROUP BY e.reference COLLATE NOCASE ORDER BY MIN(e.date) DESC`
    )
    .all({ kind, partyId }) as { reference: string; n: number; unrated: number; inc: number }[]
  const entries = listEntries(db, { kind, partyId }).filter((e) => !e.reference && e.ratePaisa !== null && !e.billId)
  return {
    references: refs.map((r) => {
      const bill = openReferenceBill(db, kind, partyId, r.reference)
      return {
        reference: r.reference,
        entryCount: r.n,
        unratedCount: r.unrated,
        amountIncGstPaisa: r.inc,
        bill: bill ? { id: bill.id, billNo: bill.billNo } : null
      }
    }),
    entries
  }
}
