import { forwardRef, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export interface ComboItem {
  id: number
  name: string
}

type Option<T> = { kind: 'item'; item: T } | { kind: 'create'; text: string }

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase()

/**
 * Autocomplete dropdown over a saved list (parties, qualities…).
 * Type to filter, ↑/↓ to move, Enter or Tab to pick, Esc to close.
 * With `onCreate`, text that matches nothing offers "+ Add …" (Enter) to save it as a new item.
 */
function ComboboxInner<T extends ComboItem>(
  props: {
    items: T[]
    value: number | null
    onChange: (id: number | null) => void
    placeholder?: string
    autoFocus?: boolean
    allowClear?: boolean
    /** extra text after an item's name in the list */
    tag?: (item: T) => ReactNode
    /** message when nothing matches and creating is not offered */
    noMatchText?: (text: string) => string
    /** save typed text as a new item; resolve with it (after adding it to `items`) or null on failure */
    onCreate?: (text: string) => Promise<T | null>
    createLabel?: (text: string) => string
  },
  ref: React.ForwardedRef<HTMLInputElement>
): ReactNode {
  const { items, value, onChange, allowClear, onCreate } = props
  const selected = items.find((p) => p.id === value) ?? null
  const [text, setText] = useState(selected?.name ?? '')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const [creating, setCreating] = useState(false)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()

  // keep the text in sync when the value changes from outside
  useEffect(() => {
    setText(selected?.name ?? '')
  }, [selected?.id, selected?.name])

  const options = useMemo((): Option<T>[] => {
    if (!open) return []
    const q = norm(text)
    let list: T[]
    if (!q) list = items.slice(0, 50)
    else if (selected && norm(selected.name) === q) {
      // text is the current selection: list everything, current item first so Enter/Tab keeps it
      list = [selected, ...items.filter((p) => p.id !== selected.id)].slice(0, 50)
    } else {
      const starts = items.filter((p) => norm(p.name).startsWith(q))
      const contains = items.filter((p) => !norm(p.name).startsWith(q) && norm(p.name).includes(q))
      list = [...starts, ...contains].slice(0, 50)
    }
    const opts: Option<T>[] = list.map((item) => ({ kind: 'item', item }))
    if (onCreate && q && !items.some((p) => norm(p.name) === q)) opts.push({ kind: 'create', text: text.trim() })
    return opts
  }, [text, items, open, selected, onCreate])

  useEffect(() => {
    listRef.current?.children[hi]?.scrollIntoView({ block: 'nearest' })
  }, [hi])

  const pick = (p: T | null): void => {
    onChange(p ? p.id : null)
    setText(p?.name ?? '')
    setOpen(false)
  }

  const create = async (t: string): Promise<void> => {
    if (!onCreate || creating) return
    setCreating(true)
    try {
      const made = await onCreate(t)
      if (made) pick(made)
    } finally {
      setCreating(false)
    }
  }

  const choose = (o: Option<T>): void => {
    if (o.kind === 'item') pick(o.item)
    else void create(o.text)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    const current = options[hi]
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        setHi(0)
      } else setHi((h) => Math.min(h + 1, options.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHi((h) => Math.max(h - 1, 0))
    } else if (e.key === 'Enter') {
      if (open && current) {
        e.preventDefault() // pick instead of saving the form
        choose(current)
      } else if (text.trim() && !selected) {
        e.preventDefault()
        setOpen(true)
      }
    } else if (e.key === 'Tab') {
      // Tab picks a highlighted item, but never creates one by accident
      if (open && current?.kind === 'item' && text.trim()) pick(current.item)
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault() // close the list, not the dialog
        setOpen(false)
        setText(selected?.name ?? '')
      }
    }
  }

  const onBlur = (): void => {
    // allow the click on a list item to land first
    setTimeout(() => {
      if (creating) return
      setOpen(false)
      const exact = items.find((p) => norm(p.name) === norm(text))
      if (exact) {
        if (exact.id !== value) pick(exact)
        else setText(exact.name)
      } else if (!text.trim() && allowClear) {
        pick(null)
      } else {
        setText(selected?.name ?? '')
      }
    }, 150)
  }

  return (
    <div className="combo">
      <input
        ref={ref}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        autoComplete="off"
        autoFocus={props.autoFocus}
        placeholder={props.placeholder ?? 'Type to search…'}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
          setHi(0)
          if (!e.target.value && allowClear) onChange(null)
        }}
        onFocus={(e) => e.target.select()}
        onClick={() => {
          if (!open) setHi(0)
          setOpen(true)
        }}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
      {open && options.length > 0 && (
        <ul className="combo-list" id={listId} role="listbox" ref={listRef}>
          {options.map((o, i) => (
            <li
              key={o.kind === 'item' ? o.item.id : 'create'}
              role="option"
              aria-selected={i === hi}
              className={`${i === hi ? 'hi' : ''} ${o.kind === 'create' ? 'create' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                choose(o)
              }}
              onMouseEnter={() => setHi(i)}
            >
              {o.kind === 'item' ? (
                <>
                  {o.item.name}
                  {props.tag?.(o.item)}
                </>
              ) : (
                <>+ {props.createLabel ? props.createLabel(o.text) : `Add "${o.text}"`}{creating ? ' …' : ''}</>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && options.length === 0 && text.trim() && (
        <div className="combo-list empty">{props.noMatchText?.(text) ?? `Nothing matches "${text}".`}</div>
      )}
    </div>
  )
}

export const Combobox = forwardRef(ComboboxInner) as <T extends ComboItem>(
  props: Parameters<typeof ComboboxInner<T>>[0] & { ref?: React.Ref<HTMLInputElement> }
) => ReactNode
