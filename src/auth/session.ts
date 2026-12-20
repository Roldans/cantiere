import { AccountError, fetchAccount, type Account } from './account'
import { SCOPE_APPDATA, SCOPE_FILES, SCOPE_METADATA, SCOPES, SCOPES_WITH_FILES } from './config'
import { clearHint, readHint, writeHint, type Hint, type HintStore } from './hint'
import type { Oauth2Api, TokenError, TokenResponse } from './gis'

// Sign-in state machine. Rules that matter:
// - The access token lives in this closure only. It is never stored, logged or put in a URL.
// - Every token request runs synchronously inside a click (a popup needs a user gesture). Nothing asks for a
//   token at load or before expiry; an expired session waits for the user to press a button.
// - Each attempt has its own id. A late, repeated, cancelled or post-sign-out callback from an older attempt is ignored.
// - While an attempt is open, signIn does nothing; the user can cancel it. A cancelled or failed attempt never
//   touches the session that was there before (token, timer, account).

export type AuthStatus = 'local' | 'signedOut' | 'signedIn' | 'expired'
export type GisState = 'idle' | 'loading' | 'ready' | 'failed'
export type AuthErrorCode = 'cancelled' | 'popup' | 'scopes' | 'offline' | 'account' | 'generic'

export interface AuthSnapshot {
  status: AuthStatus
  /** A token request is in flight. The app stays mounted while it is. */
  busy: boolean
  gis: GisState
  error: AuthErrorCode | null
  account: Account | null
  hint: Hint | null
  /** False when the user left the folder-metadata box unticked. Read by #5 to disable the folder UI. */
  canReadFolders: boolean
  /** The user also allowed reading file contents, needed to count PDF pages. */
  canReadFiles: boolean
  /** The Google script arrived after the user pressed retry: tell them to press the button again. */
  retryReady: boolean
  /** Changes when the signed-in Google account changes. The app remounts on it, so one account's open forms never carry over to another. */
  accountKey: string | null
}

export interface AuthDeps {
  clientId: string | null
  loadGis: () => Promise<Oauth2Api>
  fetch: typeof fetch
  now: () => number
  storage: HintStore | null
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
}

export interface SignInOptions {
  /** Open the account chooser instead of continuing as the remembered account. */
  chooseAccount?: boolean
  /** Show Google's permission window again, even if the account already agreed. Used to grant a box that was left unticked. */
  consent?: boolean
  /** Also ask to read file contents. Remembered for the account once granted. */
  files?: boolean
}

export interface Auth {
  getSnapshot(): AuthSnapshot
  subscribe(listener: () => void): () => void
  /** Starts loading the Google script (no token request). Safe to call again. */
  prepare(): void
  /** Call straight from a click handler. */
  signIn(options?: SignInOptions): void
  /** Ends the open sign-in attempt, if any, without an error. The session that was there stays as it was. */
  cancel(): void
  /** Hides the current error. */
  dismissError(): void
  signOut(): void
  /** The token while it is valid, else null. Seam for the Drive calls in later issues. */
  getAccessToken(): string | null
  /** The same, but only while that Google account is the one signed in. For writes that belong to one account. */
  tokenFor(accountKey: string): string | null
  /** A Drive call came back 401: the session is over until the user signs in again. */
  reportUnauthorized(): void
  /** Moves a signed-in session to expired when its time is up. Called on a timer and when the page becomes visible. */
  checkExpiry(): void
}

const EXPIRY_MARGIN_MS = 60_000
const MAX_TIMER_MS = 2 ** 31 - 1
export const ACCOUNT_TIMEOUT_MS = 15_000

const errorCodeFromCallback = (e: TokenError): AuthErrorCode =>
  e.type === 'popup_failed_to_open' ? 'popup' : e.type === 'popup_closed' ? 'cancelled' : 'generic'

const errorCodeFromResponse = (error: string): AuthErrorCode => (error === 'access_denied' ? 'cancelled' : 'generic')

