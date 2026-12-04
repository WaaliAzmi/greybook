import { useEffect, useMemo, useState } from 'react'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, type PageOf, type PageQuery, type SortDir } from '@shared/types'
import { useLoader } from '../context'

/** Batch size and sort order are remembered per screen on this computer (not per account). */
function remembered(key: string): { pageSize: number; sort: SortDir } {
  try {
    const v = JSON.parse(localStorage.getItem(`greybook.list.${key}`) ?? '{}') as Partial<{ pageSize: number; sort: SortDir }>
    return {
      pageSize: (PAGE_SIZES as readonly number[]).includes(Number(v.pageSize)) ? Number(v.pageSize) : DEFAULT_PAGE_SIZE,
      sort: v.sort === 'desc' ? 'desc' : 'asc'
    }
  } catch {
    return { pageSize: DEFAULT_PAGE_SIZE, sort: 'asc' }
  }
}

function remember(key: string, v: { pageSize: number; sort: SortDir }): void {
  try {
    localStorage.setItem(`greybook.list.${key}`, JSON.stringify(v))
  } catch {
    /* private window or storage blocked: just don't remember */
  }
}

/**
 * A list loaded one batch at a time from the server. Changing the filters, batch size or sort
 * goes back to page 1. While the next batch loads, the current one stays on screen (`loading`),
 * and an answer that arrives after a newer request is ignored.
 */
export function usePagedList<F, T, Tot>(
  key: string,
  fetchPage: (q: F & PageQuery) => Promise<PageOf<T, Tot>>,
  filters: F
): {
  data: PageOf<T, Tot> | null
  rows: T[]
  error: string | null
  /** a request is in flight (the previous batch may still be showing) */
  loading: boolean
  /** nothing has loaded yet: show skeleton rows */
  firstLoad: boolean
  reload: () => void
  page: number
  setPage: (p: number) => void
  pageSize: number
  setPageSize: (n: number) => void
  sort: SortDir
  setSort: (s: SortDir) => void
} {
  const start = useMemo(() => remembered(key), [key])
  const [pageSize, setPageSizeState] = useState(start.pageSize)
  const [sort, setSortState] = useState<SortDir>(start.sort)
  const filterKey = JSON.stringify(filters)
  // the page belongs to one combination of filters, batch size and sort: change any of them and
  // the list is on page 1 straight away (one request, not "old page, then page 1")
  const listKey = `${filterKey}|${pageSize}|${sort}`
  const [pos, setPos] = useState({ key: listKey, page: 1 })
  const page = pos.key === listKey ? pos.page : 1
  const setPage = (p: number): void => setPos({ key: listKey, page: p })

  const list = useLoader(
    () => fetchPage({ ...filters, page, pageSize, sort }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, filterKey, page, pageSize, sort]
  )

  // after a delete, the last page may have emptied: step back to the new last page
  useEffect(() => {
    const d = list.data
    if (d && d.rows.length === 0 && d.total > 0 && page > 1) setPos({ key: listKey, page: Math.max(1, Math.ceil(d.total / d.pageSize)) })
  }, [list.data, page, listKey])

  return {
    data: list.data,
    rows: list.data?.rows ?? [],
    error: list.error,
    loading: list.loading,
    firstLoad: list.loading && list.data === null,
    reload: list.reload,
    page,
    setPage,
    pageSize,
    setPageSize: (n) => {
      setPageSizeState(n)
      remember(key, { pageSize: n, sort })
    },
    sort,
    setSort: (s) => {
      setSortState(s)
      remember(key, { pageSize, sort: s })
    }
  }
}

/**
 * Filters typed into the Filters panel (draft) only take effect when applied, so typing a lot
 * number or picking dates doesn't send a request on every keystroke.
 */
export function useFilters<F extends object>(empty: F): {
  draft: F
  setDraft: (patch: Partial<F>) => void
  applied: F
  apply: () => void
  clear: () => void
  /** how many filters are in effect (shown on the Filters button) */
  activeCount: number
} {
  const [draft, setDraftState] = useState<F>(empty)
  const [applied, setApplied] = useState<F>(empty)
  const isSet = (v: unknown): boolean => v !== undefined && v !== null && v !== '' && v !== false
  return {
    draft,
    setDraft: (patch) => setDraftState((d) => ({ ...d, ...patch })),
    applied,
    apply: () => setApplied(draft),
    clear: () => {
      setDraftState(empty)
      setApplied(empty)
    },
    activeCount: Object.values(applied).filter(isSet).length
  }
}
