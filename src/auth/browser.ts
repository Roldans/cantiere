import { getClientId } from './config'
import { createGisLoader, type Oauth2Api } from './gis'
import { createAuth, type Auth } from './session'

const GIS_TIMEOUT_MS = 10_000

function safeStorage(): Storage | null {
  try {
    return localStorage
  } catch {
    return null
  }
}

/** The app's one Auth, built on first use from the page's own globals. */
let shared: Auth | null = null
export function browserAuth(): Auth {
  shared ??= createAuth({
    clientId: getClientId(),
    loadGis: createGisLoader({
      doc: document as unknown as Parameters<typeof createGisLoader>[0]['doc'],
      getApi: () => (window as unknown as { google?: { accounts?: { oauth2?: Oauth2Api } } }).google?.accounts?.oauth2,
      timeoutMs: GIS_TIMEOUT_MS,
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (h) => window.clearTimeout(h as number),
    }),
    fetch: (...args) => fetch(...args),
    now: () => Date.now(),
    storage: safeStorage(),
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (h) => window.clearTimeout(h as number),
  })
  return shared
}
