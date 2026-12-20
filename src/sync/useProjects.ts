import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useAuth } from '../auth/useAuth'
import { createBrowserClient } from '../drive/browser'
import { localStore } from '../storage'
import { createCache } from './cache'
import { createProjectFile } from './projectFile'
import { createProjectSync } from './projectSync'

function browserStorage(): Storage | null {
  try {
    return localStorage
  } catch {
    return null
  }
}

/** The signed-in account's projects. The app remounts when the account changes, so one instance serves one account only. */
export function useProjects(editing: boolean) {
  const { status, accountKey, tokenFor, reportUnauthorized } = useAuth()
  const sync = useMemo(() => {
    // The token is asked for by account: a save still running when the account changes must never reach the new account's Drive.
    const remote = accountKey === null ? null : {
      file: createProjectFile(createBrowserClient({
        getToken: () => tokenFor(accountKey),
        onUnauthorized: () => {
          if (tokenFor(accountKey) !== null) reportUnauthorized()
        },
      })),
      cache: createCache(browserStorage(), accountKey),
    }
    return createProjectSync({
      remote,
      local: localStore,
      now: () => Date.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (h) => window.clearTimeout(h as number),
    })
  }, [accountKey, tokenFor, reportUnauthorized])
  const snapshot = useSyncExternalStore(sync.subscribe, sync.getSnapshot)

  useEffect(() => {
    sync.start()
    return () => sync.stop()
  }, [sync])

  useEffect(() => {
    if (status === 'signedIn') sync.resume()
  }, [sync, status])

  useEffect(() => sync.setEditing(editing), [sync, editing])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') sync.flush()
      else sync.resume()
    }
    const onOnline = () => sync.resume()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', onOnline)
    }
  }, [sync])

  const unsent = snapshot.save === 'pending' || snapshot.save === 'saving' || snapshot.save === 'failed'
  useEffect(() => {
    if (!unsent) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsent])

  return { sync, snapshot, unsent }
}
