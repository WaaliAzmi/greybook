import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import type { AuthStatus, Settings } from '@shared/types'
import { call } from './api'
import { AppProvider, loadSettings } from './context'
import { AppShell } from './components/layout/AppShell'
import { SetupAdmin } from './pages/auth/SetupAdmin'
import { Login } from './pages/auth/Login'
import { LockScreen } from './pages/auth/LockScreen'
import { TradeListPage } from './pages/trade/TradeListPage'
import { PaymentsPage } from './pages/payments/PaymentsPage'
import { PartiesPage } from './pages/parties/PartiesPage'
import { QualitiesPage } from './pages/qualities/QualitiesPage'
import { PartyLedgerPage } from './pages/reports/PartyLedgerPage'
import { RegisterPage } from './pages/reports/RegisterPage'
import { PaymentsLedgerPage } from './pages/reports/PaymentsLedgerPage'
import { OutstandingPage } from './pages/reports/OutstandingPage'
import { LotReportPage } from './pages/reports/LotReportPage'
import { SettingsPage } from './pages/settings/SettingsPage'
import { UsersPage } from './pages/settings/UsersPage'
import { useIdleLock } from './hooks/useIdleLock'

export function App(): ReactNode {
  const [status, setStatus] = useState<AuthStatus | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const s = await call('auth.status')
      setStatus(s)
      if (s.user && !s.locked) setSettings(await loadSettings())
    } catch (e) {
      setFatal(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const lock = useCallback(async () => {
    await call('auth.lock').catch(() => undefined)
    setStatus((s) => (s ? { ...s, locked: true } : s))
  }, [])

  const logout = useCallback(async () => {
    await call('auth.logout').catch(() => undefined)
    setSettings(null)
    await refresh()
  }, [refresh])

  if (fatal) return <div className="center-screen error-box">{fatal}</div>
  if (!status) return <div className="center-screen muted">Loading…</div>
  if (status.needsSetup) return <SetupAdmin onDone={refresh} />
  if (!status.user) return <Login onDone={refresh} />
  if (!settings) {
    return status.locked ? <LockScreen user={status.user} onUnlocked={refresh} onLogout={logout} /> : null
  }

  return (
    <AppProvider
      user={status.user}
      settings={settings}
      reloadSettings={async () => setSettings(await loadSettings())}
      onLock={() => void lock()}
      onLogout={() => void logout()}
    >
      <IdleWatcher minutes={settings.idleLockMinutes} active={!status.locked} onIdle={() => void lock()} />
      <HashRouter>
        <AppShell>
          <Routes>
            <Route path="/" element={<Navigate to="/purchases" replace />} />
            <Route path="/purchases" element={<TradeListPage kind="purchase" />} />
            <Route path="/sales" element={<TradeListPage kind="sale" />} />
            <Route path="/payments/received" element={<PaymentsPage direction="received" />} />
            <Route path="/payments/paid" element={<PaymentsPage direction="paid" />} />
            <Route path="/parties" element={<PartiesPage />} />
            <Route path="/qualities" element={<QualitiesPage />} />
            <Route path="/reports/ledger" element={<PartyLedgerPage />} />
            <Route path="/reports/sales" element={<RegisterPage kind="sale" />} />
            <Route path="/reports/purchases" element={<RegisterPage kind="purchase" />} />
            <Route path="/reports/payments" element={<PaymentsLedgerPage />} />
            <Route path="/reports/outstanding" element={<OutstandingPage />} />
            <Route path="/reports/lot" element={<LotReportPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            {status.user.role === 'admin' && <Route path="/users" element={<UsersPage />} />}
            <Route path="*" element={<Navigate to="/purchases" replace />} />
          </Routes>
        </AppShell>
      </HashRouter>
      {status.locked && (
        <LockScreen
          user={status.user}
          onUnlocked={() => setStatus((s) => (s ? { ...s, locked: false } : s))}
          onLogout={() => void logout()}
        />
      )}
    </AppProvider>
  )
}

function IdleWatcher(props: { minutes: number; active: boolean; onIdle: () => void }): null {
  useIdleLock(props.minutes, props.active, props.onIdle)
  return null
}
