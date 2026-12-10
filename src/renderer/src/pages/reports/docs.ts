/** Turn report data into ReportDocs. The same doc is shown on screen, printed and exported. */
import { formatDate } from '@shared/dates'
import { formatRs } from '@shared/money'
import { col, type ReportDoc, type ReportRow, type ReportSection } from '@shared/report'
import {
  PAYMENT_MODE_LABEL,
  type Payment,
  type PaymentDirection,
  type InvestorReport,
  type LotReport,
  type OutstandingReport,
  type PartyLedgerReport,
  type PaymentsLedgerReport,
  type TradeEntry,
  type TradeKind
} from '@shared/types'

const range = (from: string, to: string): string => `${formatDate(from)} to ${formatDate(to)}`
const stampName = (s: string): string => s.replace(/-/g, '')
const sum = <T>(rows: T[], f: (r: T) => number): number => rows.reduce((n, r) => n + f(r), 0)

/** "Period: …" for an optional date range; null when there's no limit at all. */
export function periodText(from: string | null | undefined, to: string | null | undefined): string | null {
  if (from && to) return `Period: ${range(from, to)}`
  if (from) return `From ${formatDate(from)}`
  if (to) return `Up to ${formatDate(to)}`
  return null
}
/** The same range for a file name: "20260401-20261210", "to 20261210", or "all". */
const rangeStamp = (from: string | null | undefined, to: string | null | undefined): string =>
  from && to ? `${stampName(from)}-${stampName(to)}` : from ? `from ${stampName(from)}` : to ? `to ${stampName(to)}` : 'all'

/** The tag beside a Lot No. when it's paid in full: purchases (and payments paid) "Paid", sales "Received". */
export const paidTag = (kindOrDirection: TradeKind | PaymentDirection): string =>
  kindOrDirection === 'purchase' || kindOrDirection === 'paid' ? 'Paid' : 'Received'

/**
 * Remarks, plus what an investor payment paid was against:
 * "Profit share · against 10 Dec 2026 received Rs 500,000".
 */
export function paymentForText(p: Payment): string | null {
  if (!p.againstPayment) return p.remarks
  const a = p.againstPayment
  const against = `against ${formatDate(a.date)} received ${formatRs(a.amountPaisa)}${a.remarks ? ` (${a.remarks})` : ''}`
  return p.remarks ? `${p.remarks} · ${against}` : against
}

/* ---------- Party ledger ---------- */

export function partyLedgerDoc(r: PartyLedgerReport): ReportDoc {
  // Filtered to one quality: only that quality's sales/purchases. Payments and the account
  // balance cover all qualities, so the balance-only parts are left out.
  const filtered = r.qualityName !== null
  const allColumns = [
    col('date', 'Date', 'date'),
    col('type', 'Type'),
    col('lot', 'Lot No.', 'int'),
    col('po', 'PO'),
    col('quality', 'Quality'),
    col('meters', 'Meters', 'meters'),
    col('rej', 'Rejection', 'meters'),
    col('lshort', 'L-Short', 'meters'),
    col('net', 'Net Meters', 'meters'),
    col('rate', 'Rate', 'money'),
    col('ex', 'Amount w/o GST', 'money'),
    col('gst', 'GST', 'money'),
    col('inc', 'Amount with GST', 'money'),
    col('pay', 'Payment Mode/Ref'),
    col('dr', 'Debit', 'money'),
    col('cr', 'Credit', 'money'),
    col('bal', 'Balance', 'balance')
  ]
  const columns = filtered ? allColumns.filter((c) => c.key !== 'pay' && c.key !== 'bal') : allColumns
  const opening: ReportRow = { style: 'bold', cells: { date: r.from, type: 'Opening Balance', bal: r.openingPaisa } }
  const closing: ReportRow = { style: 'bold', cells: { date: r.to, type: 'Closing Balance', bal: r.closingPaisa } }
  const rows: ReportRow[] = [
    ...(filtered ? [] : [opening]),
    ...r.rows.map(
      (x): ReportRow => ({
        tags:
          x.lotPaid && x.lotNo !== null
            ? { lot: paidTag(x.type === 'Purchase' ? 'purchase' : x.type === 'Sale' ? 'sale' : x.debitPaisa > 0 ? 'paid' : 'received') }
            : undefined,
        cells: {
          date: x.date,
          type: x.type,
          lot: x.lotNo,
          po: x.po,
          quality: x.quality,
          meters: x.metersCm,
          lshort: x.lShortCm,
          rej: x.rejectionCm,
          net: x.netMetersCm,
          rate: x.ratePaisa,
          ex: x.amountExGstPaisa,
          gst: x.gstAmountPaisa || null,
          inc: x.amountIncGstPaisa,
          pay: x.paymentInfo,
          dr: x.debitPaisa || null,
          cr: x.creditPaisa || null,
          bal: x.balancePaisa
        }
      })
    ),
    {
      style: 'bold',
      cells: {
        type: 'Total',
        meters: r.totals.metersCm,
        lshort: r.totals.lShortCm,
        rej: r.totals.rejectionCm,
        net: r.totals.netMetersCm,
        ex: r.totals.amountExGstPaisa,
        gst: r.totals.gstAmountPaisa,
        inc: r.totals.amountIncGstPaisa,
        dr: r.totals.debitPaisa,
        cr: r.totals.creditPaisa
      }
    },
    ...(filtered ? [] : [closing])
  ]
  const p = r.party
  return {
    title: 'Party Ledger',
    subtitle: [
      `${p.name}${p.phone ? ' · ' + p.phone : ''}${p.ntnGst ? ' · NTN/GST ' + p.ntnGst : ''}`,
      periodText(r.from, r.to) ?? '',
      ...(filtered ? [`Quality: ${r.qualityName}`] : [])
    ].filter(Boolean),
    landscape: true,
    sections: [{ columns, rows, emptyText: filtered ? 'No sales or purchases of this quality in this period' : undefined }],
    notes: filtered
      ? [
          'Showing sales and purchases of this quality only. Payments and the opening/closing balance cover all qualities, so they are not shown. Clear the Quality filter to see the full account with balances.'
        ]
      : undefined,
    fileName: `Ledger ${p.name}${filtered ? ' ' + r.qualityName : ''} ${rangeStamp(r.from, r.to)}`
  }
}

