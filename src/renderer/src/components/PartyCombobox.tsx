import { forwardRef } from 'react'
import type { Party } from '@shared/types'
import { Combobox } from './Combobox'

/** Autocomplete over the Parties list. New parties are added under Parties, not here. */
export const PartyCombobox = forwardRef<
  HTMLInputElement,
  {
    parties: Party[]
    value: number | null
    onChange: (id: number | null) => void
    placeholder?: string
    autoFocus?: boolean
    allowClear?: boolean
    /** the side this list is for (a sale needs a customer, a purchase a supplier): parties of the other type are marked */
    side?: 'supplier' | 'customer'
  }
>(function PartyCombobox({ parties, side, ...rest }, ref) {
  return (
    <Combobox
      ref={ref}
      items={parties}
      {...rest}
      tag={(p) =>
        p.type === 'both' || p.type === 'investor' || (side && p.type !== side) ? (
          <span className="muted small"> ({p.type})</span>
        ) : null
      }
      noMatchText={(t) => `No party matches "${t}". Add it under Parties.`}
    />
  )
})
