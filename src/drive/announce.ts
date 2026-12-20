// Screen readers hear a polite live region every time it changes, so a counter that moves several times a
// second would talk over everything else. The visible number can follow every update; what is announced
// follows at most once per interval, and at once when the subject (the key) changes.

export const ANNOUNCE_EVERY_MS = 5_000

export interface Announced<T> {
  key: string
  value: T
  at: number
}

export function throttleAnnounce<T>(prev: Announced<T> | null, key: string, value: T, now: number, everyMs = ANNOUNCE_EVERY_MS): Announced<T> {
  if (prev && prev.key === key && now >= prev.at && now - prev.at < everyMs) return prev
  return { key, value, at: now }
}
