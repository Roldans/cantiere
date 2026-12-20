import { describe, expect, it } from 'vitest'
import { backoffMs, DRIVE_UPLOAD_API, parseRetryAfter } from './client'
import { AuthExpiredError, DriveAbortError, DriveHttpError, DriveNetworkError, failureKind, MalformedResponseError } from './errors'
import { createFakeDrive, createTestClient, json, stalledBody, TOKEN, until } from './fakeDrive'

const req = { path: '/files', query: { q: 'x' } }
const rate = () => json({ error: { code: 403, errors: [{ reason: 'userRateLimitExceeded' }] } }, 403)

describe('requests', () => {
  it('sends the token only in the Authorization header', async () => {
    const f = createFakeDrive({ items: [], script: [() => json({ files: [] })] })
    const { client } = createTestClient(f)
    await client.requestJson({ ...req, headers: { 'X-Test': '1' } })
    expect(f.log[0].headers.Authorization).toBe(`Bearer ${TOKEN}`)
    expect(f.log[0].headers['X-Test']).toBe('1')
    expect(f.log[0].url.toString()).not.toContain(TOKEN)
    expect(f.log[0].url.toString()).not.toContain('access_token')
  })
  it('builds the URL from a base, a path and a query, skipping undefined values', async () => {
    const f = createFakeDrive({ items: [], script: [() => json({})] })
    const { client } = createTestClient(f)
    await client.requestJson({ base: 'https://www.googleapis.com/upload/drive/v3', path: '/files', query: { uploadType: 'media', pageToken: undefined, n: 3 } })
    expect(f.log[0].url.toString()).toBe('https://www.googleapis.com/upload/drive/v3/files?uploadType=media&n=3')
  })
  it('requestText() returns the body of a media download as text', async () => {
    const f = createFakeDrive({ items: [], script: [() => new Response('bytes', { status: 200 })] })
    const { client } = createTestClient(f)
    expect(await client.requestText({ path: '/files/abc', query: { alt: 'media' } })).toBe('bytes')
  })
  it('a string body, custom headers and the upload base are sent, and survive a retry unchanged', async () => {
    const f = createFakeDrive({ items: [], script: [() => json({}, 503), () => json({ id: 'x' })] })
    const { client, sleeps } = createTestClient(f)
    const out = await client.requestJson({
      base: DRIVE_UPLOAD_API,
      path: '/files/abc',
      method: 'PATCH',
      query: { uploadType: 'media' },
      body: '{"projects":[]}',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    })
    expect(out).toEqual({ id: 'x' })
    expect(sleeps).toHaveLength(1)
    expect(f.log).toHaveLength(2)
    for (const r of f.log) {
      expect(r.url.toString()).toBe('https://www.googleapis.com/upload/drive/v3/files/abc?uploadType=media')
      expect(r.method).toBe('PATCH')
      expect(r.body).toBe('{"projects":[]}')
      expect(r.headers['Content-Type']).toBe('application/json; charset=UTF-8')
      expect(r.headers.Authorization).toBe(`Bearer ${TOKEN}`)
    }
  })
  it('a caller header named authorization never replaces the token header', async () => {
    const f = createFakeDrive({ items: [], script: [() => json({})] })
    const { client } = createTestClient(f)
    await client.requestJson({ ...req, headers: { authorization: 'Bearer other', 'X-Test': '1' } })
    expect(Object.keys(f.log[0].headers).filter((k) => k.toLowerCase() === 'authorization')).toEqual(['Authorization'])
    expect(f.log[0].headers.Authorization).toBe(`Bearer ${TOKEN}`)
  })
  it('refuses a base that is not a Google Drive API root, before any token is read or request sent', async () => {
    const f = createFakeDrive({ items: [] })
    let reads = 0
    const { client } = createTestClient(f, { getToken: () => (reads++, TOKEN) })
    await expect(client.requestJson({ base: 'https://evil.example/drive/v3', path: '/files' })).rejects.toThrow('unexpected base')
    expect(f.log).toHaveLength(0)
    expect(reads).toBe(0)
  })
  it('without a token it fails before any request', async () => {
    const f = createFakeDrive({ items: [] })
    const { client } = createTestClient(f, { getToken: () => null })
    await expect(client.requestJson(req)).rejects.toBeInstanceOf(AuthExpiredError)
    expect(f.log).toHaveLength(0)
  })
  it('a token that expires between attempts stops the retry', async () => {
    let calls = 0
    const f = createFakeDrive({ items: [], script: [rate, rate, rate] })
    const { client } = createTestClient(f, { getToken: () => (++calls > 2 ? null : TOKEN) })
    await expect(client.requestJson(req)).rejects.toBeInstanceOf(AuthExpiredError)
    expect(f.log).toHaveLength(2)
  })
})

