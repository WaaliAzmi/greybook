/**
 * Home page: this month's and this financial year's profit, what is owed each way, cash and bank,
 * GST, and unsold stock, all as of one date (today unless another is picked). Every figure is the
 * same as on its full report, which each section links to.
 */
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { daysBetween, formatDate, formatLongDate, today } from '@shared/dates'
import { formatAmount, formatMeters, formatRs } from '@shared/money'
import type { DashboardParty, DashboardReport, ProfitLossReport } from '@shared/types'
import { call } from '../../api'
import { useApp, useLoader } from '../../context'
import { DateInput } from '../../components/inputs'
import { Skeleton } from '../../components/ListControls'

export function DashboardPage(): ReactNode {
  const { settings } = useApp()
  const [asOf, setAsOf] = useState(today())
  const report = useLoader(() => call('reports.dashboard', { asOf: asOf || today() }), [asOf])
  const d = report.data

  return (
    <div className="page dashboard">
      <div className="page-head">
        <h1>Dashboard</h1>
        <label className="field inline">
          <span>As of</span>
          <DateInput value={asOf} onChange={(v) => setAsOf(v || today())} />
        </label>
      </div>
      {settings.businessName && <p className="muted dash-sub">{settings.businessName}</p>}
      {report.error && <div className="form-error">{report.error}</div>}
      {!d ? (
        !report.error && (
          <div className="card" aria-busy="true">
            <Skeleton lines={12} />
          </div>
        )
      ) : (
        <div className={report.loading ? 'report-busy' : ''} aria-busy={report.loading}>
          {d.unratedCount > 0 && (
            <div className="dash-warning">
              {d.unratedCount} {d.unratedCount === 1 ? 'entry has' : 'entries have'} no rate yet. Their meters count in stock at Rs 0,
              and their amounts are left out of profit and balances until the rate is entered.
            </div>
          )}
          <ProfitSection d={d} />
          <BalanceSection d={d} />
          <StockSection d={d} />
        </div>
      )}
    </div>
  )
}

function SectionHead(props: { title: string; link: string; to: string }): ReactNode {
  const navigate = useNavigate()
  return (
    <div className="dash-head">
      <h2>{props.title}</h2>
      <button className="link-button" onClick={() => navigate(props.to)}>
        {props.link} →
      </button>
    </div>
  )
}

/* ---------- Profit & Loss ---------- */

function ProfitSection({ d }: { d: DashboardReport }): ReactNode {
  return (
    <section className="dash-section">
      <SectionHead title="Profit & Loss" link="Profit & Loss Statement" to="/statements/profit-loss" />
      <div className="dash-grid cols-2">
        <ProfitCard title="This month" pl={d.month} />
        <ProfitCard title="This financial year" pl={d.year} />
      </div>
    </section>
  )
}

function ProfitCard({ title, pl }: { title: string; pl: ProfitLossReport }): ReactNode {
  const expenses = pl.expensesPaisa + pl.brokeragePaisa + pl.investorProfitPaisa
  const other = pl.otherIncomePaisa - pl.otherExpensesPaisa + pl.assetGainPaisa
  const net = pl.netProfitPaisa
  return (
    <div className="card dash-card">
      <div className="dash-card-head">
        <b>{title}</b>
        <span className="muted small">
          {pl.from ? formatLongDate(pl.from) : 'Start'} to {pl.to ? formatLongDate(pl.to) : 'today'}
        </span>
      </div>
      <table className="dash-lines">
        <tbody>
          <tr>
            <td>Sales (without GST)</td>
            <td className="num">{formatAmount(pl.salesPaisa)}</td>
          </tr>
          <tr>
            <td>Cost of sales</td>
            <td className="num">{formatAmount(-pl.costOfSalesPaisa)}</td>
          </tr>
          <tr className="sub">
            <td>Gross profit</td>
            <td className="num">{formatAmount(pl.grossProfitPaisa)}</td>
          </tr>
          <tr>
            <td title="Expenses, brokerage and investors' profit">Expenses, brokerage &amp; investors&apos; profit</td>
            <td className="num">{formatAmount(-expenses)}</td>
          </tr>
          {(pl.otherIncomePaisa !== 0 || pl.otherExpensesPaisa !== 0 || pl.assetSales.length > 0) && (
            <tr>
              <td title="Other income less other expenses, and the gain or loss on assets sold">Other income &amp; assets sold</td>
              <td className="num">{formatAmount(other)}</td>
            </tr>
          )}
        </tbody>
      </table>
      <div className={`dash-net ${net < 0 ? 'loss' : 'profit'}`}>
        <span>{net < 0 ? 'Net loss' : 'Net profit'}</span>
        <strong>{formatRs(Math.abs(net))}</strong>
      </div>
    </div>
  )
}

/* ---------- Balances ---------- */

function Tile(props: { label: string; value: string; note?: string; tone?: 'in' | 'out' | 'warn' }): ReactNode {
  return (
    <div className={`card dash-tile ${props.tone ?? ''}`}>
      <span className="muted small">{props.label}</span>
      <strong>{props.value}</strong>
      {props.note && <span className="muted small">{props.note}</span>}
    </div>
  )
}

const partiesText = (n: number): string => `${n} ${n === 1 ? 'party' : 'parties'}`
const accountsText = (n: number): string => `${n} ${n === 1 ? 'account' : 'accounts'}`

