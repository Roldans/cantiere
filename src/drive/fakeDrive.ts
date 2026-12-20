import { createDriveClient, type DriveClient } from './client'
import { DriveAbortError } from './errors'

// Test double: an in-memory Drive tree behind a fake fetch, with paging, 429s and a recorded request log.
// Used only by tests.

export interface FakeItem {
  id: string
  name?: string
  mimeType: string
  size?: string
  parents?: string[]
  trashed?: boolean
  shortcutDetails?: { targetId: string; targetMimeType: string; targetResourceKey?: string }
}

export const FOLDER = 'application/vnd.google-apps.folder'
export const SHORTCUT = 'application/vnd.google-apps.shortcut'
export const DOC = 'application/vnd.google-apps.document'
export const PDF = 'application/pdf'

export const TOKEN = 'ya29.FAKE-TOKEN-1234567890'

export interface LoggedRequest {
  url: URL
  method: string
  body?: unknown
  headers: Record<string, string>
  signal?: AbortSignal | null
}

export interface FakeOptions {
  items: FakeItem[]
  /** Items per page the fake server returns, whatever pageSize asks for. */
  serverPage?: number
  /** Answers served before the normal one, in order, for any request. A function can inspect the request. */
  script?: Array<(req: LoggedRequest) => Response | Promise<Response> | undefined>
}

/** Waits, one macrotask turn at a time, until the condition holds. Bounded by turns, never by the clock. */
export async function until(condition: () => boolean, maxTurns = 1000): Promise<void> {
  for (let i = 0; i < maxTurns && !condition(); i++) await new Promise<void>((r) => setTimeout(r, 0))
  if (!condition()) throw new Error('until: condition never became true')
}

/** Lets every pending reaction run: waits until the probe has not changed for a number of consecutive turns. */
export async function settle(probe: () => unknown, quietTurns = 10, maxTurns = 1000): Promise<void> {
  let last = JSON.stringify(probe())
  let quiet = 0
  for (let i = 0; i < maxTurns && quiet < quietTurns; i++) {
    await new Promise<void>((r) => setTimeout(r, 0))
    const now = JSON.stringify(probe())
    quiet = now === last ? quiet + 1 : 0
    last = now
  }
}

/** A 200 response whose body starts and then never ends, until the request is aborted. */
export function stalledBody(signal?: AbortSignal | null, firstChunk = '{"a":'): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(firstChunk))
      signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')))
    },
  })
  return new Response(stream, { status: 200 })
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

function parents(q: string): string[] {
  return [...q.matchAll(/'([^']+)' in parents/g)].map((m) => m[1])
}

export function createFakeDrive(opts: FakeOptions) {
  const log: LoggedRequest[] = []
  const script = [...(opts.script ?? [])]
  const byId = new Map(opts.items.map((i) => [i.id, i]))
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    const headers = (init?.headers ?? {}) as Record<string, string>
    const req: LoggedRequest = { url, method: init?.method ?? 'GET', body: init?.body, headers, signal: init?.signal }
    log.push(req)
    if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError')
    const scripted = script.shift()
    if (scripted) {
      const r = await scripted(req)
      if (r) return r
    }
    const path = url.pathname.replace('/drive/v3', '')
    if (path === '/files') {
      const q = url.searchParams.get('q') ?? ''
      const wanted = new Set(parents(q))
      let matches = opts.items.filter((i) => i.parents?.some((p) => wanted.has(p)))
      if (q.includes('trashed=false')) matches = matches.filter((i) => !i.trashed)
      const mime = /mimeType='([^']+)'/.exec(q)
      if (mime && !q.includes(' or mimeType=')) matches = matches.filter((i) => i.mimeType === mime[1])
      if (q.includes("name contains '")) {
        const needle = /name contains '((?:[^'\\]|\\.)*)'/.exec(q)?.[1].replace(/\\(.)/g, '$1') ?? ''
        matches = opts.items.filter((i) => i.mimeType === FOLDER && !i.trashed && (i.name ?? '').toLowerCase().includes(needle.toLowerCase()))
      }
      const size = opts.serverPage ?? Math.min(Number(url.searchParams.get('pageSize') ?? 100), 1000)
      const offset = Number((url.searchParams.get('pageToken') ?? 'p0').slice(1))
      const page = matches.slice(offset, offset + size)
      const next = offset + size < matches.length ? `p${offset + size}` : undefined
      return json({ files: page.map(({ parents: _p, trashed: _t, ...rest }) => rest), ...(next ? { nextPageToken: next } : {}) })
    }
    const m = /^\/files\/([^/]+)$/.exec(path)
    if (m) {
      const item = byId.get(m[1])
      if (!item) return json({ error: { code: 404, errors: [{ reason: 'notFound' }] } }, 404)
      return json({ id: item.id, name: item.name, mimeType: item.mimeType, trashed: item.trashed ?? false, shortcutDetails: item.shortcutDetails })
    }
    return json({}, 404)
  }) as typeof fetch
  return { fetch: fetchFn, log, script, queries: () => log.filter((r) => r.url.pathname.endsWith('/files')).map((r) => r.url.searchParams.get('q') ?? '') }
}

export function createTestClient(fake: { fetch: typeof fetch }, extra: { getToken?: () => string | null; onUnauthorized?: () => void; timeoutMs?: number } = {}) {
  const sleeps: number[] = []
  const timers: Array<{ fn: () => void; live: boolean }> = []
  const client: DriveClient = createDriveClient({
    fetch: fake.fetch,
    getToken: extra.getToken ?? (() => TOKEN),
    onUnauthorized: extra.onUnauthorized,
    sleep: async (ms, signal) => {
      sleeps.push(ms)
      if (signal?.aborted) throw new DriveAbortError()
    },
    random: () => 0,
    now: () => 1_000_000,
    setTimer: (fn) => {
      const t = { fn, live: true }
      timers.push(t)
      return t
    },
    clearTimer: (h) => {
      ;(h as { live: boolean }).live = false
    },
    timeoutMs: extra.timeoutMs,
  })
  return { client, sleeps, fireTimeouts: () => timers.filter((t) => t.live).forEach((t) => t.fn()) }
}

/** A folder tree: n files directly under a parent, ids that pass isDriveId. */
export const fid = (name: string) => `${name}`.padEnd(12, 'x')
export function files(parent: string, count: number, prefix: string, size = 100): FakeItem[] {
  return Array.from({ length: count }, (_, i) => ({ id: fid(`${prefix}${i}`), mimeType: PDF, size: String(size), parents: [parent] }))
}
