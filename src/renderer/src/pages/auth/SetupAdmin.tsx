import { useState, type FormEvent, type ReactNode } from 'react'
import logoBanner from '../../assets/logo-banner.png'
import { call, errorText } from '../../api'

export function SetupAdmin({ onDone }: { onDone: () => void }): ReactNode {
  const [username, setUsername] = useState('admin')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (password !== confirm) return setError('Passwords do not match.')
    setBusy(true)
    setError(null)
    try {
      await call('auth.setup', { username, password })
      onDone()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="center-screen">
      <form className="auth-card" onSubmit={submit}>
        <img className="auth-logo" src={logoBanner} alt="GreyBook" draggable={false} />
        <p className="muted">Welcome. Create the admin account to get started.</p>
        <label className="field">
          <span>Admin username</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
        </label>
        <label className="field">
          <span>Password (min. 6 characters)</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="field">
          <span>Confirm password</span>
          <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        {error && <div className="form-error">{error}</div>}
        <button className={`primary wide ${busy ? 'busy' : ''}`} disabled={busy}>
          Create admin account
        </button>
      </form>
    </div>
  )
}
