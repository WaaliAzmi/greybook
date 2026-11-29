import type { Quality } from '@shared/types'
import { call, errorText } from '../api'
import { useApp } from '../context'
import { Combobox } from './Combobox'

/**
 * Autocomplete over saved qualities. Typing a quality that is not saved yet offers
 * "+ Save new quality …" (Enter), which saves it to the Qualities list and selects it.
 */
export function QualityCombobox(props: {
  qualities: Quality[]
  value: number | null
  onChange: (id: number | null) => void
  /** called with a newly saved quality so the caller can add it to its list */
  onAdded?: (q: Quality) => void
  allowCreate?: boolean
  placeholder?: string
}): React.ReactNode {
  const { toast } = useApp()
  return (
    <Combobox
      items={props.qualities}
      value={props.value}
      onChange={props.onChange}
      allowClear
      placeholder={props.placeholder ?? 'Type to search or add…'}
      noMatchText={(t) => `No quality matches "${t}".`}
      createLabel={(t) => `Save new quality "${t}"`}
      onCreate={
        props.allowCreate === false
          ? undefined
          : async (name) => {
              try {
                const q = await call('qualities.create', { name })
                props.onAdded?.(q)
                toast(`Quality saved: ${q.name}`)
                return q
              } catch (err) {
                toast(errorText(err), 'error')
                return null
              }
            }
      }
    />
  )
}
