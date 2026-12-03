import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { TradeListPage } from '../../pages/trade/TradeListPage'
import { PaymentsPage } from '../../pages/payments/PaymentsPage'
import { PartiesPage } from '../../pages/parties/PartiesPage'
import { InvestorsPage } from '../../pages/investors/InvestorsPage'
import { QualitiesPage } from '../../pages/qualities/QualitiesPage'
import { PartyLedgerPage } from '../../pages/reports/PartyLedgerPage'
import { RegisterPage } from '../../pages/reports/RegisterPage'
import { PaymentsLedgerPage } from '../../pages/reports/PaymentsLedgerPage'
import { OutstandingPage } from '../../pages/reports/OutstandingPage'
import { LotReportPage } from '../../pages/reports/LotReportPage'
import { InvestorStatementPage } from '../../pages/reports/InvestorStatementPage'
import { SettingsPage } from '../../pages/settings/SettingsPage'

/** The screens both apps share. Each app adds its own admin pages through `children`. */
export function AppRoutes({ children }: { children?: ReactNode }): ReactNode {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/purchases" replace />} />
      <Route path="/purchases" element={<TradeListPage kind="purchase" />} />
      <Route path="/sales" element={<TradeListPage kind="sale" />} />
      <Route path="/payments/received" element={<PaymentsPage direction="received" />} />
      <Route path="/payments/paid" element={<PaymentsPage direction="paid" />} />
      <Route path="/parties" element={<PartiesPage />} />
      <Route path="/investors" element={<InvestorsPage />} />
      <Route path="/qualities" element={<QualitiesPage />} />
      <Route path="/reports/ledger" element={<PartyLedgerPage />} />
      <Route path="/reports/sales" element={<RegisterPage kind="sale" />} />
      <Route path="/reports/purchases" element={<RegisterPage kind="purchase" />} />
      <Route path="/reports/payments" element={<PaymentsLedgerPage />} />
      <Route path="/reports/outstanding" element={<OutstandingPage />} />
      <Route path="/reports/lot" element={<LotReportPage />} />
      <Route path="/reports/investor" element={<InvestorStatementPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      {children}
      <Route path="*" element={<Navigate to="/purchases" replace />} />
    </Routes>
  )
}
