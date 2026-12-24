import { useState, type ReactNode } from 'react'
import { isIsoDate, today } from '@shared/dates'
import { formatRs, parseMoney, toEditText } from '@shared/money'
import { PAYMENT_MODES, PAYMENT_MODE_LABEL, type Expense, type ExpenseCategory, type ExpenseInput, type PaymentMode } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp, useLoader } from '../../context'
import { Combobox } from '../../components/Combobox'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Calc, Field, Form } from '../../components/Form'
import { DateInput, DateRange, DecimalInput } from '../../components/inputs'
import { Modal } from '../../components/Modal'
import { FiltersButton, Pager } from '../../components/ListControls'
import { useFilters, usePagedList } from '../../hooks/usePagedList'
import { useAltKey } from '../../hooks/useHotkey'
import { okIfLooksSaved, useSaveKey } from '../../hooks/useSaveKey'

const columns: DataColumn<Expense>[] = [
  { header: 'Date', type: 'date', value: (e) => e.date },
  { header: 'Category', type: 'text', value: (e) => e.categoryName },
  { header: 'Amount', type: 'money', value: (e) => e.amountPaisa },
  { header: 'Mode', type: 'text', value: (e) => PAYMENT_MODE_LABEL[e.mode] },
  { header: 'Reference / Cheque No.', type: 'text', value: (e) => e.reference },
  { header: 'Remarks', type: 'text', value: (e) => e.remarks }
]

