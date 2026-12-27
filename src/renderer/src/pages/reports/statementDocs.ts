/** Financial statements as ReportDocs: shown on screen, printed and exported like every other report. */
import { formatDate } from '@shared/dates'
import { formatMeters, formatRs } from '@shared/money'
import { col, type ReportDoc, type ReportRow, type ReportSection } from '@shared/report'
import {
  PAYMENT_MODE_LABEL,
  type BalanceSheetReport,
  type BookCheckReport,
  type CashBookKind,
  type CashBookReport,
  type ExpenseReport,
  type GstSummaryReport,
  type ProfitLossReport,
  type StockMatch,
  type TrialBalanceReport
} from '@shared/types'
import { fileAsOf, fileDates, fileName, periodText } from './docs'

const sum = <T>(rows: T[], f: (r: T) => number): number => rows.reduce((n, r) => n + f(r), 0)
const line = (item: string, amount: number | null, total: number | null = null, style?: ReportRow['style']): ReportRow => ({
  style,
  cells: { item, amount, total }
})

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** '2026-12' → 'Dec 2026' */
const monthName = (ym: string): string => `${MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym.slice(5, 7)} ${ym.slice(0, 4)}`

/* ---------- Profit & Loss ---------- */

/** Purchases / sales still without a rate: their meters count, their amounts are 0 for now. */
export function unratedNote(n: number): string[] {
  return n
    ? [`Warning: ${n} ${n === 1 ? 'entry has' : 'entries have'} no rate yet. Their meters count in stock at Rs 0 and their amounts are left out until the rate is entered.`]
    : []
}

const MATCHED_BY: Record<StockMatch['how'], string> = {
  stockFrom: '"Stock from" on the sale',
  sameMeters: 'Remarks name the supplier; same meters',
  supplierNamed: "Remarks name the supplier; its oldest stock"
}

/** Sales that took stock by their "Stock from" or Remarks, not by Lot No. or oldest stock first. */
function stockMatchSection(r: ProfitLossReport): ReportSection {
  const list = [...r.stockMatches].sort((a, b) => a.date.localeCompare(b.date) || a.entryId - b.entryId)
  return {
    heading: 'Stock matched by "Stock from" or Remarks',
    columns: [
      col('date', 'Sale date', 'date'),
      col('party', 'Sold to'),
      col('quality', 'Quality'),
      col('meters', 'Meters', 'meters'),
      col('supplier', 'Taken from'),
      col('bought', 'Purchase date', 'date'),
      col('how', 'Matched by')
    ],
    rows: list.map((x) => ({
      cells: {
        date: x.date,
        party: x.partyName,
        quality: x.quality ?? '',
        meters: x.metersCm,
        supplier: x.supplier,
        bought: x.purchaseDate,
        how: MATCHED_BY[x.how]
      }
    }))
  }
}

/** Other entries on the P&L: other income, other expenses, and the gain or loss on each asset sold. */
function otherLines(r: ProfitLossReport): ReportRow[] {
  if (!r.otherIncomePaisa && !r.otherExpensesPaisa && r.assetSales.length === 0) return []
  return [
    line('Other income and expenses (Other entries)', null, null, 'bold'),
    ...(r.otherIncomePaisa ? [line('   Other income', r.otherIncomePaisa)] : []),
    ...(r.otherExpensesPaisa ? [line('   Less: Other expenses', -r.otherExpensesPaisa)] : []),
    ...r.assetSales.map((s) =>
      line(
        `   ${s.pricePaisa >= s.costPaisa ? 'Gain' : 'Loss'} on ${s.description} sold ${formatDate(s.date)} (for ${formatRs(s.pricePaisa)}, cost ${formatRs(s.costPaisa)})`,
        s.pricePaisa - s.costPaisa
      )
    ),
    line('   Net other income', null, r.otherIncomePaisa - r.otherExpensesPaisa + r.assetGainPaisa)
  ]
}

