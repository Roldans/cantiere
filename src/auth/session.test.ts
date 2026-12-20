import { describe, expect, it } from 'vitest'
import { gateView } from './gate'
import { SCOPE_APPDATA, SCOPE_FILES, SCOPE_METADATA, SCOPES, SCOPES_WITH_FILES } from './config'
import type { Oauth2Api, TokenClientConfig, TokenResponse } from './gis'
import { HINT_KEY, readHint, type HintStore } from './hint'
import { createAuth, type Auth, type AuthSnapshot } from './session'

const TOKEN = 'ya29.TEST-TOKEN-AAAA'
const BOTH = `${SCOPE_APPDATA} ${SCOPE_METADATA}`
// Every double in this file settles through promise reactions only (the fetch answers with a plain object,
// not a Response whose body stream needs a Node-specific number of turns). A macrotask turn runs the
// whole microtask queue first, so one turn is enough and no count has to be guessed.
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const reply = (body: unknown, status: number) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response

interface Attempt {
  config: TokenClientConfig
  overrides: Parameters<ReturnType<Oauth2Api['initTokenClient']>['requestAccessToken']>[0]
}

function setup(opts: { clientId?: string | null; users?: Record<string, { permissionId: string; emailAddress: string; displayName: string }>; hint?: { permissionId: string; email: string } } = {}) {
  let clock = 1_000_000
  const timers: Array<{ fn: () => void; at: number; live: boolean }> = []
  const store = new Map<string, string>()
  const session = new Map<string, string>()
  const storage: HintStore = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) }
  if (opts.hint) store.set(HINT_KEY, JSON.stringify(opts.hint))
  const attempts: Attempt[] = []
  let loads = 0
  let loadMode: 'ok' | 'fail' = 'ok'
  let requestThrows = false
  const api: Oauth2Api = {
    initTokenClient(config) {
      return {
        requestAccessToken(overrides) {
          if (requestThrows) throw new Error('boom')
          attempts.push({ config, overrides })
        },
      }
    },
  }
  const fetchCalls: Array<{ url: string; auth: string }> = []
  let currentUser = 'u1'
  let fetchMode: 'ok' | 'fail' | 'status' | 'hold' = 'ok'
  let held: (() => void) | null = null
  const users = opts.users ?? { u1: { permissionId: 'perm-1', emailAddress: 'ada@example.test', displayName: 'Ada' }, u2: { permissionId: 'perm-2', emailAddress: 'bob@example.test', displayName: 'Bob' } }
  const fetchFn = (async (url: string, init?: RequestInit) => {
    fetchCalls.push({ url, auth: ((init?.headers ?? {}) as Record<string, string>).Authorization })
    if (fetchMode === 'fail') throw new TypeError('offline')
    if (fetchMode === 'status') return reply({}, 500)
    if (fetchMode === 'hold') await new Promise<void>((r) => (held = r))
    return reply({ user: users[currentUser] }, 200)
  }) as unknown as typeof fetch
  const auth: Auth = createAuth({
    clientId: opts.clientId === undefined ? 'fake-client-id' : opts.clientId,
    loadGis: () => {
      loads++
      return loadMode === 'ok' ? Promise.resolve(api) : Promise.reject(new Error('offline'))
    },
    fetch: fetchFn,
    now: () => clock,
    storage,
    setTimer: (fn, ms) => { const t = { fn, at: clock + ms, live: true }; timers.push(t); return t },
    clearTimer: (h) => { (h as { live: boolean }).live = false },
  })
  const states: AuthSnapshot[] = []
  auth.subscribe(() => states.push(auth.getSnapshot()))
  return {
    auth, storage, store, session, attempts, states, fetchCalls,
    get loads() { return loads },
    set loadMode(m: 'ok' | 'fail') { loadMode = m },
    set requestThrows(v: boolean) { requestThrows = v },
    set user(u: string) { currentUser = u },
    set fetchMode(m: 'ok' | 'fail' | 'status' | 'hold') { fetchMode = m },
    release: () => held?.(),
    liveTimers: () => timers.filter((t) => t.live).length,
    advance(ms: number) {
      clock += ms
      for (const t of timers.filter((x) => x.live && x.at <= clock)) { t.live = false; t.fn() }
    },
    jump(ms: number) { clock += ms },
    respond(i: number, r: TokenResponse) { attempts[i].config.callback(r) },
    fail(i: number, type: string) { attempts[i].config.error_callback?.({ type }) },
    async ready() { auth.prepare(); await flush() },
    async signInOk(extra: Partial<TokenResponse> = {}) {
      auth.signIn()
      attempts[attempts.length - 1].config.callback({ access_token: TOKEN, expires_in: 3599, scope: BOTH, ...extra })
      await flush()
    },
  }
}

