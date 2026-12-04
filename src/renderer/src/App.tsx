import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { HashRouter, Route } from 'react-router-dom'
import type { AuthStatus, Settings } from '@shared/types'
import { call } from './api'
import { AppProvider, loadSettings } from './context'
import { AppShell } from './components/layout/AppShell'
import { AppRoutes } from './components/layout/AppRoutes'
import { SetupAdmin } from './pages/auth/SetupAdmin'
import { Login } from './pages/auth/Login'
import { LockScreen } from './pages/auth/LockScreen'
import { UsersPage } from './pages/settings/UsersPage'
import { IdleWatcher } from './hooks/useIdleLock'
import { AppSkeleton } from './components/ListControls'

/** Desktop app: local accounts held by the Electron main process. */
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

  const unlock = (password: string): Promise<void> => call('auth.unlock', { password })

  if (fatal) return <div className="center-screen error-box">{fatal}</div>
  if (!status) return <AppSkeleton />
  if (status.needsSetup) return <SetupAdmin onDone={refresh} />
  if (!status.user) return <Login onDone={refresh} />
  if (!settings) {
    return status.locked ? (
      <LockScreen name={status.user.username} onUnlock={unlock} onUnlocked={refresh} onLogout={logout} />
    ) : (
      <AppSkeleton />
    )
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
          <AppRoutes>{status.user.role === 'admin' && <Route path="/users" element={<UsersPage />} />}</AppRoutes>
        </AppShell>
      </HashRouter>
      {status.locked && (
        <LockScreen
          name={status.user.username}
          onUnlock={unlock}
          onUnlocked={() => setStatus((s) => (s ? { ...s, locked: false } : s))}
          onLogout={() => void logout()}
        />
      )}
    </AppProvider>
  )
}

