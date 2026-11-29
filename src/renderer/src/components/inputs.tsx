import { forwardRef, type InputHTMLAttributes } from 'react'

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

export function DateRange(props: {
  from: string
  to: string
  onChange: (from: string, to: string) => void
}): React.ReactNode {
  return (
    <>
      <label className="field inline">
        <span>From</span>
        <input type="date" value={props.from} onChange={(e) => props.onChange(e.target.value, props.to)} />
      </label>
      <label className="field inline">
        <span>To</span>
        <input type="date" value={props.to} onChange={(e) => props.onChange(props.from, e.target.value)} />
      </label>
    </>
  )
}
