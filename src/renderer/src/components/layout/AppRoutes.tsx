import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { DashboardPage } from '../../pages/dashboard/DashboardPage'
import { TradeListPage } from '../../pages/trade/TradeListPage'
import { BillsPage } from '../../pages/bills/BillsPage'
import { BrokersPage, PaymentsPage } from '../../pages/payments/PaymentsPage'
import { ExpensesPage } from '../../pages/expenses/ExpensesPage'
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
import { SettingsPage } from '../../pages/settings/SettingsPage'

/**
 * The screens both apps share. Each app adds its own admin pages through `children`, and can put its
 * own "Your data" panel on Settings.
 */
export function AppRoutes({ children, settingsData }: { children?: ReactNode; settingsData?: ReactNode }): ReactNode {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/purchases" element={<TradeListPage kind="purchase" />} />
      <Route path="/sales" element={<TradeListPage kind="sale" />} />
      <Route path="/bills" element={<BillsPage />} />
      <Route path="/payments/received" element={<PaymentsPage direction="received" />} />
      <Route path="/payments/paid" element={<PaymentsPage direction="paid" />} />
      <Route path="/parties" element={<PartiesPage />} />
      <Route path="/investors" element={<InvestorsPage />} />
      <Route path="/brokers" element={<BrokersPage />} />
      <Route path="/expenses" element={<ExpensesPage />} />
      <Route path="/qualities" element={<QualitiesPage />} />
      <Route path="/reports/ledger" element={<PartyLedgerPage />} />
      <Route path="/reports/sales" element={<RegisterPage kind="sale" />} />
      <Route path="/reports/purchases" element={<RegisterPage kind="purchase" />} />
      <Route path="/reports/payments" element={<PaymentsLedgerPage />} />
      <Route path="/reports/outstanding" element={<OutstandingPage />} />
      <Route path="/reports/lot" element={<LotReportPage />} />
      <Route path="/reports/investor" element={<InvestorStatementPage />} />
      <Route path="/reports/expenses" element={<ExpenseReportPage />} />
      <Route path="/statements/profit-loss" element={<ProfitLossPage />} />
      <Route path="/statements/balance-sheet" element={<BalanceSheetPage />} />
      <Route path="/statements/trial-balance" element={<TrialBalancePage />} />
      <Route path="/statements/cash-book" element={<CashBookPage />} />
      <Route path="/statements/gst" element={<GstSummaryPage />} />
      <Route path="/settings" element={<SettingsPage dataSection={settingsData} />} />
      {children}
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}