/** Business expenses (rent, salaries, electricity…) by category; they count on the Profit & Loss. */
export function ExpensesPage(): ReactNode {
  const { toast, confirm } = useApp()
  const [editing, setEditing] = useState<Expense | 'new' | null>(null)
  const [managing, setManaging] = useState(false)
  const categories = useLoader(() => call('expenseCategories.list', { includeInactive: true }), [])
  const filters = useFilters({ from: '', to: '', categoryId: null as number | null, mode: '' as '' | PaymentMode, search: '' })
  const { from, to, categoryId, mode, search } = filters.applied
  const list = usePagedList('expenses', (q) => call('expenses.page', q), {
    from: from || undefined,
    to: to || undefined,
    categoryId: categoryId ?? undefined,
    mode: mode || undefined,
    search: search.trim() || undefined
  })
  useAltKey('n', () => setEditing('new'))

  const remove = async (e: Expense): Promise<void> => {
    const ok = await confirm({
      title: 'Delete expense?',
      message: `${e.categoryName} · ${e.date} · ${formatRs(e.amountPaisa)}. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await call('expenses.delete', { id: e.id })
      toast('Deleted')
      list.reload()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  const n = list.data?.total ?? 0
  const addCategory = (c: ExpenseCategory): void =>
    categories.setData((all) => [...(all ?? []).filter((x) => x.id !== c.id), c].sort((a, b) => a.name.localeCompare(b.name)))
  const formCategories = (categories.data ?? []).filter(
    (c) => c.isActive || (editing !== 'new' && editing !== null && editing.categoryId === c.id)
  )
  return (
    <div className="page fill">
      <div className="page-head">
        <h1>Expenses</h1>
        <span className="head-actions">
          <button onClick={() => setManaging(true)}>Categories</button>
          <button className="primary" onClick={() => setEditing('new')}>
            New Expense <kbd>Alt+N</kbd>
          </button>
        </span>
      </div>
      <div className="list-toolbar">
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <DateRange from={filters.draft.from} to={filters.draft.to} onChange={(a, b) => filters.setDraft({ from: a, to: b })} />
          <label className="field inline grow">
            <span>Category</span>
            <Combobox
              items={categories.data ?? []}
              value={filters.draft.categoryId}
              onChange={(v) => filters.setDraft({ categoryId: v })}
              allowClear
              placeholder="All"
            />
          </label>
          <label className="field inline">
            <span>Mode</span>
            <select value={filters.draft.mode} onChange={(e) => filters.setDraft({ mode: e.target.value as '' | PaymentMode })}>
              <option value="">All</option>
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_MODE_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="field inline grow">
            <span>Remarks / Ref</span>
            <input value={filters.draft.search} onChange={(e) => filters.setDraft({ search: e.target.value })} placeholder="Search" />
          </label>
        </FiltersButton>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={list.rows}
        totals={
          list.data ? { 1: `Total of ${n.toLocaleString('en-PK')} expense${n === 1 ? '' : 's'}`, 2: list.data.totals.amountPaisa } : undefined
        }
        onOpen={setEditing}
        onDelete={(e) => void remove(e)}
        loading={list.firstLoad}
        busy={list.loading && !list.firstLoad}
        skeletonRows={Math.min(list.pageSize, 12)}
        emptyText={filters.activeCount ? 'No expenses match these filters' : 'No expenses yet. Press Alt+N to add one.'}
      />
      <Pager
        page={list.page}
        pageSize={list.pageSize}
        total={n}
        loading={list.loading}
        onPage={list.setPage}
        onPageSize={list.setPageSize}
        sort={list.sort}
        onSort={list.setSort}
        noun="expenses"
      />
      {editing && (
        <ExpenseForm
          expense={editing === 'new' ? null : editing}
          categories={formCategories}
          onCategoryAdded={addCategory}
          onClose={() => setEditing(null)}
          onSaved={list.reload}
        />
      )}
      {managing && (
        <CategoriesDialog
          categories={categories.data ?? []}
          onChanged={() => {
            categories.reload()
            list.reload()
          }}
          onClose={() => setManaging(false)}
        />
      )}
    </div>
  )
}

export function ExpenseForm(props: {
  expense: Expense | null
  categories: ExpenseCategory[]
  onCategoryAdded: (c: ExpenseCategory) => void
  onClose: () => void
  onSaved: () => void
}): ReactNode {
  const { toast, confirm } = useApp()
  const x = props.expense
  const saveKeys = useSaveKey()
  const [date, setDate] = useState(x?.date ?? today())
  const [categoryId, setCategoryId] = useState<number | null>(x?.categoryId ?? null)
  const [amount, setAmount] = useState(x ? toEditText(x.amountPaisa) : '')
  const [mode, setMode] = useState<PaymentMode>(x?.mode ?? 'cash')
  const [reference, setReference] = useState(x?.reference ?? '')
  const [remarks, setRemarks] = useState(x?.remarks ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async (): Promise<void> => {
    if (busy) return
    const e: Record<string, string> = {}
    if (!isIsoDate(date)) e.date = 'Required'
    if (!categoryId) e.category = 'Pick or add a category'
    const amountPaisa = parseMoney(amount)
    if (amountPaisa === null || amountPaisa <= 0) e.amount = 'Must be greater than 0'
    if (mode === 'cheque' && !reference.trim()) e.reference = 'Enter the cheque number'
    setErrors(e)
    if (Object.keys(e).length) return
    const input: ExpenseInput = {
      date,
      categoryId: categoryId!,
      amountPaisa: amountPaisa!,
      mode,
      reference: reference.trim() || null,
      remarks: remarks.trim() || null
    }
    setBusy(true)
    setFormError(null)
    try {
      if (x) await call('expenses.update', { ...input, id: x.id })
      else {
        // the same new expense sent again after its answer was lost: it was already checked
        const ok =
          saveKeys.sentBefore(input) ||
          (await okIfLooksSaved({ kind: 'expense', categoryId: input.categoryId, amountPaisa: input.amountPaisa, date: input.date }, 'expense', confirm))
        if (!ok) return
        await call('expenses.create', { ...input, saveKey: saveKeys.keyFor(input) })
        saveKeys.saved()
      }
      toast(x ? 'Expense updated' : 'Expense saved')
      props.onSaved()
      props.onClose()
    } catch (err) {
      setFormError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={x ? 'Edit Expense' : 'New Expense'} onClose={props.onClose}>
      <Form onSubmit={() => void save()}>
        <div className="grid-form cols-2">
          <Field label="Date" error={errors.date}>
            <DateInput value={date} onChange={setDate} autoFocus />
          </Field>
          <Field label="Amount (Rs)" error={errors.amount}>
            <DecimalInput value={amount} onChange={setAmount} />
          </Field>
          <Field label="Category" error={errors.category} className="span-2">
            <Combobox
              items={props.categories}
              value={categoryId}
              onChange={setCategoryId}
              placeholder="Type to search or add…"
              createLabel={(t) => `Save new category "${t}"`}
              onCreate={async (name) => {
                try {
                  const c = await call('expenseCategories.create', { name })
                  props.onCategoryAdded(c)
                  toast(`Category saved: ${c.name}`)
                  return c
                } catch (err) {
                  toast(errorText(err), 'error')
                  return null
                }
              }}
            />
          </Field>
          <Field label="Mode">
            <select value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_MODE_LABEL[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reference / Cheque No." error={errors.reference}>
            <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} />
          </Field>
          <Field label="Remarks" className="span-2">
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={300} placeholder="e.g. Shop rent for December" />
          </Field>
        </div>
        {formError && <div className="form-error">{formError}</div>}
        <div className="actions">
          <span className="muted small">Enter = Save · Esc = Close</span>
          <button type="button" onClick={props.onClose}>
            Close
          </button>
          <button type="submit" className={`primary ${busy ? 'busy' : ''}`} disabled={busy}>
            Save
          </button>
        </div>
      </Form>
    </Modal>
  )
}

const categoryColumns: DataColumn<ExpenseCategory>[] = [
  { header: 'Category', type: 'text', value: (c) => c.name },
  { header: 'Expenses', type: 'int', value: (c) => c.expenseCount },
  { header: 'Status', type: 'text', value: (c) => (c.isActive ? 'Active' : 'Inactive') }
]

/** Add, rename, hide or delete expense categories. */
function CategoriesDialog(props: { categories: ExpenseCategory[]; onChanged: () => void; onClose: () => void }): ReactNode {
  const { toast, confirm } = useApp()
  const [editing, setEditing] = useState<ExpenseCategory | 'new' | null>(null)
  const remove = async (c: ExpenseCategory): Promise<void> => {
    const ok = await confirm({
      title: 'Delete category?',
      message:
        c.expenseCount > 0
          ? `"${c.name}" is used on ${c.expenseCount} expense${c.expenseCount === 1 ? '' : 's'}, so it cannot be deleted. Edit it and untick "Active" to hide it instead.`
          : `Delete "${c.name}"?`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await call('expenseCategories.delete', { id: c.id })
      toast('Category deleted')
      props.onChanged()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }
  return (
    <Modal title="Expense Categories" onClose={props.onClose} wide>
      <div className="list-toolbar">
        <span className="muted small grow">e.g. Rent, Salaries, Electricity, Transport. Renaming changes it on every expense.</span>
        <button className="primary" onClick={() => setEditing('new')}>
          New Category
        </button>
      </div>
      <DataTable
        columns={categoryColumns}
        rows={props.categories}
        onOpen={setEditing}
        onDelete={(c) => void remove(c)}
        emptyText="No categories yet"
      />
      <div className="actions">
        <button type="button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {editing && (
        <CategoryForm category={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={props.onChanged} />
      )}
    </Modal>
  )
}

function CategoryForm(props: { category: ExpenseCategory | null; onClose: () => void; onSaved: () => void }): ReactNode {
  const { toast } = useApp()
  const c = props.category
  const [name, setName] = useState(c?.name ?? '')
  const [isActive, setIsActive] = useState(c?.isActive ?? true)
  const [error, setError] = useState<string | null>(null)
  const save = async (): Promise<void> => {
    if (!name.trim()) return setError('Enter the category name.')
    try {
      if (c) await call('expenseCategories.update', { id: c.id, name, isActive })
      else await call('expenseCategories.create', { name })
      toast(c ? 'Category updated' : 'Category saved')
      props.onSaved()
      props.onClose()
    } catch (err) {
      setError(errorText(err))
    }
  }
  return (
    <Modal title={c ? 'Edit Category' : 'New Category'} onClose={props.onClose}>
      <Form onSubmit={() => void save()}>
        <Field label="Category name">
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={80} />
        </Field>
        {c && (
          <label className="field check" style={{ marginTop: 12 }}>
            <span>Active (shown when adding expenses)</span>
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          </label>
        )}
        {c && c.expenseCount > 0 && <Calc label="Used on" value={`${c.expenseCount} expense${c.expenseCount === 1 ? '' : 's'}`} />}
        {error && <div className="form-error">{error}</div>}
        <div className="actions">
          <span className="muted small">Enter = Save · Esc = Close</span>
          <button type="button" onClick={props.onClose}>
            Close
          </button>
          <button type="submit" className="primary">
            Save
          </button>
        </div>
      </Form>
    </Modal>
  )
}