/* ---------- Sales / Purchase register ---------- */

export function registerDoc(
  kind: TradeKind,
  entries: TradeEntry[],
  from: string | null,
  to: string | null,
  filterText: string[]
): ReportDoc {
  const isSale = kind === 'sale'
  const columns = [
    col('date', 'Date', 'date'),
    col('lot', 'Lot No.', 'int'),
    ...(isSale ? [col('po', 'PO')] : []),
    col('party', isSale ? 'Customer' : 'Supplier'),
    col('quality', 'Quality'),
    col('meters', 'Meters', 'meters'),
    col('rej', 'Rejection', 'meters'),
    col('lshort', 'L-Short', 'meters'),
    col('net', 'Net Meters', 'meters'),
    col('rate', 'Rate', 'money'),
    col('gstp', 'GST %', 'percent'),
    col('ex', 'Amount w/o GST', 'money'),
    col('gst', 'GST', 'money'),
    col('inc', 'Amount with GST', 'money'),
    col('remarks', 'Remarks')
  ]
  const rows = entries.map(
    (e): ReportRow => ({
      tags: e.paidInFull ? { lot: paidTag(kind) } : undefined,
      cells: {
        date: e.date,
        lot: e.lotNo,
        po: e.po,
        party: e.partyName,
        quality: e.qualityName,
        meters: e.metersCm,
        lshort: e.lShortCm,
        rej: e.rejectionCm,
        net: e.netMetersCm,
        rate: e.ratePaisa,
        gstp: e.gstApplicable ? e.gstRateBp : null,
        ex: e.amountExGstPaisa,
        gst: e.gstApplicable ? e.gstAmountPaisa : null,
        inc: e.amountIncGstPaisa,
        remarks: e.remarks
      }
    })
  )
  const title = isSale ? 'Sales Register' : 'Purchase Register'
  return {
    title,
    subtitle: [periodText(from, to) ?? 'All entries', ...filterText],
    landscape: true,
    sections: [
      {
        columns,
        rows,
        emptyText: 'No entries',
        totals: {
          cells: {
            party: `Total (${entries.length})`,
            meters: sum(entries, (e) => e.metersCm),
            lshort: sum(entries, (e) => e.lShortCm),
            rej: sum(entries, (e) => e.rejectionCm),
            net: sum(entries, (e) => e.netMetersCm),
            ex: sum(entries, (e) => e.amountExGstPaisa),
            gst: sum(entries, (e) => e.gstAmountPaisa),
            inc: sum(entries, (e) => e.amountIncGstPaisa)
          }
        }
      }
    ],
    fileName: `${title} ${rangeStamp(from, to)}`
  }
}

