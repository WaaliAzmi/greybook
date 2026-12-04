import { useState, type ReactNode } from 'react'
import type { Quality } from '@shared/types'
import { call, errorText } from '../../api'
import { useApp } from '../../context'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { Field, Form } from '../../components/Form'
import { Modal } from '../../components/Modal'
import { useAltKey } from '../../hooks/useHotkey'
import { FiltersButton, Pager } from '../../components/ListControls'
import { useFilters, usePagedList } from '../../hooks/usePagedList'

const columns: DataColumn<Quality>[] = [
  { header: 'Quality', type: 'text', value: (q) => q.name },
  { header: 'Entries', type: 'int', value: (q) => q.entryCount },
  { header: 'Status', type: 'text', value: (q) => (q.isActive ? 'Active' : 'Inactive') }
]

/** Saved cloth qualities, e.g. 40 40 76 86 90" Cotton 1/4 Auto-Jet. */
export function QualitiesPage(): ReactNode {
  const { toast, confirm } = useApp()
  const [editing, setEditing] = useState<Quality | 'new' | null>(null)
  const filters = useFilters({ search: '', showInactive: false })
  const list = usePagedList('qualities', (q) => call('qualities.page', q), {
    search: filters.applied.search.trim() || undefined,
    includeInactive: filters.applied.showInactive || undefined
  })
  useAltKey('n', () => setEditing('new'))
  const rows = list.rows

  const remove = async (q: Quality): Promise<void> => {
    const ok = await confirm({
      title: 'Delete quality?',
      message:
        q.entryCount > 0
          ? `"${q.name}" is used on ${q.entryCount} entr${q.entryCount === 1 ? 'y' : 'ies'}, so it cannot be deleted. Edit it and untick "Active" to hide it instead.`
          : `Delete "${q.name}"?`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await call('qualities.delete', { id: q.id })
      toast('Quality deleted')
      list.reload()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  return (
    <div className="page narrow fill">
      <div className="page-head">
        <h1>Qualities</h1>
        <button className="primary" onClick={() => setEditing('new')}>
          New Quality <kbd>Alt+N</kbd>
        </button>
      </div>
      <div className="list-toolbar">
        <FiltersButton activeCount={filters.activeCount} onApply={filters.apply} onClear={filters.clear}>
          <label className="field inline grow">
            <span>Search</span>
            <input
              value={filters.draft.search}
              onChange={(e) => filters.setDraft({ search: e.target.value })}
              placeholder="e.g. 76 86 or Auto-Jet"
            />
          </label>
          <label className="field inline check">
            <span>Show inactive</span>
            <input type="checkbox" checked={filters.draft.showInactive} onChange={(e) => filters.setDraft({ showInactive: e.target.checked })} />
          </label>
        </FiltersButton>
      </div>
      {list.error && <div className="form-error">{list.error}</div>}
      <DataTable
        columns={columns}
        rows={rows}
        onOpen={(q) => setEditing(q)}
        onDelete={(q) => void remove(q)}
        loading={list.firstLoad}
        busy={list.loading && !list.firstLoad}
        skeletonRows={Math.min(list.pageSize, 12)}
        emptyText={
          filters.activeCount
            ? 'No qualities match these filters'
            : 'No qualities yet. Press Alt+N, or type a new quality in a Purchase or Sale form and choose "Save new quality".'
        }
      />
      <Pager
        page={list.page}
        pageSize={list.pageSize}
        total={list.data?.total ?? 0}
        loading={list.loading}
        onPage={list.setPage}
        onPageSize={list.setPageSize}
        sort={list.sort}
        onSort={list.setSort}
        sortLabels={['Name A → Z', 'Name Z → A']}
        noun="qualities"
      />
      <p className="muted small">
        Renaming a quality changes it on every purchase and sale that uses it. Qualities in use cannot be deleted; make
        them inactive to hide them from new entries.
      </p>
      {editing && (
        <QualityForm quality={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={list.reload} />
      )}
    </div>
  )
}

function QualityForm(props: { quality: Quality | null; onClose: () => void; onSaved: () => void }): ReactNode {
  const { toast } = useApp()
  const q = props.quality
  const [name, setName] = useState(q?.name ?? '')
  const [isActive, setIsActive] = useState(q?.isActive ?? true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async (): Promise<void> => {
    if (busy) return
    if (!name.trim()) return setError('Enter the quality name.')
    setBusy(true)
    setError(null)
    try {
      if (q) await call('qualities.update', { id: q.id, name, isActive })
      else await call('qualities.create', { name })
      toast(q ? 'Quality updated' : 'Quality saved')
      props.onSaved()
      props.onClose()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={q ? 'Edit Quality' : 'New Quality'} onClose={props.onClose}>
      <Form onSubmit={() => void save()}>
        <Field label='Quality name, e.g. 40 40 76 86 90" Cotton 1/4 Auto-Jet'>
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={120} />
        </Field>
        {q && (
          <label className="field check" style={{ marginTop: 12 }}>
            <span>Active (shown when entering purchases and sales)</span>
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          </label>
        )}
        {q && q.entryCount > 0 && (
          <p className="muted small">
            Used on {q.entryCount} entr{q.entryCount === 1 ? 'y' : 'ies'}. A new name will show on all of them.
          </p>
        )}
        {error && <div className="form-error">{error}</div>}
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
