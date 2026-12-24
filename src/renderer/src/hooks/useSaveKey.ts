import { useRef } from 'react'
import type { SimilarQuery } from '@shared/types'
import { call } from '../api'
import type { ConfirmOptions } from '../context'

/** A new random key (crypto.randomUUID needs a secure page; the fallback is random enough here). */
function newKey(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
  }
}

/**
 * The save key of a new record. Saving the same record again (unchanged, e.g. Save pressed again
 * after "Cannot reach GreyBook") sends the same key, so it is saved once: the second request gets
 * the record already saved. A change, or a record saved, starts a new key.
 */
export function useSaveKey(): {
  /** this record was already sent once, unchanged (its answer didn't come back): no need to ask again */
  sentBefore: (input: unknown) => boolean
  /** the key to send with this record */
  keyFor: (input: unknown) => string
  /** the record was saved: the next one gets a new key */
  saved: () => void
} {
  const last = useRef<{ key: string; content: string } | null>(null)
  return {
    sentBefore: (input) => last.current !== null && last.current.content === JSON.stringify(input),
    keyFor: (input) => {
      const content = JSON.stringify(input)
      if (!last.current || last.current.content !== content) last.current = { key: newKey(), content }
      return last.current.key
    },
    saved: () => {
      last.current = null
    }
  }
}

/**
 * Before saving a new record: the saved ones that look the same (same party, quality or category,
 * meters or amount, and date). With any, asks "Save anyway?". True = go ahead and save.
 */
export async function okIfLooksSaved(
  query: SimilarQuery,
  noun: string,
  confirm: (opts: ConfirmOptions) => Promise<boolean>
): Promise<boolean> {
  const same = await call('records.similar', query)
  if (same.length === 0) return true
  const list = same.slice(0, 5).map((s) => `• ${s.text}`)
  if (same.length > 5) list.push(`• and ${same.length - 5} more`)
  return confirm({
    title: `This ${noun} may already be saved`,
    message: `${same.length === 1 ? 'A saved record looks the same' : `${same.length} saved records look the same`}:\n${list.join('\n')}\n\nSave this one as well?`,
    confirmLabel: 'Save anyway'
  })
}
