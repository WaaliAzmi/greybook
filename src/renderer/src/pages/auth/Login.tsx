import { useState, type FormEvent, type ReactNode } from 'react'
import logoBanner from '../../assets/logo-banner.png'
import { call, errorText } from '../../api'

export function Login({ onDone }: { onDone: () => void }): ReactNode {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await call('auth.login', { username, password })
      onDone()
    } catch (err) {
      setError(errorText(err))
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="center-screen">
      <form className="auth-card" onSubmit={submit}>
        <img className="auth-logo" src={logoBanner} alt="GreyBook" draggable={false} />
        <p className="muted">Log in to continue.</p>
        <label className="field">
          <span>Username</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <div className="form-error">{error}</div>}
        <button className={`primary wide ${busy ? 'busy' : ''}`} disabled={busy}>
          Log in
        </button>
      </form>
    </div>
  )
}
