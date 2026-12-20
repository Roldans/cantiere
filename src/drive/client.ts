import { AuthExpiredError, DriveAbortError, DriveHttpError, DriveNetworkError, MalformedResponseError, type HttpKind } from './errors'

// Generic Drive REST client. Knows nothing about folders or scanning, so uploads and downloads can use the
// same requestJson() / requestText() later. Everything with side effects is injected. Rules:
// - The token is read just before each attempt and goes only into the Authorization header (a caller header
//   named Authorization is dropped), and only to the Google APIs host.
// - 429, 403 per-second rate reasons, 5xx and network failures are retried with exponential backoff and
//   jitter, but only for idempotent calls (never a plain POST create). A daily limit or other quota is not retried.
// - Every attempt has a timeout and stops at once when the caller's signal aborts. Both also cover reading
//   the body, so a connection that stalls halfway is cut and retried like any other network failure.
// - A body is a string, so that a retry sends exactly the same bytes.

export const DRIVE_API = 'https://www.googleapis.com/drive/v3'
export const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3'
const ALLOWED_BASES = new Set([DRIVE_API, DRIVE_UPLOAD_API])
export const REQUEST_TIMEOUT_MS = 30_000
export const MAX_ATTEMPTS = 5
export const BACKOFF_BASE_MS = 1_000
export const BACKOFF_CAP_MS = 32_000
export const RETRY_AFTER_CAP_MS = 64_000

export type QueryValue = string | number | boolean | undefined

export interface RequestOptions {
  /** Defaults to the Drive v3 REST root. Uploads pass the upload root. */
  base?: string
  path: string
  method?: string
  query?: Record<string, QueryValue>
  /** A string, so that every retry sends the same body. */
  body?: string | null
  headers?: Record<string, string>
  signal?: AbortSignal
  /** For a large body; defaults to the client's own timeout. */
  timeoutMs?: number
  /** Safe to repeat. Defaults to true for every method except POST. */
  idempotent?: boolean
}

export interface DriveClientDeps {
  fetch: typeof fetch
  getToken: () => string | null
  /** Called once when Drive answers 401. */
  onUnauthorized?: () => void
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>
  random: () => number
  now: () => number
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
  timeoutMs?: number
  maxAttempts?: number
}

export interface DriveClient {
  /** The parsed JSON body. Timeout and abort cover the body too. */
  requestJson(opts: RequestOptions): Promise<unknown>
  /** The body as text (for alt=media downloads). Timeout and abort cover the body too. */
  requestText(opts: RequestOptions): Promise<string>
  /** The body as bytes, for parts of a file. Timeout and abort cover the body too. */
  requestBytes(opts: RequestOptions): Promise<Uint8Array>
}

// Per-second limits: worth retrying after a wait.
const RATE_REASONS = new Set(['ratelimitexceeded', 'userratelimitexceeded', 'sharingratelimitexceeded', 'ratelimitexceededunreg', 'concurrentlimitexceeded'])
// Daily or storage quotas: waiting a few seconds changes nothing, so no retry.
const QUOTA_REASONS = new Set(['dailylimitexceeded', 'dailylimitexceededunreg', 'dailylimitexceeded402', 'quotaexceeded', 'storagequotaexceeded', 'userquotaexceeded'])
const SCOPE_REASONS = new Set(['access_token_scope_insufficient', 'insufficientscopes'])

interface ErrorFacts {
  reason: string
  quota: boolean
  rate: boolean
  scope: boolean
}

function parseErrorFacts(text: string): ErrorFacts {
  try {
    const body = JSON.parse(text) as { error?: { errors?: Array<{ reason?: unknown }>; details?: Array<{ reason?: unknown }>; status?: unknown } } | null
    const reasons = [...(body?.error?.errors ?? []), ...(body?.error?.details ?? [])]
      .map((e) => (typeof e?.reason === 'string' ? e.reason : ''))
      .filter(Boolean)
    const lower = reasons.map((r) => r.toLowerCase())
    const quota = lower.some((r) => QUOTA_REASONS.has(r))
    const rate = lower.some((r) => RATE_REASONS.has(r))
    const reason = reasons.find((r) => QUOTA_REASONS.has(r.toLowerCase()) || RATE_REASONS.has(r.toLowerCase())) ?? reasons[0] ?? ''
    return { reason: reason.slice(0, 80), quota, rate, scope: lower.some((r) => SCOPE_REASONS.has(r)) }
  } catch {
    return { reason: '', quota: false, rate: false, scope: false }
  }
}

function kindOf(status: number, facts: ErrorFacts): HttpKind {
  if ((status === 403 || status === 429) && facts.quota) return 'quota'
  if (status === 429) return 'rate'
  if (status === 403) {
    if (facts.rate) return 'rate'
    return facts.scope ? 'scope' : 'forbidden'
  }
  if (status === 404) return 'notFound'
  if (status >= 500) return 'server'
  return 'other'
}

/** Seconds ("120") or an HTTP date; null when absent or unreadable. */
export function parseRetryAfter(value: string | null, now: number): number | null {
  if (!value) return null
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
  const at = Date.parse(trimmed)
  return Number.isNaN(at) ? null : Math.max(0, at - now)
}

