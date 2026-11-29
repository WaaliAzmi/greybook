import { useEffect, useRef } from 'react'

/** Alt+<key> shortcut for the current page. Ignored while a dialog is open. */
export function useAltKey(key: string, handler: () => void): void {
  const cb = useRef(handler)
  cb.current = handler
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === key.toLowerCase()) {
        if (document.querySelector('.overlay, .lock-screen')) return
        e.preventDefault()
        cb.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [key])
}
