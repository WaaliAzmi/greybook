import { formatDate } from '@shared/dates'
import { col, safeFileName, type ReportColumn, type ReportDoc, type ReportRow } from '@shared/report'
import type { BillDetail, TradeKind } from '@shared/types'
import { amountInWords } from '@shared/words'

export const BILL_TITLE: Record<TradeKind, string> = { sale: 'Bill of Sale', purchase: 'Bill of Purchase' }

/**
 * A bill as a report document: printed portrait on the Settings paper, or saved as PDF.
 * The party and the bill details sit side by side, then one line per entry, the totals and the
 * amount in words. A bill always shows its entries as they are now.
 */
export function billDoc(b: BillDetail): ReportDoc {
  const isSale = b.kind === 'sale'
  const anyGst = b.lines.some((l) => l.gstAmountPaisa > 0)
  const anyPo = isSale && b.lines.some((l) => l.po)
  const anyLot = b.lines.some((l) => l.lotNo !== null)
  const waiting = b.lines.filter((l) => l.originalSlipDate === null).length

  const party: ReportRow[] = [
    { cells: { k: 'Name', v: b.party.name }, style: 'bold' },
    { cells: { k: 'Address', v: b.party.address } },
    { cells: { k: 'Phone', v: b.party.phone } },
    { cells: { k: 'NTN / GST', v: b.party.ntnGst } }
  ]
  const details: ReportRow[] = [
    { cells: { k: 'Bill No.', v: b.billNo }, style: 'bold' },
    { cells: { k: 'Bill date', v: formatDate(b.date) } },
    { cells: { k: 'Reference (contract no.)', v: b.reference ?? '' } },
    {
      cells: {
        k: 'Status',
        v: b.cancelledAt
          ? `Cancelled on ${formatDate(b.cancelledAt.slice(0, 10))}`
          : b.revisedAt
            ? `Revised on ${formatDate(b.revisedAt.slice(0, 10))}`
            : 'Original'
      }
    }
  ]

  const columns: ReportColumn[] = [
    col('n', '#', 'int'),
    col('temp', 'Temp. slip', 'date'),
    col('orig', 'Original slip', 'date'),
    ...(anyLot ? [col('lot', 'Lot No.', 'int')] : []),
    ...(anyPo ? [col('po', 'PO')] : []),
    col('quality', 'Quality'),
    col('meters', 'Meters', 'meters'),
    col('rej', 'Rejection', 'meters'),
    col('ls', 'L-Short', 'meters'),
    col('net', 'Net Meters', 'meters'),
    col('rate', 'Rate', 'money'),
    col('ex', anyGst ? 'Amount w/o GST' : 'Amount', 'money'),
    ...(anyGst ? [col('gstp', 'GST %', 'percent'), col('gst', 'GST', 'money'), col('inc', 'Total', 'money')] : [])
  ]
  const rows: ReportRow[] = b.lines.map((l, i) => ({
    cells: {
      n: i + 1,
      temp: l.tempSlipDate,
      orig: l.originalSlipDate,
      lot: l.lotNo,
      po: l.po,
      quality: l.qualityName,
      meters: l.metersCm,
      rej: l.rejectionCm,
      ls: l.lShortCm,
      net: l.netMetersCm,
      rate: l.ratePaisa,
      ex: l.amountExGstPaisa,
      gstp: l.gstAmountPaisa > 0 ? l.gstRateBp : null,
      gst: l.gstAmountPaisa > 0 ? l.gstAmountPaisa : null,
      inc: l.amountIncGstPaisa
    },
    tags: l.originalSlipDate === null ? { orig: 'Waiting' } : undefined
  }))
  const t = b.totals
  const sum = (k: 'metersCm' | 'rejectionCm' | 'lShortCm'): number => b.lines.reduce((n, l) => n + l[k], 0)

  return {
    title: BILL_TITLE[b.kind],
    subtitle: [b.billNo, formatDate(b.date)],
    landscape: false,
    sideBySide: true,
    showBusinessNtn: true,
    noExcel: true,
    sections: [
      { heading: isSale ? 'Customer' : 'Supplier', columns: [col('k', ''), col('v', '')], rows: party, hideHeader: true },
      { heading: 'Bill', columns: [col('k', ''), col('v', '')], rows: details, hideHeader: true },
      {
        heading: 'Items',
        columns,
        rows,
        emptyText: 'No entries on this bill',
        totals: {
          cells: {
            quality: 'Total',
            meters: sum('metersCm'),
            rej: sum('rejectionCm'),
            ls: sum('lShortCm'),
            net: t.netMetersCm,
            ex: t.amountExGstPaisa,
            gst: anyGst ? t.gstAmountPaisa : null,
            inc: t.amountIncGstPaisa
          }
        }
      }
    ],
    notes: [
      `Amount in words: ${amountInWords(t.amountIncGstPaisa)}`,
      ...(waiting
        ? [`${waiting} ${waiting === 1 ? 'line is' : 'lines are'} waiting for the original slip: meters as on the temporary slip.`]
        : []),
      ...(b.cancelledAt ? ['This bill is cancelled.'] : [])
    ],
    fileName: safeFileName(`Bill ${b.billNo} - ${b.partyName} - ${b.date}`)
  }
}