export function backoffMs(attempt: number, random: number): number {
  return Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1)) + Math.floor(random * BACKOFF_BASE_MS)
}

export function createDriveClient(deps: DriveClientDeps): DriveClient {
  const timeoutMs = deps.timeoutMs ?? REQUEST_TIMEOUT_MS
  const maxAttempts = deps.maxAttempts ?? MAX_ATTEMPTS

  const buildUrl = (o: RequestOptions) => {
    const base = o.base ?? DRIVE_API
    if (!ALLOWED_BASES.has(base)) throw new Error('Drive client: unexpected base URL')
    const url = new URL(base + o.path)
    for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v))
    return url.toString()
  }

  const withoutAuthorization = (headers: Record<string, string> | undefined) =>
    Object.fromEntries(Object.entries(headers ?? {}).filter(([k]) => k.toLowerCase() !== 'authorization'))

  type BodyKind = 'json' | 'text' | 'bytes'
  interface Attempt {
    json?: unknown
    text?: string
    bytes?: Uint8Array
    retryAfter: number | null
    error?: Error
  }

  /** Reads a body, giving up the moment the attempt is aborted, even if the stream itself never ends. */
  const readBody = <T>(res: Response, read: () => Promise<T>, signal: AbortSignal): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        reject(new Error('aborted'))
        res.body?.cancel().catch(() => undefined)
      }
      if (signal.aborted) return onAbort()
      signal.addEventListener('abort', onAbort, { once: true })
      read().then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
    })

  async function once(o: RequestOptions, kind: BodyKind): Promise<Attempt> {
    if (o.signal?.aborted) throw new DriveAbortError()
    const url = buildUrl(o)
    const token = deps.getToken()
    if (token === null) throw new AuthExpiredError()
    const ctrl = new AbortController()
    const onAbort = () => ctrl.abort()
    o.signal?.addEventListener('abort', onAbort, { once: true })
    let timedOut = false
    const handle = deps.setTimer(() => {
      timedOut = true
      ctrl.abort()
    }, o.timeoutMs ?? timeoutMs)
    const cut = (): Attempt => {
      if (o.signal?.aborted) throw new DriveAbortError()
      return { retryAfter: null, error: new DriveNetworkError(timedOut) }
    }
    try {
      let res: Response
      try {
        res = await deps.fetch(url, {
          method: o.method ?? 'GET',
          headers: { ...withoutAuthorization(o.headers), Authorization: `Bearer ${token}` },
          body: o.body ?? undefined,
          signal: ctrl.signal,
        })
      } catch {
        return cut()
      }
      if (res.status === 401) {
        deps.onUnauthorized?.()
        res.body?.cancel().catch(() => undefined)
        throw new AuthExpiredError()
      }
      let text = ''
      try {
        if (res.ok && kind === 'bytes') return { bytes: new Uint8Array(await readBody(res, () => res.arrayBuffer(), ctrl.signal)), retryAfter: null }
        text = await readBody(res, () => res.text(), ctrl.signal)
      } catch {
        return cut()
      }
      if (!res.ok) {
        const facts = parseErrorFacts(text)
        return {
          retryAfter: parseRetryAfter(res.headers.get('Retry-After'), deps.now()),
          error: new DriveHttpError(res.status, facts.reason, kindOf(res.status, facts)),
        }
      }
      if (kind === 'text') return { text, retryAfter: null }
      try {
        return { json: JSON.parse(text), retryAfter: null }
      } catch {
        throw new MalformedResponseError('not JSON')
      }
    } finally {
      deps.clearTimer(handle)
      o.signal?.removeEventListener('abort', onAbort)
    }
  }

  const retriable = (e: Error) =>
    e instanceof DriveNetworkError || (e instanceof DriveHttpError && (e.kind === 'rate' || e.kind === 'server'))

  async function run(o: RequestOptions, kind: BodyKind): Promise<Attempt> {
    const idempotent = o.idempotent ?? (o.method ?? 'GET').toUpperCase() !== 'POST'
    const attempts = idempotent ? maxAttempts : 1
    for (let n = 1; ; n++) {
      const a = await once(o, kind)
      if (!a.error) return a
      if (n >= attempts || !retriable(a.error)) throw a.error
      const wait = Math.max(backoffMs(n, deps.random()), Math.min(a.retryAfter ?? 0, RETRY_AFTER_CAP_MS))
      await deps.sleep(wait, o.signal)
      if (o.signal?.aborted) throw new DriveAbortError()
    }
  }

  return {
    requestJson: async (o) => (await run(o, 'json')).json,
    requestText: async (o) => (await run(o, 'text')).text as string,
    requestBytes: async (o) => (await run(o, 'bytes')).bytes as Uint8Array,
  }
}

/** A sleep that ends early, with an abort error, when the signal fires. */
export function abortableSleep(setTimer: DriveClientDeps['setTimer'], clearTimer: DriveClientDeps['clearTimer']): DriveClientDeps['sleep'] {
  return (ms, signal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(new DriveAbortError())
      const onAbort = () => {
        clearTimer(handle)
        reject(new DriveAbortError())
      }
      const handle = setTimer(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      signal?.addEventListener('abort', onAbort, { once: true })
    })
}
