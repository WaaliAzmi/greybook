import { useState, type FormEvent, type ReactNode } from 'react'
import logoBanner from '../../assets/logo-banner.png'
import { errorText } from '../../api'

/** Covers the whole window (data underneath stays hidden) until the password is entered. */
export function LockScreen(props: {
  /** the signed-in name shown on the card */
  name: string
  /** checks the password; rejects with a message to show */
  onUnlock: (password: string) => Promise<void>
  onUnlocked: () => void
  onLogout: () => void
}): ReactNode {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await props.onUnlock(password)
      props.onUnlocked()
    } catch (err) {
      setError(errorText(err))
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="lock-screen">
      <form className="auth-card" onSubmit={submit}>
        <img className="auth-logo" src={logoBanner} alt="GreyBook" draggable={false} />
        <h1>Locked</h1>
        <p className="muted">
          GreyBook was locked. Enter the password for <b>{props.name}</b> to continue.
        </p>
        <label className="field">
          <span>Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </label>
        {error && <div className="form-error">{error}</div>}
        <button className={`primary wide ${busy ? 'busy' : ''}`} disabled={busy}>
          Unlock
        </button>
        <button type="button" className="link wide" onClick={props.onLogout}>
          Log out and switch user
        </button>
      </form>
    </div>
  )
}
