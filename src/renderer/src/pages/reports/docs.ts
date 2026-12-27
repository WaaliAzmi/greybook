/** Turn report data into ReportDocs. The same doc is shown on screen, printed and exported. */
import { formatDate, formatLongDate, slipDaysOf, today } from '@shared/dates'
import { formatRs, sideText } from '@shared/money'
import { col, type ReportDoc, type ReportRow, type ReportSection } from '@shared/report'
import { hasOtherAccount } from '@shared/ledger'
import {
  BALANCE_ACCOUNT_LABEL,
  PARTY_TYPE_LABEL,
  PAYMENT_MODE_LABEL,
  partyTypesText,
  type BalanceAccount,
  type Payment,
  type PaymentDirection,
  type InvestorProfit,
  type InvestorReport,
  type ReceivedForRef,
  type LotReport,
  type OutstandingReport,
  type PartyLedgerReport,
  type PaymentsLedgerReport,
  type TradeEntry,
  type TradeKind
} from '@shared/types'

const range = (from: string, to: string): string => `${formatDate(from)} to ${formatDate(to)}`
const sum = <T>(rows: T[], f: (r: T) => number): number => rows.reduce((n, r) => n + f(r), 0)

/** "Period: …" for an optional date range; null when there's no limit at all. */
export function periodText(from: string | null | undefined, to: string | null | undefined): string | null {
  if (from && to) return `Period: ${range(from, to)}`
  if (from) return `From ${formatDate(from)}`
  if (to) return `Up to ${formatDate(to)}`
  return null
}
/** The same range for a file name: "01 Apr 2026 to 10 Dec 2026", "from …", "up to …", or "all dates". */
export const fileDates = (from: string | null | undefined, to: string | null | undefined): string =>
  from && to
    ? `${formatLongDate(from)} to ${formatLongDate(to)}`
    : from
      ? `from ${formatLongDate(from)}`
      : to
        ? `up to ${formatLongDate(to)}`
        : 'all dates'

/** "as of 17 Dec 2026" */
export const fileAsOf = (asOf: string): string => `as of ${formatLongDate(asOf)}`

/**
 * A download's name: what it is, whose it is, and for when, joined with " - ":
 * "Purchase Register - Al-Noor Mills - 01 Dec 2026 to 31 Dec 2026". Empty parts are left out.
 */
export const fileName = (...parts: (string | null | undefined | false)[]): string =>
  parts.filter((p): p is string => !!p && !!p.trim()).join(' - ')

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
    col('ref', 'Reference'),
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
        ref: { kind: x.source === 'trade' ? 'entry' : x.source, id: x.id },
        tags:
          x.lotPaid && x.lotNo !== null
            ? { lot: paidTag(x.type === 'Purchase' ? 'purchase' : x.type === 'Sale' ? 'sale' : x.debitPaisa > 0 ? 'paid' : 'received') }
            : undefined,
        cells: {
          date: x.date,
          type: x.type,
          ref: x.reference,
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
      r.account
        ? p.types.length > 1 || r.account === 'other'
          ? `Account: ${r.account === 'broker' ? PARTY_TYPE_LABEL.broker : BALANCE_ACCOUNT_LABEL[r.account]}`
          : ''
        : p.types.length > 1
          ? `All accounts together (${partyTypesText(p.types)})`
          : '',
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
    fileName: fileName('Party Ledger', p.name, r.account && p.types.length > 1 && `as ${r.account}`, filtered && r.qualityName, fileDates(r.from, r.to))
  }
}

/* ---------- Sales / Purchase register ---------- */