export function profitLossDoc(r: ProfitLossReport): ReportDoc {
  const net = r.netProfitPaisa
  const rows: ReportRow[] = [
    line('Sales (without GST)', null, r.salesPaisa, 'bold'),
    line('Cost of sales', null, null, 'bold'),
    line('   Opening stock', r.openingStockPaisa),
    line('   Add: Purchases (without GST)', r.purchasesPaisa),
    line('   Less: Closing stock', -r.closingStockPaisa),
    ...(r.beyondStockPaisa
      ? [line(`   Add: ${formatMeters(r.beyondStockCm)} m sold beyond recorded stock (at the quality's average rate)`, r.beyondStockPaisa)]
      : []),
    line('   Cost of sales', null, -r.costOfSalesPaisa),
    line(r.grossProfitPaisa >= 0 ? 'Gross Profit' : 'Gross Loss', null, r.grossProfitPaisa, 'bold'),
    line('Expenses', null, null, 'bold'),
    ...r.expenses.map((e) => line(`   ${e.name}`, e.amountPaisa)),
    ...(r.brokeragePaisa ? [line('   Brokerage (paid to brokers)', r.brokeragePaisa)] : []),
    ...(r.investorProfitPaisa ? [line("   Investors' profit (profit owed)", r.investorProfitPaisa)] : []),
    line('   Total expenses', null, -(r.expensesPaisa + r.brokeragePaisa + r.investorProfitPaisa)),
    ...otherLines(r)
  ]
  return {
    title: 'Profit & Loss Statement',
    subtitle: [periodText(r.from, r.to) ?? 'All dates'],
    landscape: false,
    sections: [
      {
        columns: [col('item', 'Particulars'), col('amount', 'Rs', 'money'), col('total', 'Rs', 'money')],
        rows,
        totals: line(net >= 0 ? 'Net Profit' : 'Net Loss', null, net, 'bold')
      },
      ...(r.stockMatches.length ? [stockMatchSection(r)] : [])
    ],
    notes: [
      ...unratedNote(r.unratedCount),
      'All amounts are without GST; GST is shown on the Balance Sheet and the GST Summary.',
      'Stock is valued at purchase cost. A sale takes its "Stock from" purchase first (held back for it from other sales), then its lot, then the supplier its Remarks name, then the oldest stock of its quality (cloth bought for that customer first). Quality names that differ only in spaces, dots or capitals count as one quality.',
      ...(r.expenses.length === 0 && !r.brokeragePaisa && !r.investorProfitPaisa ? ['No expenses in this period.'] : [])
    ],
    fileName: fileName('Profit and Loss', fileDates(r.from, r.to))
  }
}

/* ---------- Balance Sheet ---------- */

