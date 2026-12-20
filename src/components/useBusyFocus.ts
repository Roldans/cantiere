import { useEffect, useRef, type RefObject } from 'react'

/** When an attempt ends and focus was lost with its Cancel button, put it back on the main button. */
export function useBusyFocus(busy: boolean, target: RefObject<HTMLElement | null>) {
  const was = useRef(busy)
  useEffect(() => {
    const active = document.activeElement
    if (was.current && !busy && (!active || active === document.body)) target.current?.focus()
    was.current = busy
  }, [busy, target])
}