describe('local-only mode', () => {
  it('has no sign-in, never loads Google and runs the app', async () => {
    for (const clientId of [null]) {
      const h = setup({ clientId })
      expect(h.auth.getSnapshot().status).toBe('local')
      h.auth.prepare()
      h.auth.signIn()
      h.auth.signOut()
      h.auth.checkExpiry()
      await flush()
      expect(h.loads).toBe(0)
      expect(h.attempts).toHaveLength(0)
      expect(h.auth.getSnapshot().status).toBe('local')
      expect(h.auth.getAccessToken()).toBeNull()
      expect(gateView(h.auth.getSnapshot()).showApp).toBe(true)
    }
  })
})

describe('loading Google', () => {
  it('prepare loads the script once and reports ready', async () => {
    const h = setup()
    expect(h.auth.getSnapshot().gis).toBe('idle')
    h.auth.prepare()
    h.auth.prepare()
    expect(h.auth.getSnapshot().gis).toBe('loading')
    await flush()
    expect(h.auth.getSnapshot().gis).toBe('ready')
    expect(h.loads).toBe(1)
    expect(h.attempts).toHaveLength(0)
  })
  it('an offline load shows the offline error and can be retried by a click', async () => {
    const h = setup()
    h.loadMode = 'fail'
    h.auth.prepare()
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ gis: 'failed', error: 'offline', status: 'signedOut' })
    h.loadMode = 'ok'
    h.auth.signIn()
    expect(h.attempts).toHaveLength(0)
    expect(h.auth.getSnapshot().gis).toBe('loading')
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ gis: 'ready', error: null })
  })
  it('after a retry click and a late script, tells the user to press again; a plain load does not', async () => {
    const h = setup()
    h.loadMode = 'fail'
    await h.ready()
    h.loadMode = 'ok'
    h.auth.signIn()
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ gis: 'ready', retryReady: true, error: null, busy: false })
    expect(h.attempts).toHaveLength(0)
    h.auth.signIn()
    expect(h.auth.getSnapshot().retryReady).toBe(false)
    expect(h.attempts).toHaveLength(1)
    const plain = setup()
    await plain.ready()
    expect(plain.auth.getSnapshot().retryReady).toBe(false)
  })
  it('a click before Google is ready asks for no token', async () => {
    const h = setup()
    h.auth.signIn()
    expect(h.attempts).toHaveLength(0)
    expect(h.auth.getSnapshot().busy).toBe(false)
  })
})