describe('errors', () => {
  it('401 reports the session and throws AuthExpiredError without retrying', async () => {
    let reported = 0
    const f = createFakeDrive({ items: [], script: [() => json({}, 401)] })
    const { client } = createTestClient(f, { onUnauthorized: () => void reported++ })
    await expect(client.requestJson(req)).rejects.toBeInstanceOf(AuthExpiredError)
    expect(reported).toBe(1)
    expect(f.log).toHaveLength(1)
  })
  it('classifies 404, 403 and other statuses and never puts the token or body in the message', async () => {
    const cases: Array<[Response, string]> = [
      [json({ error: { errors: [{ reason: 'notFound' }] } }, 404), 'notFound'],
      [json({ error: { errors: [{ reason: 'insufficientFilePermissions' }] } }, 403), 'forbidden'],
      [json({ error: { details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } }, 403), 'scope'],
      [json({ secret: TOKEN }, 400), 'other'],
      [new Response('<html>nope</html>', { status: 403 }), 'forbidden'],
    ]
    for (const [res, kind] of cases) {
      const f = createFakeDrive({ items: [], script: [() => res] })
      const { client } = createTestClient(f)
      const err = (await client.requestJson(req).catch((e: unknown) => e)) as Error
      expect(err).toBeInstanceOf(DriveHttpError)
      expect((err as DriveHttpError).kind).toBe(kind)
      expect(String(err.message)).not.toContain(TOKEN)
    }
  })
  it('daily limits and other quotas are mapped to the rate label and not retried; per-second limits are', async () => {
    for (const reason of ['dailyLimitExceeded', 'quotaExceeded', 'dailyLimitExceededUnreg', 'storageQuotaExceeded']) {
      const f = createFakeDrive({ items: [], script: [() => json({ error: { errors: [{ reason }] } }, 403), () => json({})] })
      const { client, sleeps } = createTestClient(f)
      const err = (await client.requestJson(req).catch((e: unknown) => e)) as DriveHttpError
      expect(err, reason).toBeInstanceOf(DriveHttpError)
      expect(err.kind).toBe('quota')
      expect(failureKind(err)).toBe('rate')
      expect(f.log, reason).toHaveLength(1)
      expect(sleeps).toHaveLength(0)
    }
    for (const reason of ['sharingRateLimitExceeded', 'rateLimitExceeded', 'userRateLimitExceeded']) {
      const f = createFakeDrive({ items: [], script: [() => json({ error: { errors: [{ reason }] } }, 403), () => json({ ok: 1 })] })
      const { client } = createTestClient(f)
      expect(await client.requestJson(req), reason).toEqual({ ok: 1 })
      expect(f.log).toHaveLength(2)
    }
    const f = createFakeDrive({ items: [], script: [() => json({ error: { errors: [{ reason: 'forbidden' }, { reason: 'dailyLimitExceeded' }] } }, 403)] })
    const err = (await createTestClient(f).client.requestJson(req).catch((e: unknown) => e)) as DriveHttpError
    expect(failureKind(err)).toBe('rate')
  })
  it('a body that is not JSON is a malformed response, not a retry', async () => {
    const f = createFakeDrive({ items: [], script: [() => new Response('not json', { status: 200 })] })
    const { client } = createTestClient(f)
    await expect(client.requestJson(req)).rejects.toBeInstanceOf(MalformedResponseError)
    expect(f.log).toHaveLength(1)
  })
  it('maps failures to the labels the screens use', () => {
    expect(failureKind(new DriveAbortError())).toBe('cancelled')
    expect(failureKind(new DOMException('x', 'AbortError'))).toBe('cancelled')
    expect(failureKind(new AuthExpiredError())).toBe('auth')
    expect(failureKind(new DriveHttpError(429, '', 'rate'))).toBe('rate')
    expect(failureKind(new DriveHttpError(503, '', 'server'))).toBe('network')
    expect(failureKind(new DriveHttpError(404, '', 'notFound'))).toBe('notFound')
    expect(failureKind(new DriveHttpError(403, '', 'scope'))).toBe('scope')
    expect(failureKind(new DriveNetworkError())).toBe('network')
    expect(failureKind(new Error('x'))).toBe('other')
  })
})