/* ---------- Payments ledger ---------- */

export function paymentsLedgerDoc(r: PaymentsLedgerReport, filterText: string[]): ReportDoc {
  const main: ReportSection = {
    columns: [
      col('date', 'Date', 'date'),
      col('dir', 'Type'),
      col('party', 'Party'),
      col('mode', 'Mode'),
      col('ref', 'Reference / Cheque No.'),
      col('lot', 'Against Lot', 'int'),
      col('pct', '%', 'percent'),
      col('remarks', 'Remarks'),
      col('rcv', 'Received', 'money'),
      col('paid', 'Paid', 'money')
    ],
    rows: r.payments.map((p) => ({
      tags: p.lotPaidInFull && p.againstLotNo !== null ? { lot: paidTag(p.direction) } : undefined,
      cells: {
        date: p.date,
        dir: p.direction === 'received' ? 'Received' : 'Paid',
        party: p.partyName,
        mode: PAYMENT_MODE_LABEL[p.mode],
        ref: p.reference,
        lot: p.againstLotNo,
        pct: p.percentBp,
        remarks: paymentForText(p),
        rcv: p.direction === 'received' ? p.amountPaisa : null,
        paid: p.direction === 'paid' ? p.amountPaisa : null
      }
    })),
    totals: { cells: { party: `Total (${r.payments.length})`, rcv: r.totalReceivedPaisa, paid: r.totalPaidPaisa } },
    emptyText: 'No payments'
  }
  const byMode: ReportSection = {
    heading: 'Totals by Mode',
    columns: [col('mode', 'Mode'), col('rcv', 'Received', 'money'), col('paid', 'Paid', 'money'), col('net', 'Net (Received − Paid)', 'money')],
    rows: r.byMode.map((m) => ({
      cells: { mode: PAYMENT_MODE_LABEL[m.mode], rcv: m.receivedPaisa, paid: m.paidPaisa, net: m.receivedPaisa - m.paidPaisa }
    })),
    totals: {
      cells: {
        mode: 'Total',
        rcv: r.totalReceivedPaisa,
        paid: r.totalPaidPaisa,
        net: r.totalReceivedPaisa - r.totalPaidPaisa
      }
    }
  }
  return {
    title: 'Payments Ledger',
    subtitle: [periodText(r.from, r.to) ?? 'All payments', ...filterText],
    landscape: true,
    sections: [main, byMode],
    fileName: `Payments Ledger ${rangeStamp(r.from, r.to)}`
  }
}

/* ---------- Outstanding summary ---------- */

