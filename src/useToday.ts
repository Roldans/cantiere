import { useEffect, useState } from 'react'
import { localDay } from './i18n/format'

const now = () => localDay(new Date().toISOString()) ?? new Date().toISOString().slice(0, 10)

/** The user's own calendar day. Looks again when the page comes back, so an app left open overnight is not a day behind. */
export function useToday(): string {
  const [today, setToday] = useState(now)
  useEffect(() => {
    const look = () => setToday(now())
    document.addEventListener('visibilitychange', look)
    window.addEventListener('focus', look)
    return () => {
      document.removeEventListener('visibilitychange', look)
      window.removeEventListener('focus', look)
    }
  }, [])
  return today
}
