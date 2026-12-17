import { forwardRef } from 'react'
import { partyTypesText, type Party, type PartyType } from '@shared/types'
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
    /** the type this list is for (a sale needs a customer, a purchase a supplier): parties with any other type are marked */
    side?: PartyType
  }
>(function PartyCombobox({ parties, side, ...rest }, ref) {
  return (
    <Combobox
      ref={ref}
      items={parties}
      {...rest}
      tag={(p) =>
        p.types.length > 1 || (side && p.types[0] !== side) ? (
          <span className="muted small"> ({partyTypesText(p.types).toLowerCase()})</span>
        ) : null
      }
      noMatchText={(t) => `No party matches "${t}". Add it under Parties.`}
    />
  )
})