describe('sign-in', () => {
  it('asks for the token synchronously inside the click, with exactly the two scopes and no granted-scope merging', async () => {
    const h = setup()
    await h.ready()
    h.auth.signIn()
    expect(h.attempts).toHaveLength(1)
    const { config, overrides } = h.attempts[0]
    expect(config.scope).toBe(SCOPES)
    expect(config.include_granted_scopes).toBe(false)
    expect(config.client_id).toBe('fake-client-id')
    expect(overrides).toEqual({ prompt: '' })
    expect(h.auth.getSnapshot().busy).toBe(true)
  })
  it('signs in with both scopes: account, hint, token, folder access', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    expect(h.auth.getSnapshot()).toMatchObject({
      status: 'signedIn', busy: false, error: null, canReadFolders: true, accountKey: 'perm-1',
      account: { permissionId: 'perm-1', email: 'ada@example.test', name: 'Ada' },
      hint: { permissionId: 'perm-1', email: 'ada@example.test' },
    })
    expect(h.auth.getAccessToken()).toBe(TOKEN)
    expect(readHint(h.storage)).toEqual({ permissionId: 'perm-1', email: 'ada@example.test' })
    expect(h.fetchCalls[0].auth).toBe(`Bearer ${TOKEN}`)
    expect(h.fetchCalls[0].url).not.toContain(TOKEN)
  })
  it('with a remembered account, the button passes prompt "" and login_hint', async () => {
    const h = setup({ hint: { permissionId: 'perm-1', email: 'ada@example.test' } })
    expect(h.auth.getSnapshot().hint?.email).toBe('ada@example.test')
    expect(h.auth.getSnapshot().status).toBe('signedOut')
    await h.ready()
    h.auth.signIn()
    expect(h.attempts[0].overrides).toEqual({ prompt: '', login_hint: 'ada@example.test' })
  })
  it('"use another account" opens the chooser and sends no hint', async () => {
    const h = setup({ hint: { permissionId: 'perm-1', email: 'ada@example.test' } })
    await h.ready()
    h.auth.signIn({ chooseAccount: true })
    expect(h.attempts[0].overrides).toEqual({ prompt: 'select_account' })
  })
  it('the folder-access route asks for consent again, keeps the hint, and a granted box lifts the block in place', async () => {
    const h = setup({ hint: { permissionId: 'perm-1', email: 'ada@example.test' } })
    await h.ready()
    await h.signInOk({ scope: SCOPE_APPDATA })
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', canReadFolders: false })
    const key = h.auth.getSnapshot().accountKey
    h.auth.signIn({ consent: true })
    expect(h.attempts.at(-1)!.overrides).toEqual({ prompt: 'consent', login_hint: 'ada@example.test' })
    h.respond(h.attempts.length - 1, { access_token: TOKEN, expires_in: 3599, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', canReadFolders: true, accountKey: key })
  })
  it('asks to read files only when told to, then remembers it for that account', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    expect(h.auth.getSnapshot()).toMatchObject({ canReadFolders: true, canReadFiles: false })
    h.auth.signIn({ consent: true, files: true })
    expect(h.attempts.at(-1)!.config.scope).toBe(SCOPES_WITH_FILES)
    h.respond(h.attempts.length - 1, { access_token: TOKEN, expires_in: 3599, scope: SCOPES_WITH_FILES })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ canReadFiles: true, hint: { files: true } })
    h.auth.signIn()
    expect(h.attempts.at(-1)!.config.scope).toBe(SCOPES_WITH_FILES)
    h.auth.cancel()
    h.auth.signIn({ chooseAccount: true })
    expect(h.attempts.at(-1)!.config.scope).toBe(SCOPES)
    h.auth.cancel()
    h.auth.signOut()
    expect(h.auth.getSnapshot()).toMatchObject({ canReadFiles: false, hint: null })
  })
  it('an unticked file box keeps the session without file access, and stops asking', async () => {
    const h = setup()
    await h.ready()
    h.auth.signIn({ files: true })
    h.respond(0, { access_token: TOKEN, expires_in: 3599, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', canReadFolders: true, canReadFiles: false })
    expect(h.auth.getSnapshot().hint).not.toHaveProperty('files')
    expect(SCOPES).not.toContain(SCOPE_FILES)
  })
  it('hands the token only to the account that is signed in', async () => {
    const h = setup()
    await h.ready()
    expect(h.auth.tokenFor('perm-1')).toBeNull()
    await h.signInOk()
    const key = h.auth.getSnapshot().accountKey as string
    expect(h.auth.tokenFor(key)).toBe(TOKEN)
    expect(h.auth.tokenFor('someone-else')).toBeNull()
    h.auth.signOut()
    expect(h.auth.tokenFor(key)).toBeNull()
  })
  it('a cancelled folder-access attempt leaves the live session as it was', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk({ scope: SCOPE_APPDATA })
    h.auth.signIn({ consent: true })
    h.fail(h.attempts.length - 1, 'popup_closed')
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', canReadFolders: false, busy: false })
    expect(h.auth.getAccessToken()).toBe(TOKEN)
  })
  it('no token request happens at load, on prepare or at expiry', async () => {
    const h = setup({ hint: { permissionId: 'perm-1', email: 'ada@example.test' } })
    await h.ready()
    await h.signInOk()
    const before = h.attempts.length
    h.advance(10_000_000)
    h.auth.checkExpiry()
    h.auth.prepare()
    await flush()
    expect(h.attempts).toHaveLength(before)
  })
  it('requestAccessToken throwing ends in a generic error, not a crash', async () => {
    const h = setup()
    await h.ready()
    h.requestThrows = true
    h.auth.signIn()
    expect(h.auth.getSnapshot()).toMatchObject({ busy: false, error: 'generic', status: 'signedOut' })
  })
})