/** Seconds from the token response to a positive finite number, or null. */
function lifetimeSeconds(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

export function createAuth(deps: AuthDeps): Auth {
  const local = deps.clientId === null
  let snap: AuthSnapshot = {
    status: local ? 'local' : 'signedOut',
    busy: false,
    gis: 'idle',
    error: null,
    account: null,
    hint: local ? null : readHint(deps.storage),
    canReadFolders: false,
    canReadFiles: false,
    retryReady: false,
    accountKey: null,
  }
  let token: string | null = null
  let expiresAt = 0
  let timer: unknown = null
  let attempt = 0
  let api: Oauth2Api | null = null
  let lookup: AbortController | null = null
  let retrying = false
  const listeners = new Set<() => void>()

  const set = (patch: Partial<AuthSnapshot>) => {
    snap = { ...snap, ...patch }
    for (const l of [...listeners]) l()
  }
  const stopTimer = () => {
    if (timer !== null) deps.clearTimer(timer)
    timer = null
  }
  const expire = () => {
    stopTimer()
    token = null
    if (snap.status === 'signedIn') set({ status: 'expired' })
  }
  const armTimer = () => {
    stopTimer()
    timer = deps.setTimer(checkExpiry, Math.min(Math.max(expiresAt - deps.now(), 0), MAX_TIMER_MS))
  }
  function checkExpiry() {
    if (snap.status !== 'signedIn') return
    if (deps.now() >= expiresAt) expire()
    else armTimer()
  }
  const abortLookup = () => {
    lookup?.abort()
    lookup = null
  }
  const fail = (id: number, error: AuthErrorCode) => {
    if (id !== attempt) return
    set({ busy: false, error })
  }

  async function complete(id: number, response: TokenResponse) {
    const access = response.access_token
    const seconds = lifetimeSeconds(response.expires_in)
    if (typeof access !== 'string' || !access || seconds === null) return fail(id, 'generic')
    const granted = (response.scope ?? '').split(/\s+/)
    if (!granted.includes(SCOPE_APPDATA)) return fail(id, 'scopes')
    const canReadFiles = granted.includes(SCOPE_FILES)
    const canReadFolders = canReadFiles || granted.includes(SCOPE_METADATA)

    let account: Account
    const ctrl = new AbortController()
    lookup = ctrl
    let handle: unknown = null
    const timeout = new Promise<never>((_, reject) => {
      handle = deps.setTimer(() => {
        ctrl.abort()
        reject(new AccountError('timeout'))
      }, ACCOUNT_TIMEOUT_MS)
    })
    try {
      account = await Promise.race([fetchAccount(deps.fetch, access, ctrl.signal), timeout])
    } catch {
      return fail(id, 'account')
    } finally {
      deps.clearTimer(handle)
      if (lookup === ctrl) lookup = null
    }
    if (id !== attempt) return

    token = access
    expiresAt = deps.now() + Math.max(seconds * 1000 - EXPIRY_MARGIN_MS, (seconds * 1000) / 2)
    const hint: Hint | null = account.email ? { permissionId: account.permissionId, email: account.email, ...(canReadFiles ? { files: true } : {}) } : null
    if (hint) writeHint(deps.storage, hint)
    else clearHint(deps.storage)
    set({ status: 'signedIn', busy: false, error: null, account, hint, canReadFolders, canReadFiles, accountKey: account.permissionId })
    armTimer()
  }

  function prepare() {
    if (local || snap.gis === 'loading' || snap.gis === 'ready') return
    set({ gis: 'loading', error: snap.error === 'offline' ? null : snap.error })
    deps.loadGis().then(
      (loaded) => {
        api = loaded
        const again = retrying
        retrying = false
        set({ gis: 'ready', error: snap.error === 'offline' ? null : snap.error, retryReady: again })
      },
      () => {
        retrying = false
        set({ gis: 'failed', busy: false, error: 'offline', retryReady: false })
      },
    )
  }

  function signIn(options: SignInOptions = {}) {
    if (local || snap.busy) return
    if (!api) {
      retrying = true
      prepare()
      return
    }
    const id = ++attempt
    set({ busy: true, error: null, retryReady: false })
    const hint = options.chooseAccount ? null : snap.hint
    const settled = { done: false }
    const once = (fn: () => void) => {
      if (settled.done || id !== attempt) return
      settled.done = true
      fn()
    }
    try {
      const client = api.initTokenClient({
        client_id: deps.clientId as string,
        scope: options.files || hint?.files ? SCOPES_WITH_FILES : SCOPES,
        include_granted_scopes: false,
        callback: (response) => {
          once(() => {
            if (response.error) fail(id, errorCodeFromResponse(response.error))
            else void complete(id, response)
          })
        },
        error_callback: (error) => once(() => fail(id, errorCodeFromCallback(error))),
      })
      client.requestAccessToken({
        prompt: options.chooseAccount ? 'select_account' : options.consent ? 'consent' : '',
        ...(hint ? { login_hint: hint.email } : {}),
      })
    } catch {
      fail(id, 'generic')
    }
  }

  function cancel() {
    if (local || !snap.busy) return
    attempt++
    abortLookup()
    set({ busy: false, error: null })
  }

  function signOut() {
    if (local) return
    attempt++
    abortLookup()
    stopTimer()
    token = null
    expiresAt = 0
    clearHint(deps.storage)
    set({ status: 'signedOut', busy: false, error: null, account: null, hint: null, canReadFolders: false, canReadFiles: false, retryReady: false, accountKey: null })
  }

  const getAccessToken = () => (token !== null && deps.now() < expiresAt ? token : null)

  return {
    getSnapshot: () => snap,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    prepare,
    signIn,
    cancel,
    dismissError: () => {
      if (snap.error) set({ error: null })
    },
    signOut,
    getAccessToken,
    tokenFor: (accountKey) => (snap.accountKey === accountKey ? getAccessToken() : null),
    reportUnauthorized() {
      if (snap.status === 'signedIn') expire()
    },
    checkExpiry,
  }
}
