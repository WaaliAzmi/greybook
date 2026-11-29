import { useState, type ReactNode } from 'react'
import { formatDate } from '@shared/dates'
import type { Role, User } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { Field, Form } from '../../components/Form'
import { Modal } from '../../components/Modal'

export function UsersPage(): ReactNode {
  const { user: me, toast, confirm } = useApp()
  const list = useLoader(() => call('users.list'), [])
  const [adding, setAdding] = useState(false)
  const [resetting, setResetting] = useState<User | null>(null)

  const setRole = async (u: User, role: Role): Promise<void> => {
    try {
      await call('users.setRole', { id: u.id, role })
      toast(`${u.username} is now ${role === 'admin' ? 'an admin' : 'a user'}`)
    } catch (err) {
      toast(errorText(err), 'error')
    }
    list.reload()
  }

  const remove = async (u: User): Promise<void> => {
    const ok = await confirm({
      title: 'Remove user?',
      message: `${u.username} will no longer be able to log in. Their past entries are kept.`,
      confirmLabel: 'Remove',
      danger: true
    })
    if (!ok) return
    try {
      await call('users.remove', { id: u.id })
      toast('User removed')
      list.reload()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  return (
    <div className="page narrow">
      <div className="page-head">
        <h1>Users</h1>
        <button className="primary" onClick={() => setAdding(true)}>
          Add user
        </button>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <div className="table-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>Username</th>
              <th>Role</th>
              <th>Created</th>
              <th className="actions-col" />
            </tr>
          </thead>
          <tbody>
            {(list.data ?? []).map((u) => (
              <tr key={u.id}>
                <td>
                  {u.username}
                  {u.id === me.id && <span className="muted small"> (you)</span>}
                </td>
                <td>
                  <select value={u.role} onChange={(e) => void setRole(u, e.target.value as Role)}>
                    <option value="admin">Admin</option>
                    <option value="user">User</option>
                  </select>
                </td>
                <td>{formatDate(u.createdAt)}</td>
                <td className="actions-col">
                  <button className="small" onClick={() => setResetting(u)}>
                    Reset password
                  </button>
                  {u.id !== me.id && (
                    <button className="small danger-text" onClick={() => void remove(u)}>
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Admins can manage users, change settings and restore backups. Users can enter data, view reports and make backups.
      </p>
      {adding && <AddUser onClose={() => setAdding(false)} onSaved={list.reload} />}
      {resetting && <ResetPassword user={resetting} onClose={() => setResetting(null)} />}
    </div>
  )
}

function AddUser(props: { onClose: () => void; onSaved: () => void }): ReactNode {
  const { toast } = useApp()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('user')
  const [error, setError] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    try {
      await call('users.create', { username, password, role })
      toast(`User ${username} added`)
      props.onSaved()
      props.onClose()
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <Modal title="Add user" onClose={props.onClose}>
      <Form onSubmit={() => void save()}>
        <div className="grid-form cols-2">
          <Field label="Username">
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
          </Field>
          <Field label="Role">
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="user">User</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <Field label="Password (min. 6 characters)" className="span-2">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="actions">
          <button type="button" onClick={props.onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Add user
          </button>
        </div>
      </Form>
    </Modal>
  )
}

function ResetPassword(props: { user: User; onClose: () => void }): ReactNode {
  const { toast } = useApp()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    try {
      await call('users.resetPassword', { id: props.user.id, newPassword: password })
      toast(`Password reset for ${props.user.username}`)
      props.onClose()
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <Modal title={`Reset password — ${props.user.username}`} onClose={props.onClose}>
      <Form onSubmit={() => void save()}>
        <Field label="New password (min. 6 characters)">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </Field>
        {error && <div className="form-error">{error}</div>}
        <div className="actions">
          <button type="button" onClick={props.onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Reset password
          </button>
        </div>
      </Form>
    </Modal>
  )
}
