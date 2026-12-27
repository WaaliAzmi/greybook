import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useApp } from '../../context'
import { DashboardPage } from '../../pages/dashboard/DashboardPage'
import { TradeListPage } from '../../pages/trade/TradeListPage'
import { BillsPage } from '../../pages/bills/BillsPage'
import { BrokersPage, PaymentsPage } from '../../pages/payments/PaymentsPage'
import { ExpensesPage } from '../../pages/expenses/ExpensesPage'
import { OtherEntriesPage } from '../../pages/others/OtherEntriesPage'
import { PartiesPage } from '../../pages/parties/PartiesPage'
import { InvestorsPage } from '../../pages/investors/InvestorsPage'
import { QualitiesPage } from '../../pages/qualities/QualitiesPage'
import { PartyLedgerPage } from '../../pages/reports/PartyLedgerPage'
import { RegisterPage } from '../../pages/reports/RegisterPage'
import { PaymentsLedgerPage } from '../../pages/reports/PaymentsLedgerPage'
import { OutstandingPage } from '../../pages/reports/OutstandingPage'
import { LotReportPage } from '../../pages/reports/LotReportPage'
import { InvestorStatementPage } from '../../pages/reports/InvestorStatementPage'
import {
  BalanceSheetPage,
  CashBookPage,
  ExpenseReportPage,
  GstSummaryPage,
  ProfitLossPage,
  TrialBalancePage
} from '../../pages/reports/StatementPages'
import { CheckBooksPage } from '../../pages/reports/CheckBooksPage'
import { SettingsPage } from '../../pages/settings/SettingsPage'

/** Where the app opens: the dashboard for admins, Purchases for the 'user' role (no dashboard). */
export const homePath = (role: string): string => (role === 'admin' ? '/dashboard' : '/purchases')

/**
 * The screens both apps share; the dashboard and the statements are for admins only.
 * Each app adds its own admin pages through `children`, and can put its own "Your data" panel on Settings.
 */
export function AppRoutes({ children, settingsData }: { children?: ReactNode; settingsData?: ReactNode }): ReactNode {
  const { user } = useApp()
  const admin = user.role === 'admin'
  const home = homePath(user.role)
  return (
    <Routes>
      <Route path="/" element={<Navigate to={home} replace />} />
      <Route path="/purchases" element={<TradeListPage kind="purchase" />} />
      <Route path="/sales" element={<TradeListPage kind="sale" />} />
      <Route path="/bills" element={<BillsPage />} />
      <Route path="/payments/received" element={<PaymentsPage direction="received" />} />
      <Route path="/payments/paid" element={<PaymentsPage direction="paid" />} />
      <Route path="/parties" element={<PartiesPage />} />
      <Route path="/investors" element={<InvestorsPage />} />
      <Route path="/brokers" element={<BrokersPage />} />
      <Route path="/expenses" element={<ExpensesPage />} />
      <Route path="/other-entries" element={<OtherEntriesPage />} />
      <Route path="/qualities" element={<QualitiesPage />} />
      {admin && <Route path="/dashboard" element={<DashboardPage />} />}
      <Route path="/reports/ledger" element={<PartyLedgerPage />} />
      <Route path="/reports/sales" element={<RegisterPage kind="sale" />} />
      <Route path="/reports/purchases" element={<RegisterPage kind="purchase" />} />
      <Route path="/reports/payments" element={<PaymentsLedgerPage />} />
      <Route path="/reports/outstanding" element={<OutstandingPage />} />
      <Route path="/reports/lot" element={<LotReportPage />} />
      <Route path="/reports/investor" element={<InvestorStatementPage />} />
      <Route path="/reports/expenses" element={<ExpenseReportPage />} />
      {admin && <Route path="/reports/check-books" element={<CheckBooksPage />} />}
      {admin && <Route path="/statements/profit-loss" element={<ProfitLossPage />} />}
      {admin && <Route path="/statements/balance-sheet" element={<BalanceSheetPage />} />}
      {admin && <Route path="/statements/trial-balance" element={<TrialBalancePage />} />}
      {admin && <Route path="/statements/cash-book" element={<CashBookPage />} />}
      {admin && <Route path="/statements/gst" element={<GstSummaryPage />} />}
      <Route path="/settings" element={<SettingsPage dataSection={settingsData} />} />
      {children}
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  )
}
