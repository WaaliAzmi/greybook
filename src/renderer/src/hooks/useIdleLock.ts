import { useEffect, useRef } from 'react'

const EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'] as const

/** Calls onIdle once after `minutes` with no keyboard or mouse activity in the window. */
export function useIdleLock(minutes: number, active: boolean, onIdle: () => void): void {
  const last = useRef(Date.now())
  const cb = useRef(onIdle)
  cb.current = onIdle

  useEffect(() => {
    if (!active) return
    last.current = Date.now()
    const touch = (): void => {
      last.current = Date.now()
    }
    EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true, capture: true }))
    const limit = Math.max(1, minutes) * 60_000
    const timer = window.setInterval(() => {
      if (Date.now() - last.current >= limit) cb.current()
    }, 15_000)
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, touch, { capture: true }))
      window.clearInterval(timer)
    }
  }, [minutes, active])
}

/** Locks after the idle period; render it once inside the signed-in app. */
export function IdleWatcher(props: { minutes: number; active: boolean; onIdle: () => void }): null {
  useIdleLock(props.minutes, props.active, props.onIdle)
  return null
}