function BalanceSection({ d }: { d: DashboardReport }): ReactNode {
  const gst = d.gstNetPaisa
  const net = d.receivablePaisa - d.payablePaisa
  const accNet = d.accountsReceivablePaisa - d.accountsPayablePaisa
  const anyAccounts = d.accountsReceivablePaisa !== 0 || d.accountsPayablePaisa !== 0
  return (
    <section className="dash-section">
      <SectionHead title="Balances" link="Outstanding Summary" to="/reports/outstanding" />
      <p className="muted small">Each party's accounts (supplier, customer, investor and Other) are netted into one balance.</p>
      <div className="dash-grid cols-3">
        <Tile label="Parties owe us" value={formatRs(d.receivablePaisa)} note={partiesText(d.receivableCount)} tone="in" />
        <Tile label="We owe parties" value={formatRs(d.payablePaisa)} note={partiesText(d.payableCount)} tone="out" />
        <Tile
          label={net >= 0 ? 'Owed to us, net' : 'We owe, net'}
          value={formatRs(Math.abs(net))}
          note="Parties owe us less we owe parties"
          tone={net > 0 ? 'in' : net < 0 ? 'out' : undefined}
        />
        {anyAccounts && (
          <>
            <Tile
              label="Other accounts owe us"
              value={formatRs(d.accountsReceivablePaisa)}
              note={accountsText(d.accountsReceivableCount)}
              tone="in"
            />
            <Tile label="We owe Other accounts" value={formatRs(d.accountsPayablePaisa)} note={accountsText(d.accountsPayableCount)} tone="out" />
            <Tile
              label={accNet >= 0 ? 'Other accounts owe us, net' : 'We owe Other accounts, net'}
              value={formatRs(Math.abs(accNet))}
              note="Other accounts (e.g. a loan) are not trading parties"
              tone={accNet > 0 ? 'in' : accNet < 0 ? 'out' : undefined}
            />
          </>
        )}
        <Tile
          label="Cash in hand"
          value={formatRs(d.cashPaisa)}
          note={d.cashPaisa < 0 ? 'More paid out in cash than recorded in. Check the opening cash in Settings.' : undefined}
          tone={d.cashPaisa < 0 ? 'warn' : undefined}
        />
        <Tile label="Bank" value={formatRs(d.bankPaisa)} note="Bank, cheque and online payments" tone={d.bankPaisa < 0 ? 'warn' : undefined} />
        <Tile
          label={gst > 0 ? 'GST payable' : gst < 0 ? 'GST recoverable' : 'GST'}
          value={formatRs(Math.abs(gst))}
          note="GST on sales less GST on purchases"
          tone={gst > 0 ? 'out' : gst < 0 ? 'in' : undefined}
        />
      </div>
      <div className="dash-grid cols-2">
        <TopList title="Parties who owe us most" rows={d.topReceivable} empty="No party owes us anything." />
        <TopList title="Parties we owe most" rows={d.topPayable} empty="We owe no party anything." />
      </div>
    </section>
  )
}

function TopList(props: { title: string; rows: DashboardParty[]; empty: string }): ReactNode {
  return (
    <div className="card dash-card">
      <div className="dash-card-head">
        <b>{props.title}</b>
      </div>
      {props.rows.length === 0 ? (
        <p className="muted small">{props.empty}</p>
      ) : (
        <table className="dash-lines">
          <tbody>
            {props.rows.map((r) => (
              <tr key={r.partyId}>
                <td>{r.name}</td>
                <td className="num">{formatAmount(r.amountPaisa)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

/* ---------- Stock ---------- */

/** Waves with a temporary slip and no original slip yet, and how long the oldest has waited. */
function AwaitingTile({ d }: { d: DashboardReport }): ReactNode {
  const { purchases, sales, oldestTempSlipDate } = d.awaiting
  const n = purchases + sales
  const days = oldestTempSlipDate ? Math.max(0, daysBetween(oldestTempSlipDate, d.asOf)) : 0
  return (
    <Tile
      label="Awaiting original slip"
      value={n ? `${n} ${n === 1 ? 'entry' : 'entries'}` : 'None'}
      note={
        n
          ? `Purchases ${purchases} · Sales ${sales} · longest ${days} ${days === 1 ? 'day' : 'days'} (since ${formatDate(oldestTempSlipDate!)})`
          : 'Every temporary slip has its original slip'
      }
      tone={n ? 'warn' : undefined}
    />
  )
}

function StockSection({ d }: { d: DashboardReport }): ReactNode {
  return (
    <section className="dash-section">
      <SectionHead title="Stock" link="Balance Sheet (stock by lot)" to="/statements/balance-sheet" />
      <div className="dash-grid cols-stock">
        <div className="dash-stack">
          <Tile label="Unsold cloth" value={`${formatMeters(d.stockCm)} m`} />
          <Tile label="Value at cost (without GST)" value={formatRs(d.stockPaisa)} />
          <AwaitingTile d={d} />
        </div>
        <div className="card dash-card">
          <div className="dash-card-head">
            <b>By quality</b>
            <span className="muted small">Each lot at its purchase cost</span>
          </div>
          {d.stockByQuality.length === 0 ? (
            <p className="muted small">No unsold cloth. Stock counts purchases with a Lot No., less what was sold from each lot.</p>
          ) : (
            <table className="dash-lines">
              <thead>
                <tr>
                  <th>Quality</th>
                  <th className="num">Meters</th>
                  <th className="num">Value</th>
                  <th className="num">Share</th>
                </tr>
              </thead>
              <tbody>
                {d.stockByQuality.map((q) => (
                  <tr key={q.quality}>
                    <td>{q.quality}</td>
                    <td className="num">{formatMeters(q.remainingCm)}</td>
                    <td className="num">{formatAmount(q.valuePaisa)}</td>
                    <td className="num">{d.stockPaisa > 0 ? `${((q.valuePaisa / d.stockPaisa) * 100).toFixed(1)}%` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  )
}