export function outstandingDoc(r: OutstandingReport, hideZero: boolean): ReportDoc {
  if (r.qualityName !== null) return qualityBillingDoc(r, r.qualityName)
  // investors have their own section: their balance is capital, not trade
  const traders = r.rows.filter((x) => x.type !== 'investor')
  const investors = r.rows.filter((x) => x.type === 'investor' && (!hideZero || x.balancePaisa !== 0))
  const recv = traders.filter((x) => x.balancePaisa > 0 || (!hideZero && x.balancePaisa === 0 && x.type !== 'supplier'))
  const pay = traders.filter((x) => x.balancePaisa < 0 || (!hideZero && x.balancePaisa === 0 && x.type === 'supplier'))

  // "Contra" = entries on the opposite side, only for parties set up as Both.
  const recvRows = recv.map((x) => ({
    x,
    billed: x.salesPaisa,
    paid: x.receivedPaisa,
    contra: x.paidPaisa - x.purchasesPaisa,
    bal: x.balancePaisa
  }))
  const payRows = pay.map((x) => ({
    x,
    billed: x.purchasesPaisa,
    paid: x.paidPaisa,
    contra: x.receivedPaisa - x.salesPaisa,
    bal: -x.balancePaisa
  }))

  const section = (
    heading: string,
    rows: typeof recvRows,
    paidHeader: string,
    balanceHeader: string
  ): ReportSection => {
    const showContra = rows.some((r) => r.contra !== 0)
    return {
      heading,
      columns: [
        col('name', 'Party'),
        col('phone', 'Phone'),
        col('opening', 'Opening', 'balance'),
        col('billed', 'Total Billed', 'money'),
        col('paid', paidHeader, 'money'),
        ...(showContra ? [col('contra', 'Contra (net)', 'money')] : []),
        col('bal', balanceHeader, 'money')
      ],
      rows: rows.map((r) => ({
        cells: {
          name: r.x.name,
          phone: r.x.phone,
          opening: r.x.openingPaisa,
          billed: r.billed,
          paid: r.paid,
          contra: r.contra || null,
          bal: r.bal
        }
      })),
      totals: {
        cells: {
          name: `Total (${rows.length})`,
          billed: sum(rows, (r) => r.billed),
          paid: sum(rows, (r) => r.paid),
          contra: sum(rows, (r) => r.contra) || null,
          bal: sum(rows, (r) => r.bal)
        }
      },
      emptyText: 'None'
    }
  }

  const totalRecv = sum(recvRows, (r) => r.bal)
  const totalPay = sum(payRows, (r) => r.bal)
  const investorSection: ReportSection = {
    heading: 'Investors (capital)',
    columns: [
      col('name', 'Investor'),
      col('phone', 'Phone'),
      col('opening', 'Opening', 'balance'),
      col('rcv', 'Capital Received', 'money'),
      col('paid', 'Paid Back', 'money'),
      col('bal', 'Balance', 'balance')
    ],
    rows: investors.map((x) => ({
      cells: { name: x.name, phone: x.phone, opening: x.openingPaisa, rcv: x.receivedPaisa, paid: x.paidPaisa, bal: x.balancePaisa }
    })),
    totals: {
      cells: {
        name: `Total (${investors.length})`,
        rcv: sum(investors, (x) => x.receivedPaisa),
        paid: sum(investors, (x) => x.paidPaisa),
        bal: sum(investors, (x) => x.balancePaisa)
      }
    },
    emptyText: 'None'
  }
  return {
    title: 'Outstanding Summary',
    subtitle: [`As of ${formatDate(r.asOf)}`],
    landscape: false,
    sections: [
      section('Receivables (parties owe us)', recvRows, 'Total Received', 'Balance Receivable'),
      section('Payables (we owe parties)', payRows, 'Total Paid', 'Balance Payable'),
      ...(investors.length ? [investorSection] : [])
    ],
    notes: [
      `Total receivable: ${formatRs(totalRecv)} · Total payable: ${formatRs(totalPay)} · Net: ${formatRs(totalRecv - totalPay)}`,
      'Balances include opening balances. "Contra" is the net of entries on the other side for parties set up as Both.',
      ...(investors.length ? ["Investors' balances (Cr = capital we owe them) are not included in the totals above."] : [])
    ],
    fileName: `Outstanding ${stampName(r.asOf)}`
  }
}

/**
 * Outstanding Summary filtered to one quality: what each party was billed in that quality.
 * Payments and opening balances are not recorded per quality, so there is no paid/balance here.
 */
function qualityBillingDoc(r: OutstandingReport, qualityName: string): ReportDoc {
  const section = (heading: string, side: 'sales' | 'purchases'): ReportSection => {
    const pick = (x: (typeof r.qualityRows)[number]) =>
      side === 'sales'
        ? { net: x.salesNetMetersCm, ex: x.salesExGstPaisa, inc: x.salesPaisa }
        : { net: x.purchasesNetMetersCm, ex: x.purchasesExGstPaisa, inc: x.purchasesPaisa }
    const rows = r.qualityRows.map((x) => ({ x, v: pick(x) })).filter((y) => y.v.inc !== 0 || y.v.net !== 0)
    return {
      heading,
      columns: [
        col('name', 'Party'),
        col('phone', 'Phone'),
        col('net', 'Net Meters', 'meters'),
        col('ex', 'Amount w/o GST', 'money'),
        col('inc', 'Total Billed', 'money')
      ],
      rows: rows.map(({ x, v }) => ({ cells: { name: x.name, phone: x.phone, net: v.net, ex: v.ex, inc: v.inc } })),
      totals: {
        cells: {
          name: `Total (${rows.length})`,
          net: sum(rows, (y) => y.v.net),
          ex: sum(rows, (y) => y.v.ex),
          inc: sum(rows, (y) => y.v.inc)
        }
      },
      emptyText: 'None'
    }
  }
  return {
    title: 'Outstanding Summary',
    subtitle: [`As of ${formatDate(r.asOf)}`, `Quality: ${qualityName}`],
    landscape: false,
    sections: [
      section('Customers — sold in this quality', 'sales'),
      section('Suppliers — bought in this quality', 'purchases')
    ],
    notes: [
      'Showing what each party was billed in this quality. Payments and opening balances are not recorded per quality, so paid amounts and balances are not shown. Clear the Quality filter to see what each party owes.'
    ],
    fileName: `Outstanding ${qualityName} ${stampName(r.asOf)}`
  }
}

