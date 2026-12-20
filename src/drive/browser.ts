import { abortableSleep, createDriveClient } from './client'
import { createDriveService, type DriveService } from './service'

/** A Drive service wired to the page's own fetch, timers and clock. */
export function createBrowserDrive(auth: { getToken: () => string | null; onUnauthorized: () => void }): DriveService {
  const setTimer = (fn: () => void, ms: number) => window.setTimeout(fn, ms)
  const clearTimer = (h: unknown) => window.clearTimeout(h as number)
  const client = createDriveClient({
    fetch: (...args) => fetch(...args),
    getToken: auth.getToken,
    onUnauthorized: auth.onUnauthorized,
    sleep: abortableSleep(setTimer, clearTimer),
    random: () => Math.random(),
    now: () => Date.now(),
    setTimer,
    clearTimer,
  })
  return createDriveService(client, { now: () => Date.now() })
}