describe('retries', () => {
  it('retries 429, 403 rate limits and 5xx with growing waits, then succeeds', async () => {
    const f = createFakeDrive({ items: [], script: [() => json({}, 429), rate, () => json({}, 503), () => json({ ok: true })] })
    const { client, sleeps } = createTestClient(f)
    expect(await client.requestJson(req)).toEqual({ ok: true })
    expect(f.log).toHaveLength(4)
    expect(sleeps).toEqual([1000, 2000, 4000])
  })
  it('retries a dropped connection', async () => {
    const f = createFakeDrive({ items: [], script: [() => { throw new TypeError('offline') }, () => json({ ok: 1 })] })
    const { client } = createTestClient(f)
    expect(await client.requestJson(req)).toEqual({ ok: 1 })
  })
  it('gives up after five attempts with the last error', async () => {
    const f = createFakeDrive({ items: [], script: Array.from({ length: 9 }, () => () => json({}, 429)) })
    const { client, sleeps } = createTestClient(f)
    const err = await client.requestJson(req).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(DriveHttpError)
    expect(f.log).toHaveLength(5)
    expect(sleeps).toHaveLength(4)
  })
  it('honours Retry-After, capped at 64 seconds', async () => {
    const f = createFakeDrive({ items: [], script: [() => json({}, 429, { 'Retry-After': '7' }), () => json({}, 429, { 'Retry-After': '9999' }), () => json({})] })
    const { client, sleeps } = createTestClient(f)
    await client.requestJson(req)
    expect(sleeps).toEqual([7000, 64_000])
  })
  it('never retries a non-idempotent POST', async () => {
    const f = createFakeDrive({ items: [], script: [() => json({}, 503), () => json({})] })
    const { client } = createTestClient(f)
    await expect(client.requestJson({ path: '/files', method: 'POST', body: '{}' })).rejects.toBeInstanceOf(DriveHttpError)
    expect(f.log).toHaveLength(1)
  })
  it('does not retry a 404 or a 403 that is not a rate limit', async () => {
    for (const res of [json({}, 404), json({ error: { errors: [{ reason: 'forbidden' }] } }, 403)]) {
      const f = createFakeDrive({ items: [], script: [() => res, () => json({})] })
      const { client } = createTestClient(f)
      await expect(client.requestJson(req)).rejects.toBeInstanceOf(DriveHttpError)
      expect(f.log).toHaveLength(1)
    }
  })
  it('backoff arithmetic: doubles, caps at 32 s, adds under a second of jitter', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => backoffMs(n, 0))).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 32000])
    expect(backoffMs(1, 0.99)).toBe(1990)
    expect(parseRetryAfter('3', 0)).toBe(3000)
    expect(parseRetryAfter(new Date(1_005_000).toUTCString(), 1_000_000)).toBe(5000)
    expect(parseRetryAfter('soon', 0)).toBeNull()
    expect(parseRetryAfter(null, 0)).toBeNull()
  })
})

