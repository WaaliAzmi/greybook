import type { FormEvent, KeyboardEvent, ReactNode } from 'react'

/**
 * A form where Enter saves from any field (text, number, date, checkbox, select).
 * Tab moves between fields as usual. Textareas and buttons keep their own Enter behaviour,
 * and a child that handles Enter itself (e.g. picking from the party dropdown) calls preventDefault.
 */
export function Form(props: {
  onSubmit: () => void
  children: ReactNode
  className?: string
}): ReactNode {
  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>): void => {
    if (e.key !== 'Enter' || e.defaultPrevented || e.shiftKey || e.altKey) return
    const t = e.target as HTMLElement
    if (t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.tagName === 'A') return
    e.preventDefault()
    e.currentTarget.requestSubmit()
  }
  const onSubmit = (e: FormEvent): void => {
    e.preventDefault()
    props.onSubmit()
  }
  return (
    <form className={props.className} onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate>
      {props.children}
    </form>
  )
}

export function Field(props: {
  label: string
  error?: string | null
  hint?: string
  children: ReactNode
  className?: string
}): ReactNode {
  return (
    <label className={`field ${props.error ? 'has-error' : ''} ${props.className ?? ''}`}>
      <span>{props.label}</span>
      {props.children}
      {props.error ? (
        <small className="field-error">{props.error}</small>
      ) : (
        props.hint && <small className="field-hint">{props.hint}</small>
      )}
    </label>
  )
}

/** Read-only calculated value shown in a form. */
export function Calc(props: { label: string; value: string; strong?: boolean }): ReactNode {
  return (
    <div className={`field calc ${props.strong ? 'strong' : ''}`}>
      <span>{props.label}</span>
      <output>{props.value}</output>
    </div>
  )
}