/* ---------- Lot report ---------- */

export function lotDoc(r: LotReport): ReportDoc {
  const side = (kind: TradeKind, entries: TradeEntry[]): ReportSection => ({
    heading: kind === 'purchase' ? 'Purchase' : 'Sale',
    columns: [
      col('date', 'Date', 'date'),
      col('party', kind === 'purchase' ? 'Supplier' : 'Customer'),
      ...(kind === 'sale' ? [col('po', 'PO')] : []),
      col('quality', 'Quality'),
      col('meters', 'Meters', 'meters'),
      col('rej', 'Rejection', 'meters'),
      col('lshort', 'L-Short', 'meters'),
      col('net', 'Net Meters', 'meters'),
      col('rate', 'Rate', 'money'),
      col('ex', 'Amount w/o GST', 'money'),
      col('inc', 'Amount with GST', 'money')
    ],
    rows: entries.map((e) => ({
      tags: e.paidInFull ? { party: paidTag(kind) } : undefined,
      cells: {
        date: e.date,
        party: e.partyName,
        quality: e.qualityName,
        po: e.po,
        meters: e.metersCm,
        lshort: e.lShortCm,
        rej: e.rejectionCm,
        net: e.netMetersCm,
        rate: e.ratePaisa,
        ex: e.amountExGstPaisa,
        inc: e.amountIncGstPaisa
      }
    })),
    totals: {
      cells: {
        party: 'Total',
        meters: sum(entries, (e) => e.metersCm),
        lshort: sum(entries, (e) => e.lShortCm),
        rej: sum(entries, (e) => e.rejectionCm),
        net: sum(entries, (e) => e.netMetersCm),
        ex: sum(entries, (e) => e.amountExGstPaisa),
        inc: sum(entries, (e) => e.amountIncGstPaisa)
      }
    },
    emptyText: kind === 'purchase' ? 'No purchase for this lot' : 'No sales for this lot'
  })

  const pNet = sum(r.purchases, (e) => e.netMetersCm)
  const sNet = sum(r.sales, (e) => e.netMetersCm)
  const pMeters = sum(r.purchases, (e) => e.metersCm)
  const sMeters = sum(r.sales, (e) => e.metersCm)
  const pEx = sum(r.purchases, (e) => e.amountExGstPaisa)
  const sEx = sum(r.sales, (e) => e.amountExGstPaisa)
  const pInc = sum(r.purchases, (e) => e.amountIncGstPaisa)
  const sInc = sum(r.sales, (e) => e.amountIncGstPaisa)

  const summary: ReportSection = {
    heading: 'Summary',
    columns: [
      col('item', 'Item'),
      col('meters', 'Meters', 'meters'),
      col('net', 'Net Meters', 'meters'),
      col('ex', 'Amount w/o GST', 'money'),
      col('inc', 'Amount with GST', 'money')
    ],
    rows: [
      { cells: { item: 'Purchased', meters: pMeters, net: pNet, ex: pEx, inc: pInc } },
      { cells: { item: 'Sold', meters: sMeters, net: sNet, ex: sEx, inc: sInc } },
      { style: 'bold', cells: { item: 'Remaining (purchased net − sold)', net: pNet - sMeters } },
      { style: 'bold', cells: { item: 'Difference (sold − purchased)', ex: sEx - pEx, inc: sInc - pInc } }
    ]
  }

  const payments: ReportSection = {
    heading: 'Payments against this lot',
    columns: [
      col('date', 'Date', 'date'),
      col('dir', 'Type'),
      col('party', 'Party'),
      col('mode', 'Mode / Ref'),
      col('pct', '%', 'percent'),
      col('amount', 'Amount', 'money')
    ],
    rows: r.payments.map((p) => ({
      tags: p.lotPaidInFull ? { party: paidTag(p.direction) } : undefined,
      cells: {
        date: p.date,
        dir: p.direction === 'received' ? 'Received' : 'Paid',
        party: p.partyName,
        mode: p.reference ? `${PAYMENT_MODE_LABEL[p.mode]} / ${p.reference}` : PAYMENT_MODE_LABEL[p.mode],
        pct: p.percentBp,
        amount: p.amountPaisa
      }
    })),
    emptyText: 'No payments tagged with this lot'
  }

  return {
    title: `Lot Report — Lot ${r.lotNo}`,
    subtitle: r.qualityName ? [`Quality: ${r.qualityName}`] : undefined,
    landscape: true,
    sideBySide: true,
    sections: [side('purchase', r.purchases), side('sale', r.sales), summary, payments],
    notes: [
      'Remaining = purchased net meters − sold (gross) meters.',
      ...(r.qualityName
        ? ['Purchase, sale and summary show this quality only. Payments are tagged by lot, so all payments against the lot are listed.']
        : [])
    ],
    fileName: r.qualityName ? `Lot ${r.lotNo} ${r.qualityName}` : `Lot ${r.lotNo}`
  }
}