describe('abort and timeout', () => {
  it('an already aborted signal sends nothing', async () => {
    const f = createFakeDrive({ items: [] })
    const { client } = createTestClient(f)
    const c = new AbortController()
    c.abort()
    await expect(client.requestJson({ ...req, signal: c.signal })).rejects.toBeInstanceOf(DriveAbortError)
    expect(f.log).toHaveLength(0)
  })
  it('aborting during the request ends it with an abort error and no retry', async () => {
    const c = new AbortController()
    const f = createFakeDrive({ items: [], script: [() => { c.abort(); throw new DOMException('aborted', 'AbortError') }, () => json({})] })
    const { client } = createTestClient(f)
    await expect(client.requestJson({ ...req, signal: c.signal })).rejects.toBeInstanceOf(DriveAbortError)
    expect(f.log).toHaveLength(1)
  })
  it('aborting while waiting to retry stops at once', async () => {
    const c = new AbortController()
    const f = createFakeDrive({ items: [], script: [() => { c.abort(); return json({}, 429) }, () => json({})] })
    const { client } = createTestClient(f)
    await expect(client.requestJson({ ...req, signal: c.signal })).rejects.toBeInstanceOf(DriveAbortError)
    expect(f.log).toHaveLength(1)
  })
  it('a request that hangs is cut by the timeout and retried as a network failure', async () => {
    const f = createFakeDrive({ items: [], script: [
      (r) => new Promise<Response>((_, reject) => r.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))) as unknown as Response,
      () => json({ ok: 1 }),
    ] })
    const { client, fireTimeouts } = createTestClient(f)
    const p = client.requestJson(req)
    await until(() => f.log.length === 1)
    fireTimeouts()
    expect(await p).toEqual({ ok: 1 })
    expect(f.log).toHaveLength(2)
  })
  it('the timeout also cuts a body that stalls halfway, whether or not the stream notices the abort, and retries', async () => {
    for (const notices of [true, false]) {
      const f = createFakeDrive({ items: [], script: [(r) => stalledBody(notices ? r.signal : null), () => json({ ok: 1 })] })
      const { client, fireTimeouts } = createTestClient(f)
      const p = client.requestJson(req)
      await until(() => f.log.length === 1)
      await new Promise((r) => setTimeout(r, 0))
      fireTimeouts()
      expect(await p, String(notices)).toEqual({ ok: 1 })
      expect(f.log).toHaveLength(2)
    }
    const f = createFakeDrive({ items: [], script: [(r) => stalledBody(r.signal), () => new Response('text', { status: 200 })] })
    const { client, fireTimeouts } = createTestClient(f)
    const p = client.requestText(req)
    await until(() => f.log.length === 1)
    fireTimeouts()
    expect(await p).toBe('text')
  })
  it('the caller aborting while the body is being read ends it at once with an abort error and no retry', async () => {
    for (const notices of [true, false]) {
      const c = new AbortController()
      const f = createFakeDrive({ items: [], script: [(r) => stalledBody(notices ? r.signal : null), () => json({})] })
      const { client } = createTestClient(f)
      const p = client.requestText({ ...req, signal: c.signal })
      const seen = p.catch((e: unknown) => e)
      await until(() => f.log.length === 1)
      c.abort()
      expect(await seen).toBeInstanceOf(DriveAbortError)
      expect(f.log).toHaveLength(1)
    }
  })
  it('an error response whose body stalls is also cut by the abort', async () => {
    const c = new AbortController()
    const f = createFakeDrive({ items: [], script: [() => {
      const r = stalledBody(null)
      return new Response(r.body, { status: 500 })
    }] })
    const { client } = createTestClient(f)
    const seen = client.requestJson({ ...req, signal: c.signal }).catch((e: unknown) => e)
    await until(() => f.log.length === 1)
    c.abort()
    expect(await seen).toBeInstanceOf(DriveAbortError)
  })
})