describe('failures', () => {
  it('maps the popup errors and the access_denied response', async () => {
    const h = setup()
    await h.ready()
    const cases: Array<[() => void, string]> = [
      [() => h.fail(h.attempts.length - 1, 'popup_closed'), 'cancelled'],
      [() => h.fail(h.attempts.length - 1, 'popup_failed_to_open'), 'popup'],
      [() => h.fail(h.attempts.length - 1, 'unknown'), 'generic'],
      [() => h.respond(h.attempts.length - 1, { error: 'access_denied' }), 'cancelled'],
      [() => h.respond(h.attempts.length - 1, { error: 'server_error' }), 'generic'],
    ]
    for (const [fire, code] of cases) {
      h.auth.signIn()
      fire()
      expect(h.auth.getSnapshot(), code).toMatchObject({ busy: false, error: code, status: 'signedOut' })
      expect(h.auth.getAccessToken()).toBeNull()
    }
  })
  it('refuses sign-in when drive.appdata is missing and never looks up the account', async () => {
    const h = setup()
    await h.ready()
    for (const scope of [SCOPE_METADATA, '', undefined]) {
      h.auth.signIn()
      h.respond(h.attempts.length - 1, { access_token: TOKEN, expires_in: 3600, scope })
      await flush()
      expect(h.auth.getSnapshot(), String(scope)).toMatchObject({ status: 'signedOut', error: 'scopes', busy: false })
    }
    expect(h.fetchCalls).toHaveLength(0)
    expect(h.auth.getAccessToken()).toBeNull()
    expect(h.store.size).toBe(0)
  })
  it('signs in without folder access when only the metadata scope is missing', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk({ scope: SCOPE_APPDATA })
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', canReadFolders: false })
  })
  it('treats an invalid expires_in as an error and accepts a numeric string', async () => {
    const h = setup()
    await h.ready()
    for (const expires_in of [undefined, 'abc', '', 0, -5, NaN, Infinity]) {
      h.auth.signIn()
      h.respond(h.attempts.length - 1, { access_token: TOKEN, expires_in: expires_in as number, scope: BOTH })
      await flush()
      expect(h.auth.getSnapshot(), String(expires_in)).toMatchObject({ status: 'signedOut', error: 'generic' })
    }
    expect(h.fetchCalls).toHaveLength(0)
    await h.signInOk({ expires_in: '3600' })
    expect(h.auth.getSnapshot().status).toBe('signedIn')
  })
  it('a missing access token is an error', async () => {
    const h = setup()
    await h.ready()
    h.auth.signIn()
    h.respond(0, { expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedOut', error: 'generic' })
  })
  it('does not complete sign-in when the account lookup fails, and discards the token', async () => {
    for (const mode of ['fail', 'status'] as const) {
      const h = setup()
      await h.ready()
      h.fetchMode = mode
      await h.signInOk()
      expect(h.auth.getSnapshot(), mode).toMatchObject({ status: 'signedOut', error: 'account', busy: false, account: null, accountKey: null })
      expect(h.auth.getAccessToken()).toBeNull()
      expect(h.store.size).toBe(0)
      h.fetchMode = 'ok'
      await h.signInOk()
      expect(h.auth.getSnapshot().status).toBe('signedIn')
    }
  })
  it('a retry after an error clears the error', async () => {
    const h = setup()
    await h.ready()
    h.auth.signIn()
    h.fail(0, 'popup_closed')
    expect(h.auth.getSnapshot().error).toBe('cancelled')
    h.auth.signIn()
    expect(h.auth.getSnapshot()).toMatchObject({ error: null, busy: true })
  })
})

describe('expiry', () => {
  it('moves to expired when the timer fires, keeping the account and dropping the token', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk({ expires_in: 3600 })
    expect(h.liveTimers()).toBe(1)
    h.advance(3_539_999)
    expect(h.auth.getSnapshot().status).toBe('signedIn')
    h.advance(1)
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'expired', account: { permissionId: 'perm-1' }, accountKey: 'perm-1' })
    expect(h.auth.getAccessToken()).toBeNull()
    expect(h.liveTimers()).toBe(0)
    expect(readHint(h.storage)?.permissionId).toBe('perm-1')
  })
  it('re-checks expiry when the page becomes visible, even if the timer was throttled', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk({ expires_in: 3600 })
    h.jump(4_000_000)
    expect(h.auth.getAccessToken()).toBeNull()
    expect(h.auth.getSnapshot().status).toBe('signedIn')
    h.auth.checkExpiry()
    expect(h.auth.getSnapshot().status).toBe('expired')
  })
  it('a visible page before the deadline keeps the session and one timer', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk({ expires_in: 3600 })
    h.jump(1000)
    h.auth.checkExpiry()
    h.auth.checkExpiry()
    expect(h.auth.getSnapshot().status).toBe('signedIn')
    expect(h.liveTimers()).toBe(1)
  })
  it('a Drive 401 expires the session', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    h.auth.reportUnauthorized()
    expect(h.auth.getSnapshot().status).toBe('expired')
    expect(h.auth.getAccessToken()).toBeNull()
    h.auth.reportUnauthorized()
    expect(h.auth.getSnapshot().status).toBe('expired')
  })
  it('keeps the app mounted through expiry and a same-account renewal, with the same app key', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    const keys = new Set<string>()
    const seen = new Set<string>()
    const record = () => {
      const s = h.auth.getSnapshot()
      seen.add(s.status)
      const v = gateView(s)
      expect(v.showApp).toBe(true)
      keys.add(v.appKey)
    }
    h.auth.subscribe(record)
    record()
    h.advance(10_000_000)
    expect(h.auth.getSnapshot().status).toBe('expired')
    h.auth.signIn()
    expect(h.attempts.at(-1)!.overrides).toEqual({ prompt: '', login_hint: 'ada@example.test' })
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'expired', busy: true })
    h.respond(h.attempts.length - 1, { access_token: TOKEN + '2', expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', busy: false })
    expect(h.auth.getAccessToken()).toBe(TOKEN + '2')
    expect(seen.has('signedOut')).toBe(false)
    expect(keys.size).toBe(1)
  })
  it('a failed renewal leaves the session expired with the error, still mounted', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    h.advance(10_000_000)
    h.auth.signIn()
    h.fail(h.attempts.length - 1, 'popup_closed')
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'expired', error: 'cancelled', busy: false })
    expect(gateView(h.auth.getSnapshot()).showApp).toBe(true)
  })
  it('a different account renewing an expired session changes the app key, so the app remounts', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    const before = gateView(h.auth.getSnapshot()).appKey
    h.advance(10_000_000)
    expect(gateView(h.auth.getSnapshot()).appKey).toBe(before)
    h.user = 'u2'
    h.auth.signIn()
    h.respond(h.attempts.length - 1, { access_token: TOKEN + '2', expires_in: 3600, scope: BOTH })
    await flush()
    const s = h.auth.getSnapshot()
    expect(s).toMatchObject({ status: 'signedIn', account: { permissionId: 'perm-2' } })
    expect(gateView(s).appKey).toBe('perm-2')
    expect(gateView(s).appKey).not.toBe(before)
    expect(readHint(h.storage)?.permissionId).toBe('perm-2')
  })
})