export function registerDoc(
  kind: TradeKind,
  entries: TradeEntry[],
  from: string | null,
  to: string | null,
  filterText: string[],
  /** whose register (a party's name), and the Reference / lot / quality it is filtered to, for the file name */
  names: { party: string | null; reference?: string | null; lot?: string | null; quality?: string | null } = { party: null }
): ReportDoc {
  const isSale = kind === 'sale'
  const asOf = today()
  const columns = [
    col('ref', 'Reference'),
    col('temp', 'Temp. slip', 'date'),
    col('orig', 'Original slip', 'date'),
    col('days', 'Days', 'int'),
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
      ref: { kind: 'entry', id: e.id },
      tags: {
        ...(e.paidInFull ? { lot: paidTag(kind) } : {}),
        ...(e.originalSlipDate === null ? { days: 'Waiting' } : {}),
        ...(e.billNo ? { ref: e.billNo } : {})
      },
      cells: {
        ref: e.reference,
        temp: e.tempSlipDate,
        orig: e.originalSlipDate,
        days: slipDaysOf(e, asOf),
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
  const waiting = entries.filter((e) => e.originalSlipDate === null).length
  const unrated = entries.filter((e) => e.ratePaisa === null).length
  return {
    title,
    notes: [
      ...(waiting ? [`${waiting} waiting for the original slip: Days is the days so far, to ${formatDate(asOf)}.`] : []),
      ...(unrated ? [`${unrated} without a rate yet: their meters count, their amount is 0 until the rate is entered.`] : [])
    ],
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
    fileName: fileName(
      title,
      names.party ?? (isSale ? 'All customers' : 'All suppliers'),
      names.reference && `Ref ${names.reference}`,
      names.lot && `Lot ${names.lot}`,
      names.quality,
      fileDates(from, to)
    )
  }
}

/* ---------- Payments ledger ---------- */

export function paymentsLedgerDoc(r: PaymentsLedgerReport, filterText: string[], party: string | null = null): ReportDoc {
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
    rows: r.payments.map((p): ReportRow => ({
      ref: { kind: 'payment', id: p.id },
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
    fileName: fileName('Payments Ledger', party ?? 'All parties', fileDates(r.from, r.to))
  }
}

/* ---------- Outstanding summary ---------- */

/** account '': each party's accounts netted into one balance; else that account of each party that has it. */
export function outstandingDoc(r: OutstandingReport, hideZero: boolean, account: '' | BalanceAccount = ''): ReportDoc {
  if (r.qualityName !== null) return qualityBillingDoc(r, r.qualityName)
  return account === '' ? combinedOutstandingDoc(r, hideZero) : perTypeOutstandingDoc(r, hideZero, account)
}

const drTotal = (balances: number[]): number => balances.reduce((n, b) => n + (b > 0 ? b : 0), 0)
const crTotal = (balances: number[]): number => balances.reduce((n, b) => n + (b < 0 ? -b : 0), 0)

/** One account of each party that has it: customers, suppliers, investors or Other. */
function perTypeOutstandingDoc(r: OutstandingReport, hideZero: boolean, account: BalanceAccount): ReportDoc {
  type Row = OutstandingReport['rows'][number]
  const has = (x: Row, t: BalanceAccount): boolean => (t === 'other' ? hasOtherAccount(x) || x.balances.other !== 0 : x.types.includes(t))
  const of = (t: BalanceAccount): Row[] => r.rows.filter((x) => has(x, t) && (!hideZero || x.balances[t] !== 0))
  const section = (
    heading: string,
    t: BalanceAccount,
    cols: { key: string; header: string; value: (x: Row) => number }[]
  ): ReportSection => {
    const rows = of(t)
    return {
      heading,
      columns: [
        col('name', 'Party'),
        col('phone', 'Phone'),
        col('opening', 'Opening', 'balance'),
        ...cols.map((c) => col(c.key, c.header, 'money')),
        col('bal', 'Balance', 'balance')
      ],
      rows: rows.map((x) => ({
        cells: {
          name: x.types.length > 1 ? `${x.name} (${partyTypesText(x.types)})` : x.name,
          phone: x.phone,
          opening: x.openings[t],
          ...Object.fromEntries(cols.map((c) => [c.key, c.value(x)])),
          bal: x.balances[t]
        }
      })),
      totals: {
        cells: {
          name: `Total (${rows.length})`,
          ...Object.fromEntries(cols.map((c) => [c.key, sum(rows, c.value)])),
          bal: sum(rows, (x) => x.balances[t])
        }
      },
      emptyText: 'None'
    }
  }
  const all = of(account).map((x) => x.balances[account])
  const dr = drTotal(all)
  const cr = crTotal(all)
  const sections: Record<BalanceAccount, ReportSection> = {
    customer: section('Customers', 'customer', [
      { key: 'billed', header: 'Total Sales', value: (x) => x.salesPaisa },
      { key: 'paid', header: 'Total Received', value: (x) => x.receivedPaisa }
    ]),
    supplier: section('Suppliers', 'supplier', [
      { key: 'billed', header: 'Total Purchases', value: (x) => x.purchasesPaisa },
      { key: 'paid', header: 'Total Paid', value: (x) => x.paidPaisa }
    ]),
    investor: section('Investors', 'investor', [
      { key: 'rcv', header: 'Received', value: (x) => x.investorReceivedPaisa },
      { key: 'profit', header: 'Profit Owed', value: (x) => x.profitOwedPaisa },
      { key: 'paid', header: 'Paid', value: (x) => x.investorPaidPaisa }
    ]),
    other: section('Other account (Other entries, payments For: Other)', 'other', [
      { key: 'dr', header: 'They owe us', value: (x) => x.otherTheyOwePaisa },
      { key: 'cr', header: 'We owe them', value: (x) => x.otherWeOwePaisa },
      { key: 'rcv', header: 'Received', value: (x) => x.otherReceivedPaisa },
      { key: 'paid', header: 'Paid', value: (x) => x.otherPaidPaisa }
    ])
  }
  return {
    title: 'Outstanding Summary',
    subtitle: [`As of ${formatDate(r.asOf)}`, `${BALANCE_ACCOUNT_LABEL[account]} account only`],
    landscape: false,
    sections: [sections[account]],
    notes: [
      `Owed to us (${sideText('Dr')}): ${formatRs(dr)} · We owe (${sideText('Cr')}): ${formatRs(cr)} · Net: ${formatRs(Math.abs(dr - cr))} ${dr - cr > 0 ? sideText('Dr') : dr - cr < 0 ? sideText('Cr') : ''}`,
      `Balances include opening balances (${sideText('Dr')} = the party owes us, ${sideText('Cr')} = we owe the party). Only this account of each party is shown: pick All in Type for each party's accounts together.`
    ],
    fileName: fileName('Outstanding', `${BALANCE_ACCOUNT_LABEL[account]} account`, fileAsOf(r.asOf))
  }
}

/** Each party once, all its accounts together: receivables (they owe us) and payables (we owe them). */
function combinedOutstandingDoc(r: OutstandingReport, hideZero: boolean): ReportDoc {
  type Row = OutstandingReport['rows'][number]
  const debit = (x: Row): number => x.salesPaisa + x.paidPaisa + x.investorPaidPaisa + x.otherTheyOwePaisa + x.otherPaidPaisa
  const credit = (x: Row): number =>
    x.purchasesPaisa + x.receivedPaisa + x.investorReceivedPaisa + x.profitOwedPaisa + x.otherWeOwePaisa + x.otherReceivedPaisa
  // a broker's payments are brokerage, so a broker carries no balance (unless it has Other entries)
  const shown = r.rows.filter((x) => (!x.types.includes('broker') || x.balancePaisa !== 0) && (!hideZero || x.balancePaisa !== 0))
  // the Other accounts (not trading parties) on their own, as on the Dashboard and the Balance Sheet
  const accounts = shown.filter((x) => x.types.includes('account'))
  const rows = shown.filter((x) => !x.types.includes('account'))
  const recv = rows.filter((x) => x.balancePaisa > 0 || (x.balancePaisa === 0 && x.types.includes('customer')))
  const pay = rows.filter((x) => !recv.includes(x))
  const section = (heading: string, list: Row[], sign: 1 | -1, balanceHeader: string): ReportSection => ({
    heading,
    columns: [
      col('name', 'Party'),
      col('type', 'Type'),
      col('phone', 'Phone'),
      col('opening', 'Opening', 'balance'),
      col('dr', 'Total Debit', 'money'),
      col('cr', 'Total Credit', 'money'),
      col('bal', balanceHeader, 'money')
    ],
    rows: list.map((x) => ({
      cells: {
        name: x.name,
        type: partyTypesText(x.types),
        phone: x.phone,
        opening: x.openingPaisa,
        dr: debit(x),
        cr: credit(x),
        bal: sign * x.balancePaisa
      }
    })),
    totals: {
      cells: {
        name: `Total (${list.length})`,
        dr: sum(list, debit),
        cr: sum(list, credit),
        bal: sum(list, (x) => sign * x.balancePaisa)
      }
    },
    emptyText: 'None'
  })
  const totalRecv = sum(recv, (x) => x.balancePaisa)
  const totalPay = -sum(pay, (x) => x.balancePaisa)
  const accDr = drTotal(accounts.map((x) => x.balancePaisa))
  const accCr = crTotal(accounts.map((x) => x.balancePaisa))
  const accountsSection: ReportSection = {
    heading: 'Other accounts (not trading parties)',
    columns: [
      col('name', 'Account'),
      col('opening', 'Opening', 'balance'),
      col('dr', 'Total Debit', 'money'),
      col('cr', 'Total Credit', 'money'),
      col('bal', 'Balance', 'balance')
    ],
    rows: accounts.map((x) => ({ cells: { name: x.name, opening: x.openingPaisa, dr: debit(x), cr: credit(x), bal: x.balancePaisa } })),
    totals: {
      cells: { name: `Total (${accounts.length})`, dr: sum(accounts, debit), cr: sum(accounts, credit), bal: sum(accounts, (x) => x.balancePaisa) }
    },
    emptyText: 'None'
  }
  return {
    title: 'Outstanding Summary',
    subtitle: [`As of ${formatDate(r.asOf)}`, 'All accounts of each party together'],
    landscape: false,
    sections: [
      section('Receivables (parties owe us)', recv, 1, 'Balance Receivable'),
      section('Payables (we owe parties)', pay, -1, 'Balance Payable'),
      ...(accounts.length ? [accountsSection] : [])
    ],
    notes: [
      `Total receivable: ${formatRs(totalRecv)} · Total payable: ${formatRs(totalPay)} · Net: ${formatRs(totalRecv - totalPay)}`,
      ...(accounts.length ? [`Other accounts: owe us ${formatRs(accDr)} · we owe ${formatRs(accCr)}`] : []),
      'Each party\'s accounts (supplier, customer, investor and Other) are netted into one balance, as on the Dashboard and the Balance Sheet. Balances include opening balances. Debit = sold to the party, paid to them, or they owe us (Other entry); Credit = bought from them, received from them, profit owed to them, or we owe them (Other entry).'
    ],
    fileName: fileName('Outstanding', 'all accounts', fileAsOf(r.asOf))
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
    fileName: fileName('Outstanding', qualityName, fileAsOf(r.asOf))
  }
}

/* ---------- Lot report ---------- */

export function lotDoc(r: LotReport): ReportDoc {
  const side = (kind: TradeKind, entries: TradeEntry[]): ReportSection => ({
    heading: kind === 'purchase' ? 'Purchase' : 'Sale',
    columns: [
      col('date', 'Date', 'date'),
      col('ref', 'Reference'),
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
    rows: entries.map((e): ReportRow => ({
      ref: { kind: 'entry', id: e.id },
      tags: e.paidInFull ? { party: paidTag(kind) } : undefined,
      cells: {
        date: e.date,
        ref: e.reference,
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
    rows: r.payments.map((p): ReportRow => ({
      ref: { kind: 'payment', id: p.id },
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
    fileName: fileName('Lot Report', `Lot ${r.lotNo}`, r.qualityName)
  }
}

/* ---------- Investor statement ---------- */

type InvestorLine = { kind: 'payment'; date: string; p: Payment } | { kind: 'profit'; date: string; x: InvestorProfit }

/** "Capital for Lot 12 (10/12/2026, Rs 500,000.00) · note": the "Received for" a payment or profit is on */
function againstText(a: ReceivedForRef | null, remarks: string | null): string | null {
  if (!a) return remarks
  const f = `For: ${a.remarks ?? 'received'} (${formatDate(a.date)}, ${formatRs(a.amountPaisa)})`
  return remarks ? `${f} · ${remarks}` : f
}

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
    rows: r.purchases.map((x): ReportRow => ({
      ref: { kind: 'entry', id: x.entryId },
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
  // payments and profit owed by date; on one day: received, then profit owed, then paid
  const order = (l: InvestorLine): number => (l.kind === 'profit' ? 1 : l.p.direction === 'received' ? 0 : 2)
  const lines: InvestorLine[] = [
    ...r.payments.map((p): InvestorLine => ({ kind: 'payment', date: p.date, p })),
    ...r.profits.map((x): InvestorLine => ({ kind: 'profit', date: x.date, x }))
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : order(a) - order(b)))
  let balance = r.openingPaisa
  const account: ReportSection = {
    heading: 'Account',
    columns: [
      col('date', 'Date', 'date'),
      col('type', 'Type'),
      col('pay', 'Mode / Ref'),
      col('remarks', 'For'),
      col('rcv', 'Received', 'money'),
      col('profit', 'Profit Owed', 'money'),
      col('paid', 'Paid', 'money'),
      col('bal', 'Balance', 'balance')
    ],
    rows: [
      { style: 'bold', cells: { date: r.from, type: 'Opening Balance', bal: r.openingPaisa } },
      ...lines.map((l): ReportRow => {
        if (l.kind === 'profit') {
          balance -= l.x.amountPaisa
          return {
            ref: { kind: 'profit', id: l.x.id },
            cells: { date: l.date, type: 'Profit owed', remarks: againstText(l.x.againstPayment, l.x.remarks), profit: l.x.amountPaisa, bal: balance }
          }
        }
        const p = l.p
        balance += p.direction === 'paid' ? p.amountPaisa : -p.amountPaisa
        return {
          ref: { kind: 'payment', id: p.id },
          cells: {
            date: p.date,
            type: p.direction === 'received' ? 'Received' : 'Paid',
            pay: p.reference ? `${PAYMENT_MODE_LABEL[p.mode]} / ${p.reference}` : PAYMENT_MODE_LABEL[p.mode],
            remarks: p.direction === 'received' ? p.remarks : againstText(p.againstPayment, p.remarks),
            rcv: p.direction === 'received' ? p.amountPaisa : null,
            paid: p.direction === 'paid' ? p.amountPaisa : null,
            bal: balance
          }
        }
      }),
      {
        style: 'bold',
        cells: { date: r.to, type: 'Closing Balance', rcv: r.receivedPaisa, profit: r.profitOwedPaisa, paid: r.paidPaisa, bal: r.closingPaisa }
      }
    ]
  }
  const receivedFor: ReportSection = {
    heading: 'Received for (all dates)',
    columns: [
      col('date', 'Date', 'date'),
      col('for', 'Received for'),
      col('rcv', 'Received', 'money'),
      col('profit', 'Profit Owed', 'money'),
      col('paid', 'Paid', 'money'),
      col('left', 'Left to Pay', 'money')
    ],
    rows: r.receivedFor.map((x): ReportRow => ({
      ref: { kind: 'payment', id: x.paymentId },
      cells: { date: x.date, for: x.remarks, rcv: x.receivedPaisa, profit: x.profitOwedPaisa || null, paid: x.paidPaisa || null, left: x.leftPaisa }
    })),
    totals: {
      cells: {
        for: `Total (${r.receivedFor.length})`,
        rcv: sum(r.receivedFor, (x) => x.receivedPaisa),
        profit: sum(r.receivedFor, (x) => x.profitOwedPaisa),
        paid: sum(r.receivedFor, (x) => x.paidPaisa),
        left: sum(r.receivedFor, (x) => x.leftPaisa)
      }
    },
    emptyText: 'Nothing received from this investor yet'
  }
  return {
    title: 'Investor Statement',
    subtitle: [
      `${inv.name}${inv.phone ? ' · ' + inv.phone : ''}`,
      periodText(r.from, r.to) ?? 'All dates'
    ],
    landscape: true,
    sections: [purchases, account, receivedFor],
    notes: [
      `Invested in purchases: ${formatRs(r.investedPaisa)} · Balance: ${formatRs(Math.abs(r.closingPaisa))} ${r.closingPaisa < 0 ? `${sideText('Cr')} (we owe the investor)` : r.closingPaisa > 0 ? `${sideText('Dr')} (the investor owes us)` : ''}`,
      "Purchases show what the investor's money funded; they do not change the balance. The balance is the opening balance, plus money received from the investor and profit owed to them, less what has been paid to them.",
      'Left to pay on each "Received for" = received + profit owed on it − paid for it. Payments and profit owed not linked to one count in the balance only.'
    ],
    fileName: fileName('Investor Statement', inv.name, fileDates(r.from, r.to))
  }
}
