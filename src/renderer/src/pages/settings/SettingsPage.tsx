import { useState, type ReactNode } from 'react'
import { formatPercent, parseMoney, parsePercent, toEditText, URDU_SIDES } from '@shared/money'
import type { Settings } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp } from '../../context'
import { Field, Form } from '../../components/Form'
import { DecimalInput, IntInput } from '../../components/inputs'
import { getPlatform } from '../../platform'

/** `dataSection`: the host's own "Your data" panel (the cloud app's backup download and restore). */
export function SettingsPage({ dataSection }: { dataSection?: ReactNode }): ReactNode {
  const { user, settings, reloadSettings, toast } = useApp()
  const isAdmin = user.role === 'admin'
  const [s, setS] = useState<Settings>(settings)
  const [gst, setGst] = useState(toEditText(settings.defaultGstBp))
  const [idle, setIdle] = useState(String(settings.idleLockMinutes))
  const [cash, setCash] = useState(toEditText(settings.openingCashPaisa))
  const [bank, setBank] = useState(toEditText(settings.openingBankPaisa))
  const [busy, setBusy] = useState(false)

  const saveSettings = async (): Promise<void> => {
    const gstBp = parsePercent(gst)
    const minutes = Number(idle)
    if (gstBp === null || gstBp > 10000) return toast('GST rate must be between 0 and 100', 'error')
    const gstChanged = gstBp !== settings.defaultGstBp
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 480) return toast('Auto-lock must be 1–480 minutes', 'error')
    const openingCashPaisa = cash.trim() === '' ? 0 : parseMoney(cash)
    const openingBankPaisa = bank.trim() === '' ? 0 : parseMoney(bank)
    if (openingCashPaisa === null || openingBankPaisa === null) return toast('Enter the opening cash and bank as amounts', 'error')
    setBusy(true)
    try {
      await call('settings.update', { ...s, defaultGstBp: gstBp, idleLockMinutes: minutes, openingCashPaisa, openingBankPaisa })
      await reloadSettings()
      toast(
        gstChanged
          ? `Settings saved. New entries will use ${formatPercent(gstBp)}% GST; saved entries keep their rate.`
          : 'Settings saved'
      )
    } catch (err) {
      toast(errorText(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  const backup = async (): Promise<void> => {
    try {
      const r = await call('backup.create')
      if (r) toast(`Backup saved to ${r.path}`)
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  const restore = async (): Promise<void> => {
    try {
      const r = await call('backup.restore')
      if (r.restarting) toast('Backup restored. Restarting…')
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  return (
    <div className="page narrow">
      <div className="page-head">
        <h1>Settings</h1>
      </div>

      <section className="card">
        <h2>Business details</h2>
        <p className="muted small">Printed at the top of every report.{!isAdmin && ' Only an admin can change these.'}</p>
        <Form onSubmit={() => void saveSettings()}>
          <fieldset disabled={!isAdmin || busy}>
            <div className="grid-form cols-2">
              <Field label="Business name" className="span-2">
                <input value={s.businessName} onChange={(e) => setS({ ...s, businessName: e.target.value })} />
              </Field>
              <Field label="Address" className="span-2">
                <input value={s.businessAddress} onChange={(e) => setS({ ...s, businessAddress: e.target.value })} />
              </Field>
              <Field label="Phone">
                <input value={s.businessPhone} onChange={(e) => setS({ ...s, businessPhone: e.target.value })} />
              </Field>
              <Field label="NTN / STRN" hint="Printed on bills of sale and purchase.">
                <input value={s.businessNtn} onChange={(e) => setS({ ...s, businessNtn: e.target.value })} maxLength={60} />
              </Field>
              <Field label="GST rate %" hint="Used for new purchases and sales. Saved entries keep their own rate.">
                <DecimalInput value={gst} onChange={setGst} />
              </Field>
              <Field label="Auto-lock after (minutes idle)">
                <IntInput value={idle} onChange={setIdle} />
              </Field>
              <Field label="Report paper size">
                <select
                  value={s.reportPaper}
                  onChange={(e) => setS({ ...s, reportPaper: e.target.value as Settings['reportPaper'] })}
                >
                  <option value="A4">A4</option>
                  <option value="Legal">Legal (more room for wide ledgers)</option>
                </select>
              </Field>
              <Field label="Opening cash in hand (Rs)" hint="Cash before the first record. Used by the Cash & Bank Book and Trial Balance.">
                <DecimalInput value={cash} onChange={setCash} />
              </Field>
              <Field label="Opening bank balance (Rs)" hint="Bank balance before the first record.">
                <DecimalInput value={bank} onChange={setBank} />
              </Field>
            </div>
            {isAdmin && (
              <div className="actions">
                <button type="submit" className="primary">
                  Save settings
                </button>
              </div>
            )}
          </fieldset>
        </Form>
      </section>

      {getPlatform().kind === 'web' ? (
        (dataSection ?? (
          <section className="card">
            <h2>Your data</h2>
            <p className="muted small">
              Your records are stored securely in the cloud and backed up automatically. Any report can be saved as Excel
              or PDF from its page.
            </p>
          </section>
        ))
      ) : (
      <section className="card">
        <h2>Backup and restore</h2>
        <p className="muted small">
          A backup is a single <code>.db</code> file holding all your data. Keep copies on a USB drive or cloud folder.
        </p>
        <div className="actions left">
          <button className="primary" onClick={() => void backup()}>
            Back up now…
          </button>
          {isAdmin && (
            <button className="danger" onClick={() => void restore()}>
              Restore from backup…
            </button>
          )}
        </div>
        {isAdmin && (
          <p className="muted small">
            Restoring replaces all current data. Your current data is first saved as a safety copy in the app data folder,
            then GreyBook restarts.
          </p>
        )}
      </section>
      )}

      <UrduSides />

      <ChangePassword />
    </div>
  )
}

/** This person's choice (each login has its own): Dr / Cr in plain Urdu. */
function UrduSides(): ReactNode {
  const { urduSides, setUrduSides } = useApp()
  return (
    <section className="card">
      <h2>Dr / Cr in Urdu</h2>
      <label className="check-row">
        <input type="checkbox" checked={urduSides} onChange={(e) => setUrduSides(e.target.checked)} />
        <span>
          Show Dr as <b lang="ur">{URDU_SIDES.Dr}</b> and Cr as <b lang="ur">{URDU_SIDES.Cr}</b>
        </span>
      </label>
      <p className="muted small">
        Only for you, on this {getPlatform().kind === 'web' ? 'browser' : 'computer'}. Used on screen and in printed reports
        and PDFs; Excel files keep Dr / Cr.
      </p>
    </section>
  )
}

function ChangePassword(): ReactNode {
  const { toast } = useApp()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async (): Promise<void> => {
    setError(null)
    if (next !== confirm) return setError('New passwords do not match.')
    try {
      await getPlatform().changePassword(current, next)
      setCurrent('')
      setNext('')
      setConfirm('')
      toast('Password changed')
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <section className="card">
      <h2>Change my password</h2>
      <Form onSubmit={() => void submit()}>
        <div className="grid-form cols-3">
          <Field label="Current password">
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field label="New password">
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
          <Field label="Confirm new password">
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="actions">
          <button type="submit">Change password</button>
        </div>
      </Form>
    </section>
  )
}
