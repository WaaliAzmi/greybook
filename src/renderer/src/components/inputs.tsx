import { forwardRef, useEffect, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react'
import { addDays, formatDate, parseDayFirst, today } from '@shared/dates'

type Base = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>

/** Text box that only accepts digits and at most `decimals` decimal places. Value is the raw text. */
export const DecimalInput = forwardRef<HTMLInputElement, Base & { value: string; onChange: (v: string) => void; decimals?: number }>(
  function DecimalInput({ value, onChange, decimals = 2, className, ...rest }, ref) {
    const pattern = new RegExp(`^\\d*(\\.\\d{0,${decimals}})?$`)
    return (
      <input
        ref={ref}
        {...rest}
        className={`num ${className ?? ''}`}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          const v = e.target.value.replace(/,/g, '')
          if (pattern.test(v)) onChange(v)
        }}
        onFocus={(e) => e.target.select()}
      />
    )
  }
)

/** Text box for positive whole numbers only (e.g. Lot No.). */
export const IntInput = forwardRef<HTMLInputElement, Base & { value: string; onChange: (v: string) => void }>(
  function IntInput({ value, onChange, className, ...rest }, ref) {
    return (
      <input
        ref={ref}
        {...rest}
        className={`num ${className ?? ''}`}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          const v = e.target.value
          if (/^\d{0,10}$/.test(v)) onChange(v)
        }}
        onFocus={(e) => e.target.select()}
      />
    )
  }
)

/**
 * Date box in dd/mm/yyyy, the same on every computer and browser (a browser's own date picker
 * follows the system's language settings instead). Value is 'YYYY-MM-DD' ('' = empty).
 * Typing: 05/11/2026, 5.11.26, 05112026 … · ↑/↓ = next / previous day · T = today.
 */
export const DateInput = forwardRef<
  HTMLInputElement,
  Base & { value: string; onChange: (iso: string) => void; allowEmpty?: boolean }
>(function DateInput({ value, onChange, allowEmpty = false, className, onBlur, onKeyDown, ...rest }, ref) {
  const [text, setText] = useState(formatDate(value))
  const [editing, setEditing] = useState(false)
  // show changes made from outside (e.g. the form resetting) unless the person is typing
  useEffect(() => {
    if (!editing) setText(formatDate(value))
  }, [value, editing])

  const set = (iso: string): void => {
    setText(formatDate(iso))
    if (iso !== value) onChange(iso)
  }
  const key = (e: KeyboardEvent<HTMLInputElement>): void => {
    const base = parseDayFirst(text) ?? (value || today())
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      set(addDays(base, e.key === 'ArrowUp' ? 1 : -1))
    } else if (e.key === 't' || e.key === 'T') {
      e.preventDefault()
      set(today())
    }
    onKeyDown?.(e)
  }

  const invalid = editing && text.trim() !== '' && parseDayFirst(text) === null
  return (
    <input
      ref={ref}
      {...rest}
      className={`date-input ${invalid ? 'invalid' : ''} ${className ?? ''}`}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="dd/mm/yyyy"
      maxLength={10}
      value={text}
      onFocus={(e) => {
        setEditing(true)
        e.target.select()
      }}
      onChange={(e) => {
        const t = e.target.value
        if (!/^[\d/.\-\s]*$/.test(t)) return
        setText(t)
        // update as soon as a whole date is typed, so Enter saves what is on screen
        const iso = parseDayFirst(t)
        if (iso && iso !== value) onChange(iso)
        else if (t.trim() === '' && allowEmpty && value !== '') onChange('')
      }}
      onBlur={(e) => {
        setEditing(false)
        const iso = parseDayFirst(text)
        if (iso) set(iso)
        else if (text.trim() === '' && allowEmpty) set('')
        else setText(formatDate(value)) // not a date: put the last good date back
        onBlur?.(e)
      }}
      onKeyDown={key}
    />
  )
})

export function DateRange(props: {
  from: string
  to: string
  onChange: (from: string, to: string) => void
}): React.ReactNode {
  return (
    <>
      <label className="field inline">
        <span>From</span>
        <DateInput value={props.from} onChange={(v) => props.onChange(v, props.to)} allowEmpty />
      </label>
      <label className="field inline">
        <span>To</span>
        <DateInput value={props.to} onChange={(v) => props.onChange(props.from, v)} allowEmpty />
      </label>
    </>
  )
}