/* ---------- Investor statement ---------- */

export function investorDoc(r: InvestorReport): ReportDoc {
  const inv = r.investor
  const purchases: ReportSection = {
    heading: 'Purchases funded',
    columns: [
      col('date', 'Date', 'date'),
      col('lot', 'Lot No.', 'int'),
      col('supplier', 'Supplier'),
      col('quality', 'Quality'),
      col('net', 'Net Meters', 'meters'),
      col('total', 'Purchase Total', 'money'),
      col('share', 'Share %', 'percent'),
      col('amount', 'Investor Amount', 'money')
    ],
    rows: r.purchases.map((x) => ({
      tags: x.paidInFull ? { lot: paidTag('purchase') } : undefined,
      cells: {
        date: x.date,
        lot: x.lotNo,
        supplier: x.supplierName,
        quality: x.qualityName,
        net: x.netMetersCm,
        total: x.purchasePaisa,
        share: x.shareBp,
        amount: x.amountPaisa
      }
    })),
    totals: {
      cells: {
        supplier: `Total (${r.purchases.length})`,
        net: sum(r.purchases, (x) => x.netMetersCm),
        total: sum(r.purchases, (x) => x.purchasePaisa),
        amount: r.investedPaisa
      }
    },
    emptyText: 'No purchases attached in this period'
  }
  let balance = r.openingPaisa
  const account: ReportSection = {
    heading: 'Account',
    columns: [
      col('date', 'Date', 'date'),
      col('type', 'Type'),
      col('pay', 'Mode / Ref'),
      col('remarks', 'For'),
      col('rcv', 'Capital Received', 'money'),
      col('paid', 'Paid Back', 'money'),
      col('bal', 'Balance', 'balance')
    ],
    rows: [
      { style: 'bold', cells: { date: r.from, type: 'Opening Balance', bal: r.openingPaisa } },
      ...r.payments.map((p): ReportRow => {
        balance += p.direction === 'paid' ? p.amountPaisa : -p.amountPaisa
        return {
          cells: {
            date: p.date,
            type: p.direction === 'received' ? 'Capital received' : 'Paid back',
            pay: p.reference ? `${PAYMENT_MODE_LABEL[p.mode]} / ${p.reference}` : PAYMENT_MODE_LABEL[p.mode],
            remarks: paymentForText(p),
            rcv: p.direction === 'received' ? p.amountPaisa : null,
            paid: p.direction === 'paid' ? p.amountPaisa : null,
            bal: balance
          }
        }
      }),
      { style: 'bold', cells: { date: r.to, type: 'Closing Balance', rcv: r.receivedPaisa, paid: r.paidPaisa, bal: r.closingPaisa } }
    ]
  }
  return {
    title: 'Investor Statement',
    subtitle: [
      `${inv.name}${inv.phone ? ' · ' + inv.phone : ''}`,
      periodText(r.from, r.to) ?? 'All dates'
    ],
    landscape: false,
    sections: [purchases, account],
    notes: [
      `Invested in purchases: ${formatRs(r.investedPaisa)} · Balance: ${formatRs(Math.abs(r.closingPaisa))} ${r.closingPaisa < 0 ? 'Cr (we owe the investor)' : r.closingPaisa > 0 ? 'Dr (the investor owes us)' : ''}`,
      'Purchases show what the investor\'s money funded; they do not change the balance. The balance is capital received less what has been paid back, plus the opening balance.'
    ],
    fileName: `Investor ${inv.name} ${rangeStamp(r.from, r.to)}`
  }
}
