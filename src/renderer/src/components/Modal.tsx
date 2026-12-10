import type { ReactNode } from 'react'

/**
 * Dialog box. Esc closes (unless a child, e.g. an open dropdown, handled Esc first).
 * `tone` colours the header strip: red for purchases (and payments paid), green for sales (and received).
 */
export function Modal(props: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  tone?: 'purchase' | 'sale'
}): ReactNode {
  return (
    <div
      className="overlay"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.stopPropagation()
          props.onClose()
        }
      }}
    >
      <div className={`dialog ${props.wide ? 'wide' : ''} ${props.tone ? `tone-${props.tone}` : ''}`} role="dialog" aria-modal="true" aria-label={props.title}>
        <div className="dialog-head">
          <h2>{props.title}</h2>
          <button className="icon" onClick={props.onClose} title="Close (Esc)" tabIndex={-1}>
            ×
          </button>
        </div>
        {props.children}
      </div>
    </div>
  )
}
