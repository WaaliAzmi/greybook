import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// handlers.ts loads Electron, so it is read as text: the 'user' role gets no dashboard, reports,
// statements or investor figures, but keeps the party summaries on the entry pages
describe('admin-only API methods (desktop)', () => {
  const src = readFileSync(join(__dirname, '../src/main/ipc/handlers.ts'), 'utf8').replace(/\r\n/g, '\n')
  const accessOf = (method: string): string | undefined =>
    new RegExp(`'${method.replace('.', '\\.')}': \\{\\s*access: '(\\w+)'`).exec(src)?.[1]

  it('reports, statements, the dashboard and investor figures are for admins', () => {
    const reports = [...src.matchAll(/'(reports\.\w+)':/g)].map((m) => m[1])
    expect(reports).toContain('reports.dashboard')
    expect(reports.length).toBe(13)
    const forEntryPages = ['reports.outstanding', 'reports.partyActivity']
    for (const m of [...reports.filter((r) => !forEntryPages.includes(r)), 'investors.receivedFor', 'profits.create', 'profits.update', 'profits.delete']) {
      expect(accessOf(m), m).toBe('admin')
    }
  })

  it('entries, and the party summaries on the entry pages, stay open to the user role', () => {
    for (const m of ['reports.outstanding', 'reports.partyActivity', 'entries.create', 'payments.create', 'parties.create', 'expenses.create', 'bills.create']) {
      expect(accessOf(m), m).toBe('user')
    }
  })
})