export function balanceSheetDoc(r: BalanceSheetReport): ReportDoc {
  const item = (name: string, amount: number): ReportRow => ({ cells: { item: name, amount } })
  const nonZero = (rows: ReportRow[]): ReportRow[] => rows.filter((x) => x.cells.amount !== 0)
  // what the records leave unexplained: cash, bank and the owner's capital, as one figure
  const balancing = r.balancingPaisa
  const balancingName = 'Cash, bank & capital (balancing figure)'
  const parties = (n: number): string => ` (${n} ${n === 1 ? 'party' : 'parties'})`
  const accounts = (n: number): string => ` (${n} ${n === 1 ? 'account' : 'accounts'})`
  const assets = nonZero([
    item('Stock (unsold cloth, at cost)', r.stockPaisa),
    item('Fixed assets (at cost)', r.fixedAssetsPaisa),
    item('Receivable from parties' + parties(r.receivableCount), r.receivablePaisa),
    item('Receivable from Other accounts' + accounts(r.accountsReceivableCount), r.accountsReceivablePaisa),
    item('GST recoverable (input more than output)', r.gstRecoverablePaisa)
  ])
  const liabilities = nonZero([
    item('Payable to parties' + parties(r.payableCount), r.payablePaisa),
    item('Payable to Other accounts' + accounts(r.accountsPayableCount), r.accountsPayablePaisa),
    item('GST payable (output more than input)', r.gstPayablePaisa)
  ])
  if (balancing > 0) liabilities.push({ style: 'muted', cells: { item: balancingName, amount: balancing } })
  if (balancing < 0) assets.push({ style: 'muted', cells: { item: balancingName, amount: -balancing } })
  const total = Math.max(r.totalAssetsPaisa, r.totalLiabilitiesPaisa)
  const side = (heading: string, rows: ReportRow[]): ReportSection => ({
    heading,
    columns: [col('item', heading), col('amount', 'Rs', 'money')],
    rows,
    totals: { style: 'bold', cells: { item: 'Total', amount: total } },
    emptyText: 'None'
  })
  const assetsSection: ReportSection = {
    heading: 'Fixed assets (bought by Other entries, at cost)',
    columns: [col('date', 'Bought', 'date'), col('asset', 'Asset'), col('party', 'From'), col('cost', 'Cost', 'money')],
    rows: r.fixedAssets.map((a) => ({ cells: { date: a.date, asset: a.description, party: a.partyName ?? 'Paid at once (no party)', cost: a.costPaisa } })),
    totals: { cells: { date: null, asset: 'Total', cost: r.fixedAssetsPaisa } }
  }
  const stock: ReportSection = {
    heading: 'Stock by lot (purchases without a Lot No. by quality)',
    columns: [
      col('lot', 'Lot No.', 'int'),
      col('quality', 'Quality'),
      col('bought', 'Purchased (net m)', 'meters'),
      col('sold', 'Sold (m)', 'meters'),
      col('left', 'Unsold (m)', 'meters'),
      col('cost', 'Cost w/o GST', 'money'),
      col('value', 'Stock value', 'money')
    ],
    rows: r.stock.map((s) => ({
      cells: { lot: s.lotNo, quality: s.lotNo === null ? `${s.quality ?? ''} (no Lot No.)` : s.quality, bought: s.purchasedNetCm, sold: s.soldCm, left: s.remainingCm, cost: s.costPaisa, value: s.valuePaisa }
    })),
    totals: {
      cells: {
        lot: null,
        quality: 'Total',
        bought: sum(r.stock, (s) => s.purchasedNetCm),
        sold: sum(r.stock, (s) => s.soldCm),
        left: sum(r.stock, (s) => s.remainingCm),
        value: r.stockPaisa
      }
    },
    emptyText: 'No unsold stock'
  }
  return {
    title: 'Balance Sheet',
    subtitle: [`As of ${formatDate(r.asOf)}`],
    landscape: false,
    sideBySide: true,
    sections: [side('Assets', assets), side('Liabilities', liabilities), ...(r.fixedAssets.length ? [assetsSection] : []), stock],
    notes: [
      ...unratedNote(r.unratedCount),
      'GreyBook records what parties owe and are owed, stock, fixed assets and GST, but not the cash and bank balances or the owner\'s capital. Their total is shown as one balancing figure.',
      'Each party\'s accounts (supplier, customer, investor and Other) are netted into one balance: receivable when the party owes us, payable when we owe it. Opening balances are included. Other accounts (not trading parties, e.g. a loan) are on their own lines.'
    ],
    fileName: fileName('Balance Sheet', fileAsOf(r.asOf))
  }
}

/* ---------- Trial Balance ---------- */

