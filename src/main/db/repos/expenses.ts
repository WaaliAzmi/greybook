import type Database from 'better-sqlite3'
import type { Expense, ExpenseCategory, ExpenseFilter, ExpenseInput, PageOf, PageQuery, PaymentMode, PaymentTotals } from '@shared/types'
import { cleanPageQuery } from '@shared/validation'

/* ---------- Categories ---------- */

interface CategoryRow {
  id: number
  name: string
  is_active: number
  expense_count: number
}

const mapCategory = (r: CategoryRow): ExpenseCategory => ({
  id: r.id,
  name: r.name,
  isActive: r.is_active === 1,
  expenseCount: r.expense_count
})

const CATEGORY_SELECT = `SELECT c.*, (SELECT COUNT(*) FROM expenses e WHERE e.category_id = c.id) AS expense_count
  FROM expense_categories c`

export function listCategories(db: Database.Database, includeInactive = false): ExpenseCategory[] {
  return (
    db.prepare(`${CATEGORY_SELECT} ${includeInactive ? '' : 'WHERE c.is_active = 1'} ORDER BY c.name COLLATE NOCASE`).all() as CategoryRow[]
  ).map(mapCategory)
}

export function getCategory(db: Database.Database, id: number): ExpenseCategory | null {
  const r = db.prepare(`${CATEGORY_SELECT} WHERE c.id = ?`).get(id) as CategoryRow | undefined
  return r ? mapCategory(r) : null
}

export function findCategoryByName(db: Database.Database, name: string): ExpenseCategory | null {
  const r = db.prepare(`${CATEGORY_SELECT} WHERE c.name = ?`).get(name) as CategoryRow | undefined
  return r ? mapCategory(r) : null
}

export function insertCategory(db: Database.Database, name: string): ExpenseCategory {
  const info = db.prepare('INSERT INTO expense_categories (name) VALUES (?)').run(name)
  return getCategory(db, Number(info.lastInsertRowid))!
}

export function updateCategory(db: Database.Database, id: number, name: string, isActive: boolean): ExpenseCategory {
  db.prepare(
    "UPDATE expense_categories SET name = ?, is_active = ?, updated_at = datetime('now','localtime') WHERE id = ?"
  ).run(name, isActive ? 1 : 0, id)
  return getCategory(db, id)!
}

export function deleteCategory(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM expense_categories WHERE id = ?').run(id)
}

/* ---------- Expenses ---------- */

interface ExpenseRow {
  id: number
  date: string
  category_id: number
  category_name: string
  amount_paisa: number
  mode: PaymentMode
  reference: string | null
  remarks: string | null
  created_at: string
  updated_at: string
}

const mapExpense = (r: ExpenseRow): Expense => ({
  id: r.id,
  date: r.date,
  categoryId: r.category_id,
  categoryName: r.category_name,
  amountPaisa: r.amount_paisa,
  mode: r.mode,
  reference: r.reference,
  remarks: r.remarks,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

const SELECT = `SELECT e.*, c.name AS category_name FROM expenses e JOIN expense_categories c ON c.id = e.category_id`

function expenseWhere(f: ExpenseFilter): { sql: string; params: Record<string, unknown> } {
  const where: string[] = []
  if (f.from) where.push('e.date >= @from')
  if (f.to) where.push('e.date <= @to')
  if (f.categoryId) where.push('e.category_id = @categoryId')
  if (f.mode) where.push('e.mode = @mode')
  const search = f.search?.trim()
  if (search) where.push("(e.remarks LIKE @search ESCAPE '\\' OR e.reference LIKE @search ESCAPE '\\')")
  return {
    sql: where.length ? 'WHERE ' + where.join(' AND ') : '',
    params: {
      from: f.from ?? null,
      to: f.to ?? null,
      categoryId: f.categoryId ?? null,
      mode: f.mode ?? null,
      search: search ? `%${search.replace(/[\\%_]/g, (c) => '\\' + c)}%` : null
    }
  }
}

export function listExpenses(db: Database.Database, f: ExpenseFilter): Expense[] {
  const w = expenseWhere(f)
  return (db.prepare(`${SELECT} ${w.sql} ORDER BY e.date, e.id`).all(w.params) as ExpenseRow[]).map(mapExpense)
}

/** One batch of expenses by date, with the count and total of every match. */
export function listExpensesPage(db: Database.Database, f: ExpenseFilter & Partial<PageQuery>): PageOf<Expense, PaymentTotals> {
  const q = cleanPageQuery(f)
  const w = expenseWhere(f)
  const agg = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(e.amount_paisa), 0) AS amount FROM expenses e ${w.sql}`).get(w.params) as {
    n: number
    amount: number
  }
  const dir = q.sort === 'desc' ? 'DESC' : 'ASC'
  const rows = db
    .prepare(`${SELECT} ${w.sql} ORDER BY e.date ${dir}, e.id ${dir} LIMIT @limit OFFSET @offset`)
    .all({ ...w.params, limit: q.pageSize, offset: q.offset }) as ExpenseRow[]
  return { rows: rows.map(mapExpense), total: agg.n, page: q.page, pageSize: q.pageSize, totals: { amountPaisa: agg.amount } }
}

export function getExpense(db: Database.Database, id: number): Expense | null {
  const r = db.prepare(`${SELECT} WHERE e.id = ?`).get(id) as ExpenseRow | undefined
  return r ? mapExpense(r) : null
}

export function insertExpense(db: Database.Database, e: ExpenseInput, userId: number | null): Expense {
  const info = db
    .prepare(
      `INSERT INTO expenses (date, category_id, amount_paisa, mode, reference, remarks, save_key, created_by)
       VALUES (@date, @categoryId, @amountPaisa, @mode, @reference, @remarks, @saveKey, @userId)`
    )
    .run({ ...e, saveKey: e.saveKey ?? null, userId })
  return getExpense(db, Number(info.lastInsertRowid))!
}

export function updateExpense(db: Database.Database, id: number, e: ExpenseInput): Expense {
  db.prepare(
    `UPDATE expenses SET date=@date, category_id=@categoryId, amount_paisa=@amountPaisa, mode=@mode, reference=@reference,
       remarks=@remarks, updated_at=datetime('now','localtime') WHERE id=@id`
  ).run({ date: e.date, categoryId: e.categoryId, amountPaisa: e.amountPaisa, mode: e.mode, reference: e.reference, remarks: e.remarks, id })
  return getExpense(db, id)!
}

export function deleteExpense(db: Database.Database, id: number): void {
  db.prepare('DELETE FROM expenses WHERE id = ?').run(id)
}
