import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// handlers.ts loads Electron, so it is read as text: the 'user' role gets no dashboard and no
// statements, but keeps the entries, the investors and the reports
describe('admin-only API methods (desktop)', () => {
  const src = readFileSync(join(__dirname, '../src/main/ipc/handlers.ts'), 'utf8').replace(/\r\n/g, '\n')
  const accessOf = (method: string): string | undefined =>
    new RegExp(`'${method.replace('.', '\\.')}': \\{\\s*access: '(\\w+)'`).exec(src)?.[1]
  const reports = [...src.matchAll(/'(reports\.\w+)':/g)].map((m) => m[1])
  const adminOnly = [
    'reports.dashboard',
    'reports.profitLoss',
    'reports.balanceSheet',
    'reports.trialBalance',
    'reports.cashBook',
    'reports.gstSummary',
    // Check books compares the statements' figures, so it is for admins too
    'reports.checkBooks'
  ]

  it('the dashboard and the statements are for admins', () => {
    expect(reports.length).toBe(14)
    for (const m of adminOnly) expect(accessOf(m), m).toBe('admin')
  })

  it('entries, investors and the reports stay open to the user role', () => {
    const open = [
      ...reports.filter((r) => !adminOnly.includes(r)),
      'investors.receivedFor',
      'records.get',
      'records.similar',
      'profits.create',
      'profits.update',
      'profits.delete',
      'entries.create',
      'payments.create',
      'parties.create',
      'expenses.create',
      'bills.create'
    ]
    expect(open).toContain('reports.investor')
    for (const m of open) expect(accessOf(m), m).toBe('user')
  })
})