export function trialBalanceDoc(r: TrialBalanceReport): ReportDoc {
  return {
    title: 'Trial Balance',
    subtitle: [`As of ${formatDate(r.asOf)}`],
    landscape: false,
    sections: [
      {
        columns: [col('group', 'Group'), col('account', 'Account'), col('dr', 'Debit', 'money'), col('cr', 'Credit', 'money')],
        rows: r.lines.map((l) => ({ cells: { group: l.group, account: l.account, dr: l.debitPaisa || null, cr: l.creditPaisa || null } })),
        totals: { style: 'bold', cells: { account: 'Total', dr: r.totalDebitPaisa, cr: r.totalCreditPaisa } },
        emptyText: 'Nothing recorded yet'
      }
    ],
    notes: [
      'Party accounts are listed one line per party and type. Cash in hand and Bank start from the opening amounts in Settings.',
      '"Opening balances (capital)" balances the opening amounts of parties, cash and bank.'
    ],
    fileName: fileName('Trial Balance', fileAsOf(r.asOf))
  }
}

/* ---------- Cash & Bank Book ---------- */

export const CASH_BOOK_LABEL: Record<CashBookKind, string> = {
  all: 'Cash and Bank',
  cash: 'Cash',
  bank: 'Bank (bank, cheque, online)'
}

export function cashBookDoc(r: CashBookReport): ReportDoc {
  return {
    title: 'Cash & Bank Book',
    subtitle: [CASH_BOOK_LABEL[r.book], periodText(r.from, r.to) ?? 'All dates'],
    landscape: false,
    sections: [
      {
        columns: [
          col('date', 'Date', 'date'),
          col('desc', 'Particulars'),
          col('mode', 'Mode'),
          col('ref', 'Reference'),
          col('in', 'In', 'money'),
          col('out', 'Out', 'money'),
          col('bal', 'Balance', 'money')
        ],
        rows: [
          { style: 'bold', cells: { date: r.from, desc: 'Opening Balance', bal: r.openingPaisa } },
          ...r.rows.map((x) => ({
            cells: {
              date: x.date,
              desc: x.description,
              mode: PAYMENT_MODE_LABEL[x.mode],
              ref: x.reference,
              in: x.inPaisa || null,
              out: x.outPaisa || null,
              bal: x.balancePaisa
            }
          })),
          { style: 'bold', cells: { date: r.to, desc: 'Closing Balance', in: r.totalInPaisa, out: r.totalOutPaisa, bal: r.closingPaisa } }
        ]
      }
    ],
    notes: [
      'Every payment received and paid (customers, suppliers, investors, brokers, For: Other), every expense and every Other entry paid or received at once (no party), by mode. Bank = bank, cheque and online.',
      'The opening amount comes from Settings (opening cash / bank before the first record).'
    ],
    fileName: fileName('Cash and Bank Book', r.book === 'all' ? null : r.book === 'cash' ? 'Cash' : 'Bank', fileDates(r.from, r.to))
  }
}

/* ---------- GST Summary ---------- */

export function gstSummaryDoc(r: GstSummaryReport): ReportDoc {
  const t = r.totals
  return {
    title: 'GST Summary',
    subtitle: [periodText(r.from, r.to) ?? 'All dates'],
    landscape: false,
    sections: [
      {
        columns: [
          col('month', 'Month'),
          col('sales', 'Sales w/o GST', 'money'),
          col('out', 'Output GST (on sales)', 'money'),
          col('purch', 'Purchases w/o GST', 'money'),
          col('in', 'Input GST (on purchases)', 'money'),
          col('net', 'Net GST', 'money'),
          col('side', '')
        ],
        rows: r.months.map((m) => ({
          cells: {
            month: monthName(m.month),
            sales: m.salesExGstPaisa,
            out: m.outputGstPaisa,
            purch: m.purchasesExGstPaisa,
            in: m.inputGstPaisa,
            net: Math.abs(m.netPaisa),
            side: m.netPaisa > 0 ? 'Payable' : m.netPaisa < 0 ? 'Recoverable' : ''
          }
        })),
        totals: {
          style: 'bold',
          cells: {
            month: 'Total',
            sales: t.salesExGstPaisa,
            out: t.outputGstPaisa,
            purch: t.purchasesExGstPaisa,
            in: t.inputGstPaisa,
            net: Math.abs(t.netPaisa),
            side: t.netPaisa > 0 ? 'Payable' : t.netPaisa < 0 ? 'Recoverable' : ''
          }
        },
        emptyText: 'No sales or purchases with GST in this period'
      }
    ],
    notes: ['Net GST = output GST − input GST: payable when positive, recoverable when negative.'],
    fileName: fileName('GST Summary', fileDates(r.from, r.to))
  }
}

