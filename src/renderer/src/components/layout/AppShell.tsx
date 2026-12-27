import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useApp } from '../../context'
import logoOnDark from '../../assets/logo-on-dark.png'

export interface NavItem {
  to: string
  label: string
  /** shown to admins only (the 'user' role doesn't see the dashboard or the statements) */
  admin?: boolean
  /** a coloured marker: red for purchases, green for sales */
  tone?: 'purchase' | 'sale' | 'ledger'
}

/** The desktop app's Admin menu; another front end can pass its own. */
export const DESKTOP_ADMIN_NAV: NavItem[] = [
  { to: '/settings', label: 'Settings' },
  { to: '/users', label: 'Users', admin: true }
]

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Overview',
    items: [{ to: '/dashboard', label: 'Dashboard', admin: true }]
  },
  {
    group: 'Entries',
    items: [
      { to: '/purchases', label: 'Purchases', tone: 'purchase' },
      { to: '/sales', label: 'Sales', tone: 'sale' },
      { to: '/bills', label: 'Bills' },
      { to: '/payments/received', label: 'Payments Received' },
      { to: '/payments/paid', label: 'Payments Paid' },
      { to: '/parties', label: 'Parties' },
      { to: '/investors', label: 'Investors' },
      { to: '/brokers', label: 'Brokers' },
      { to: '/expenses', label: 'Expenses' },
      { to: '/other-entries', label: 'Other Entries' },
      { to: '/qualities', label: 'Qualities' }
    ]
  },
  {
    group: 'Reports',
    items: [
      { to: '/reports/ledger', label: 'Party Ledger', tone: 'ledger' },
      { to: '/reports/sales', label: 'Sales Register', tone: 'sale' },
      { to: '/reports/purchases', label: 'Purchase Register', tone: 'purchase' },
      { to: '/reports/payments', label: 'Payments Ledger' },
      { to: '/reports/outstanding', label: 'Outstanding Summary' },
      { to: '/reports/lot', label: 'Lot Report' },
      { to: '/reports/investor', label: 'Investor Statement' },
      { to: '/reports/expenses', label: 'Expense Report' },
      { to: '/reports/check-books', label: 'Check books', admin: true }
    ]
  },
  {
    group: 'Statements',
    items: [
      { to: '/statements/profit-loss', label: 'Profit & Loss', admin: true },
      { to: '/statements/balance-sheet', label: 'Balance Sheet', admin: true },
      { to: '/statements/trial-balance', label: 'Trial Balance', admin: true },
      { to: '/statements/cash-book', label: 'Cash & Bank Book', admin: true },
      { to: '/statements/gst', label: 'GST Summary', admin: true }
    ]
  }
]

export function AppShell({
  children,
  adminNav = DESKTOP_ADMIN_NAV,
  banner
}: {
  children: ReactNode
  adminNav?: NavItem[]
  /** an optional notice shown above every page */
  banner?: ReactNode
}): ReactNode {
  const { user, settings, lock, logout } = useApp()
  const groups = [...NAV, { group: 'Admin', items: adminNav }]
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.admin || user.role === 'admin') }))
    .filter((g) => g.items.length > 0)
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src={logoOnDark} alt="GreyBook" draggable={false} />
          {settings.businessName && <div className="brand-biz">{settings.businessName}</div>}
        </div>
        <nav>
          {groups.map((g) => (
            <div key={g.group} className="nav-group">
              <div className="nav-title">{g.group}</div>
              {g.items.map((i) => (
                  <NavLink key={i.to} to={i.to} className={({ isActive }) => [isActive ? 'active' : '', i.tone ? `tone-${i.tone}` : ''].join(' ').trim()}
                  >
                    {i.label}
                  </NavLink>
                ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="who" title={user.username}>
            {user.username} <span className="badge">{user.role}</span>
          </div>
          <div className="foot-actions">
            <button onClick={lock} title="Lock the app now">
              Lock
            </button>
            <button onClick={logout}>Logout</button>
          </div>
        </div>
      </aside>
      <main className="content">
        {banner && <div className="app-banner">{banner}</div>}
        {children}
      </main>
    </div>
  )
}
