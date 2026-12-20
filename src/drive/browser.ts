import { abortableSleep, createDriveClient, type DriveClient } from './client'
import { createDriveService, type DriveService } from './service'

interface TokenSource {
  getToken: () => string | null
  onUnauthorized: () => void
}

/** A Drive client wired to the page's own fetch, timers and clock. */
export function createBrowserClient(auth: TokenSource): DriveClient {
  const setTimer = (fn: () => void, ms: number) => window.setTimeout(fn, ms)
  const clearTimer = (h: unknown) => window.clearTimeout(h as number)
  return createDriveClient({
    fetch: (...args) => fetch(...args),
    getToken: auth.getToken,
    onUnauthorized: auth.onUnauthorized,
    sleep: abortableSleep(setTimer, clearTimer),
    random: () => Math.random(),
    now: () => Date.now(),
    setTimer,
    clearTimer,
  })
}

export function createBrowserDrive(auth: TokenSource): DriveService {
  return createDriveService(createBrowserClient(auth), { now: () => Date.now() })
}