/* ---------- Expense Report ---------- */

export function expenseReportDoc(r: ExpenseReport): ReportDoc {
  const byCategory: ReportSection = {
    heading: 'By category',
    columns: [col('name', 'Category'), col('count', 'Expenses', 'int'), col('amount', 'Amount', 'money')],
    rows: r.byCategory.map((c) => ({ cells: { name: c.name, count: c.count, amount: c.amountPaisa } })),
    totals: { cells: { name: 'Total', count: sum(r.byCategory, (c) => c.count), amount: r.totalPaisa } },
    emptyText: 'No expenses'
  }
  const list: ReportSection = {
    heading: 'Expenses',
    columns: [
      col('date', 'Date', 'date'),
      col('cat', 'Category'),
      col('mode', 'Mode'),
      col('ref', 'Reference'),
      col('remarks', 'Remarks'),
      col('amount', 'Amount', 'money')
    ],
    rows: r.expenses.map((e): ReportRow => ({
      ref: { kind: 'expense', id: e.id },
      cells: { date: e.date, cat: e.categoryName, mode: PAYMENT_MODE_LABEL[e.mode], ref: e.reference, remarks: e.remarks, amount: e.amountPaisa }
    })),
    totals: { cells: { cat: `Total (${r.expenses.length})`, amount: r.totalPaisa } },
    emptyText: 'No expenses'
  }
  return {
    title: 'Expense Report',
    subtitle: [periodText(r.from, r.to) ?? 'All dates', ...(r.categoryName ? [`Category: ${r.categoryName}`] : [])],
    landscape: false,
    sections: r.categoryName ? [list] : [byCategory, list],
    notes: [`Total expenses: ${formatRs(r.totalPaisa)}`],
    fileName: fileName('Expense Report', r.categoryName ?? 'All categories', fileDates(r.from, r.to))
  }
}

/* ---------- Check books ---------- */

/** The checks as a report, to print or save: one line per check, then what each found. */
export function checkBooksDoc(r: BookCheckReport): ReportDoc {
  const failing = r.checks.filter((c) => !c.ok).length
  return {
    title: 'Check books',
    subtitle: [`As of ${formatDate(r.asOf)}`, failing ? `${failing} of ${r.checks.length} checks need a look` : `All ${r.checks.length} checks passed`],
    landscape: false,
    sections: [
      {
        columns: [col('check', 'Check'), col('result', 'Result'), col('summary', 'What was checked')],
        rows: r.checks.map((c) => ({ cells: { check: c.title, result: c.ok ? 'OK' : 'Look at these', summary: c.summary } }))
      },
      ...r.checks
        .filter((c) => c.items.length + c.notes.length > 0)
        .map(
          (c): ReportSection => ({
            heading: c.title,
            columns: [col('group', 'Set', 'int'), col('text', c.items.length ? 'Found' : 'Note')],
            rows: [...c.items, ...c.notes].map((i) => ({ cells: { group: i.group ?? null, text: i.text }, ref: i.ref }))
          })
        )
    ],
    notes: [
      'Possible double entries: purchases and sales with the same party, quality, meters and date; payments with the same party, amount and date; expenses with the same category, amount and date.',
      'Each figure on the statements is worked out again from the saved records and compared.'
    ],
    fileName: fileName('Check books', fileAsOf(r.asOf))
  }
}