describe('late and duplicate callbacks', () => {
  it('ignores a repeated callback from the same attempt', async () => {
    const h = setup()
    await h.ready()
    h.auth.signIn()
    h.respond(0, { access_token: TOKEN, expires_in: 3600, scope: BOTH })
    h.respond(0, { access_token: 'other', expires_in: 3600, scope: BOTH })
    h.fail(0, 'popup_closed')
    await flush()
    expect(h.auth.getAccessToken()).toBe(TOKEN)
    expect(h.fetchCalls).toHaveLength(1)
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', error: null })
  })
  it('a second click while an attempt is open does nothing', async () => {
    const h = setup()
    await h.ready()
    h.auth.signIn()
    h.auth.signIn()
    h.auth.signIn({ chooseAccount: true })
    expect(h.attempts).toHaveLength(1)
    h.respond(0, { access_token: TOKEN, expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getAccessToken()).toBe(TOKEN)
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', busy: false, error: null })
  })
  it('cancel ends the attempt without an error, and a late callback from it is ignored', async () => {
    const h = setup()
    await h.ready()
    h.auth.signIn()
    expect(h.auth.getSnapshot().busy).toBe(true)
    h.auth.cancel()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedOut', busy: false, error: null })
    h.respond(0, { access_token: 'late', expires_in: 3600, scope: BOTH })
    h.fail(0, 'popup_closed')
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedOut', busy: false, error: null })
    expect(h.fetchCalls).toHaveLength(0)
    expect(h.auth.getAccessToken()).toBeNull()
    h.auth.signIn()
    expect(h.attempts).toHaveLength(2)
    h.respond(1, { access_token: TOKEN, expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot().status).toBe('signedIn')
  })
  it('cancel while the account lookup runs drops the token and aborts the lookup', async () => {
    const h = setup()
    await h.ready()
    h.fetchMode = 'hold'
    h.auth.signIn()
    h.respond(0, { access_token: TOKEN, expires_in: 3600, scope: BOTH })
    await flush()
    h.auth.cancel()
    h.release()
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedOut', busy: false, error: null, account: null })
    expect(h.auth.getAccessToken()).toBeNull()
    expect(h.store.size).toBe(0)
  })
  it('cancel does nothing when no attempt is open', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    const before = h.auth.getSnapshot()
    h.auth.cancel()
    expect(h.auth.getSnapshot()).toBe(before)
  })
  it('ignores a callback that arrives after sign-out', async () => {
    const h = setup()
    await h.ready()
    h.auth.signIn()
    h.auth.signOut()
    h.respond(0, { access_token: TOKEN, expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedOut', busy: false })
    expect(h.auth.getAccessToken()).toBeNull()
    expect(h.store.size).toBe(0)
  })
  it('ignores an account lookup that finishes after sign-out', async () => {
    const h = setup()
    await h.ready()
    h.fetchMode = 'hold'
    h.auth.signIn()
    h.respond(0, { access_token: TOKEN, expires_in: 3600, scope: BOTH })
    await flush()
    h.auth.signOut()
    h.release()
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedOut', account: null })
    expect(h.auth.getAccessToken()).toBeNull()
    expect(h.store.size).toBe(0)
    expect(h.liveTimers()).toBe(0)
  })
  it('a cancelled attempt cannot complete after the user started another account choice', async () => {
    const h = setup()
    await h.ready()
    h.auth.signIn()
    h.auth.cancel()
    h.auth.signIn({ chooseAccount: true })
    h.user = 'u2'
    h.respond(0, { access_token: 'late', expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot().status).toBe('signedOut')
    h.respond(1, { access_token: TOKEN, expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', accountKey: 'perm-2' })
  })
})

describe('account lookup timeout', () => {
  it('gives up after 15 seconds with the account error and discards the token', async () => {
    const h = setup()
    await h.ready()
    h.fetchMode = 'hold'
    h.auth.signIn()
    h.respond(0, { access_token: TOKEN, expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot().busy).toBe(true)
    h.advance(14_999)
    await flush()
    expect(h.auth.getSnapshot().busy).toBe(true)
    h.advance(1)
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedOut', busy: false, error: 'account' })
    expect(h.auth.getAccessToken()).toBeNull()
    expect(h.store.size).toBe(0)
    h.release()
    await flush()
    expect(h.auth.getSnapshot().status).toBe('signedOut')
    expect(h.liveTimers()).toBe(0)
  })
  it('a lookup that answers in time leaves no timer behind but the expiry timer', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    expect(h.liveTimers()).toBe(1)
  })
})

describe('using another account while signed in', () => {
  it('keeps the current session mounted and valid until the new account arrives', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    const key = gateView(h.auth.getSnapshot()).appKey
    h.auth.signIn({ chooseAccount: true })
    expect(h.attempts.at(-1)!.overrides).toEqual({ prompt: 'select_account' })
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', busy: true, accountKey: 'perm-1' })
    expect(h.auth.getAccessToken()).toBe(TOKEN)
    expect(h.liveTimers()).toBe(1)
    expect(readHint(h.storage)?.permissionId).toBe('perm-1')
    expect(gateView(h.auth.getSnapshot()).appKey).toBe(key)
  })
  it('cancelling leaves the session exactly as it was, with no error', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    const before = h.auth.getSnapshot()
    h.auth.signIn({ chooseAccount: true })
    h.auth.cancel()
    expect(h.auth.getSnapshot()).toEqual({ ...before })
    expect(h.auth.getAccessToken()).toBe(TOKEN)
    expect(h.liveTimers()).toBe(1)
    h.respond(1, { access_token: 'late', expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getAccessToken()).toBe(TOKEN)
  })
  it('a failed switch (closed popup, wrong scopes, lookup failure, timeout) keeps the valid token and its timer, and shows the error', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    h.auth.signIn({ chooseAccount: true })
    h.fail(1, 'popup_closed')
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', busy: false, error: 'cancelled', accountKey: 'perm-1' })
    h.auth.signIn({ chooseAccount: true })
    h.respond(2, { access_token: 'x', expires_in: 3600, scope: SCOPE_METADATA })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', error: 'scopes' })
    h.fetchMode = 'status'
    h.auth.signIn({ chooseAccount: true })
    h.respond(3, { access_token: 'y', expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', error: 'account', accountKey: 'perm-1' })
    h.fetchMode = 'hold'
    h.auth.signIn({ chooseAccount: true })
    h.respond(4, { access_token: 'z', expires_in: 3600, scope: BOTH })
    await flush()
    h.advance(15_000)
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', error: 'account', accountKey: 'perm-1' })
    expect(h.auth.getAccessToken()).toBe(TOKEN)
    expect(h.liveTimers()).toBe(1)
    expect(readHint(h.storage)?.permissionId).toBe('perm-1')
    h.auth.dismissError()
    expect(h.auth.getSnapshot().error).toBeNull()
  })
  it('choosing the same account renews the token and keeps the app key', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    const key = gateView(h.auth.getSnapshot()).appKey
    h.auth.signIn({ chooseAccount: true })
    h.respond(1, { access_token: TOKEN + '2', expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', busy: false, accountKey: 'perm-1' })
    expect(h.auth.getAccessToken()).toBe(TOKEN + '2')
    expect(gateView(h.auth.getSnapshot()).appKey).toBe(key)
    expect(h.liveTimers()).toBe(1)
  })
  it('choosing another account changes the app key and the hint', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    const key = gateView(h.auth.getSnapshot()).appKey
    h.user = 'u2'
    h.auth.signIn({ chooseAccount: true })
    h.respond(1, { access_token: TOKEN + '2', expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', accountKey: 'perm-2' })
    expect(gateView(h.auth.getSnapshot()).appKey).not.toBe(key)
    expect(readHint(h.storage)?.permissionId).toBe('perm-2')
    expect(h.liveTimers()).toBe(1)
  })
  it('a session that expires while the switch is open ends up renewed by it', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    h.auth.signIn({ chooseAccount: true })
    h.advance(10_000_000)
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'expired', busy: true })
    h.respond(1, { access_token: TOKEN + '2', expires_in: 3600, scope: BOTH })
    await flush()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedIn', busy: false })
  })
})

describe('sign-out', () => {
  it('drops the token, the hint and the timer, and shows the sign-in screen', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    h.auth.signOut()
    expect(h.auth.getSnapshot()).toMatchObject({ status: 'signedOut', account: null, hint: null, accountKey: null, canReadFolders: false, busy: false, error: null })
    expect(h.auth.getAccessToken()).toBeNull()
    expect(h.store.has(HINT_KEY)).toBe(false)
    expect(h.liveTimers()).toBe(0)
    expect(gateView(h.auth.getSnapshot()).showApp).toBe(false)
  })
})

describe('token handling', () => {
  it('never writes the token into any storage or the snapshot', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    h.advance(10_000_000)
    h.auth.signIn()
    h.respond(h.attempts.length - 1, { access_token: TOKEN + '2', expires_in: 3600, scope: BOTH })
    await flush()
    const stored = [...h.store.values(), ...h.session.values()].join('\n')
    expect(stored).not.toContain('ya29')
    expect(stored).not.toContain('TEST-TOKEN')
    expect(Object.keys(h.auth.getSnapshot())).not.toContain('token')
    for (const s of h.states) expect(JSON.stringify(s)).not.toContain('TEST-TOKEN')
    expect([...h.store.keys()]).toEqual([HINT_KEY])
  })
  it('only the account lookup call carries the token, in a header', async () => {
    const h = setup()
    await h.ready()
    await h.signInOk()
    expect(h.fetchCalls).toHaveLength(1)
    for (const c of h.fetchCalls) expect(c.url).not.toContain('TEST-TOKEN')
  })
})
