import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { SessionUser, Settings } from '@shared/types'
import { call } from './api'

export interface ToastAction {
  label: string
  run: () => void
}
interface Toast {
  id: number
  text: string
  kind: 'ok' | 'error'
  action?: ToastAction
}

export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
}

interface AppCtx {
  user: SessionUser
  settings: Settings
  reloadSettings: () => Promise<void>
  toast: (text: string, kind?: 'ok' | 'error', action?: ToastAction) => void
  confirm: (opts: ConfirmOptions) => Promise<boolean>
  lock: () => void
  logout: () => void
}

const Ctx = createContext<AppCtx | null>(null)

export function useApp(): AppCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useApp outside provider')
  return c
}

export function AppProvider(props: {
  user: SessionUser
  settings: Settings
  reloadSettings: () => Promise<void>
  onLock: () => void
  onLogout: () => void
  children: ReactNode
}): ReactNode {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null)
  const nextId = useRef(1)

  const toast = useCallback((text: string, kind: 'ok' | 'error' = 'ok', action?: ToastAction) => {
    const id = nextId.current++
    setToasts((t) => [...t, { id, text, kind, action }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 8000 : kind === 'error' ? 6000 : 3000)
  }, [])

  const confirm = useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...opts, resolve })),
    []
  )

  const value: AppCtx = {
    user: props.user,
    settings: props.settings,
    reloadSettings: props.reloadSettings,
    toast,
    confirm,
    lock: props.onLock,
    logout: props.onLogout
  }

  return (
    <Ctx.Provider value={value}>
      {props.children}
      {pending && (
        <ConfirmBox
          opts={pending}
          onDone={(v) => {
            pending.resolve(v)
            setPending(null)
          }}
        />
      )}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <span>{t.text}</span>
            {t.action && (
              <button className="link" onClick={t.action.run}>
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

/** Cancel has focus by default, so a stray Enter never deletes anything. */
function ConfirmBox({ opts, onDone }: { opts: ConfirmOptions; onDone: (v: boolean) => void }): ReactNode {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => cancelRef.current?.focus(), [])
  return (
    <div
      className="overlay"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onDone(false)
        }
      }}
    >
      <div className="dialog confirm" role="alertdialog" aria-modal="true">
        <h2>{opts.title}</h2>
        <p>{opts.message}</p>
        <div className="actions">
          <button ref={cancelRef} onClick={() => onDone(false)}>
            Cancel
          </button>
          <button className={opts.danger ? 'danger' : 'primary'} onClick={() => onDone(true)}>
            {opts.confirmLabel ?? 'OK'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Load data and keep error/loading state; `reload` re-runs the loader. */
export function useLoader<T>(load: () => Promise<T>, deps: unknown[]): {
  data: T | null
  error: string | null
  loading: boolean
  reload: () => void
  setData: (update: (d: T | null) => T | null) => void
} {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    setLoading(true)
    load()
      .then((d) => {
        if (live) {
          setData(d)
          setError(null)
        }
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  return { data, error, loading, reload: () => setTick((t) => t + 1), setData }
}

export async function loadSettings(): Promise<Settings> {
  return call('settings.get')
}
