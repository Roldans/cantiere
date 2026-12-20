import { describe, expect, it } from 'vitest'
import { AuthExpiredError, DriveAbortError, DriveHttpError, FolderNotFoundError, IncompleteResultError, MalformedResponseError, ScanLimitError } from './errors'
import { createFakeDrive, createTestClient, DOC, files, fid, FOLDER, json, PDF, settle, SHORTCUT, type FakeItem } from './fakeDrive'
import { scanFolder } from './scan'

const ROOT = fid('root')
const NOW = () => Date.parse('2027-03-01T10:00:00Z')

const folder = (id: string, parent: string, extra: Partial<FakeItem> = {}): FakeItem => ({ id, mimeType: FOLDER, parents: [parent], ...extra })

/** root -> a (3 files, b -> 2 files + a Doc), 1 shortcut to a folder, 1 shortcut to a file, a trashed file and folder. */
function tree(): FakeItem[] {
  const a = fid('a'), b = fid('b')
  return [
    { id: ROOT, mimeType: FOLDER },
    folder(a, ROOT),
    folder(b, a),
    ...files(ROOT, 2, 'r', 1000),
    ...files(a, 3, 'a', 10),
    ...files(b, 2, 'b', 5),
    { id: fid('doc'), mimeType: DOC, parents: [b] },
    { id: fid('sc1'), mimeType: SHORTCUT, parents: [ROOT], shortcutDetails: { targetId: fid('far'), targetMimeType: FOLDER } },
    { id: fid('sc2'), mimeType: SHORTCUT, parents: [a], shortcutDetails: { targetId: fid('r0'), targetMimeType: PDF } },
    { id: fid('far'), mimeType: FOLDER, parents: ['elsewhere'] },
    ...files(fid('far'), 50, 'far', 1),
    { id: fid('gone'), mimeType: PDF, size: '99999', parents: [ROOT], trashed: true },
    folder(fid('bin'), ROOT, { trashed: true }),
    ...files(fid('bin'), 4, 'bin', 77),
  ]
}
// files: 2*1000 + 3*10 + 2*5 = 2040 bytes; count 2 + 3 + 2 + 1 doc = 8.

async function scan(items: FakeItem[], opts: Parameters<typeof scanFolder>[2] = {}, fake = createFakeDrive({ items, serverPage: 2 })) {
  const { client, sleeps } = createTestClient(fake)
  return { fake, sleeps, result: await scanFolder(client, ROOT, { now: NOW, ...opts }) }
}

describe('scanFolder arithmetic', () => {
  it('counts a nested tree across pages: folders and shortcuts are not files, a Google Doc is one file with no size, the bin is excluded', async () => {
    const { result, fake } = await scan(tree())
    expect(result).toEqual({ fileCount: 8, totalBytes: 2040, checkedAt: '2027-03-01T10:00:00.000Z' })
    expect(fake.queries().every((q) => q.includes('trashed=false'))).toBe(true)
  })
  it('does not follow a shortcut to a folder', async () => {
    const { fake } = await scan(tree())
    expect(fake.queries().join('|')).not.toContain(fid('far'))
  })
  it('an empty folder is zero files, zero bytes', async () => {
    const { result } = await scan([{ id: ROOT, mimeType: FOLDER }])
    expect(result).toMatchObject({ fileCount: 0, totalBytes: 0 })
  })
  it('a file listed twice, or under two folders, counts once; a folder reached twice is scanned once', async () => {
    const a = fid('a'), b = fid('b')
    const shared = { id: fid('shared'), mimeType: PDF, size: '10', parents: [a, b] }
    const items = [{ id: ROOT, mimeType: FOLDER }, folder(a, ROOT), folder(b, ROOT), folder(fid('both'), a), { ...folder(fid('both'), a), parents: [a, b] }, shared, { ...shared }]
    const { result, fake } = await scan(items)
    expect(result).toMatchObject({ fileCount: 1, totalBytes: 10 })
    expect(fake.queries().join('|').split(fid('both')).length - 1).toBe(1)
  })
  it('a cycle (a folder listing its ancestor) ends and counts once', async () => {
    const a = fid('a')
    const items = [folder(ROOT, a), folder(a, ROOT), ...files(a, 2, 'x', 7)]
    const { result } = await scan(items)
    expect(result).toMatchObject({ fileCount: 2, totalBytes: 14 })
  })
  it('a regular file without a size counts as 0 bytes', async () => {
    const { result } = await scan([{ id: ROOT, mimeType: FOLDER }, { id: fid('nosize'), mimeType: PDF, parents: [ROOT] }])
    expect(result).toMatchObject({ fileCount: 1, totalBytes: 0 })
  })
})

describe('scanFolder requests', () => {
  it('asks only for what it needs, one request at a time, with the shared-drive flags', async () => {
    const { fake } = await scan(tree())
    const list = fake.log.filter((r) => r.url.pathname.endsWith('/files'))
    for (const r of list) {
      expect(r.url.searchParams.get('pageSize')).toBe('1000')
      expect(r.url.searchParams.get('supportsAllDrives')).toBe('true')
      expect(r.url.searchParams.get('includeItemsFromAllDrives')).toBe('true')
      expect(r.url.searchParams.get('fields')).toBe('nextPageToken,incompleteSearch,files(id,mimeType,size)')
    }
    expect(fake.log[0].url.pathname).toMatch(/\/files\/rootxxxxxxxx$/)
  })
  it('never puts more than 20 parents in one query', async () => {
    const kids = Array.from({ length: 47 }, (_, i) => folder(fid(`k${i}`), ROOT))
    const items = [{ id: ROOT, mimeType: FOLDER }, ...kids, ...kids.flatMap((k) => files(k.id, 1, `f${k.id}`, 3))]
    const { result, fake } = await scan(items, {}, createFakeDrive({ items }))
    expect(result).toMatchObject({ fileCount: 47, totalBytes: 141 })
    const sizes = fake.queries().map((q) => (q.match(/in parents/g) ?? []).length)
    expect(Math.max(...sizes)).toBeLessThanOrEqual(20)
    expect(sizes.filter((n) => n > 1)).toEqual([20, 20, 7])
  })
  it('retries a 429 and still gets the exact total', async () => {
    const fake = createFakeDrive({ items: tree(), serverPage: 2, script: [undefined as never, () => json({}, 429), () => json({}, 503)] })
    const { result, sleeps } = await scan(tree(), {}, fake)
    expect(result).toMatchObject({ fileCount: 8, totalBytes: 2040 })
    expect(sleeps).toEqual([1000, 2000])
  })
  it('sends a resource key for the folder that has one, only for that folder', async () => {
    const keys = new Map([[ROOT, '0-key_1']])
    const { fake } = await scan(tree(), { resourceKeys: keys })
    const header = 'X-Goog-Drive-Resource-Keys'
    expect(fake.log[0].headers[header]).toBe(`${ROOT}/0-key_1`)
    const withKey = fake.log.filter((r) => r.headers[header])
    expect(withKey.length).toBeGreaterThan(0)
    expect(fake.log.filter((r) => r.url.searchParams.get('q')?.includes(fid('a')) && !r.url.searchParams.get('q')?.includes(ROOT)).every((r) => !r.headers[header])).toBe(true)
  })
})

describe('scanFolder is all or nothing', () => {
  const failing = (script: Array<() => Response>) => createFakeDrive({ items: tree(), serverPage: 2, script: [undefined as never, ...script] })
  it('a persistent failure on a later page returns nothing', async () => {
    const fake = createFakeDrive({ items: tree(), serverPage: 2, script: [undefined as never, undefined as never, undefined as never, ...Array.from({ length: 9 }, () => () => json({}, 500))] })
    const { client } = createTestClient(fake)
    await expect(scanFolder(client, ROOT, { now: NOW })).rejects.toBeInstanceOf(DriveHttpError)
  })
  it('an unreachable folder (404 or the bin) is not found', async () => {
    const { client } = createTestClient(createFakeDrive({ items: [] }))
    await expect(scanFolder(client, ROOT)).rejects.toBeInstanceOf(DriveHttpError)
    const trashed = createTestClient(createFakeDrive({ items: [{ id: ROOT, mimeType: FOLDER, trashed: true }] }))
    await expect(scanFolder(trashed.client, ROOT)).rejects.toBeInstanceOf(FolderNotFoundError)
    const file = createTestClient(createFakeDrive({ items: [{ id: ROOT, mimeType: PDF }] }))
    await expect(scanFolder(file.client, ROOT)).rejects.toBeInstanceOf(FolderNotFoundError)
  })
  it('an id that cannot be a real folder (the sample "demo") sends no request', async () => {
    const fake = createFakeDrive({ items: [] })
    const { client } = createTestClient(fake)
    await expect(scanFolder(client, 'demo')).rejects.toBeInstanceOf(FolderNotFoundError)
    await expect(scanFolder(client, "x' or 'a' in parents")).rejects.toBeInstanceOf(FolderNotFoundError)
    expect(fake.log).toHaveLength(0)
  })
  it('incompleteSearch, a repeated page token and malformed pages all fail', async () => {
    const bad: Array<[Response, unknown]> = [
      [json({ files: [], incompleteSearch: true }), IncompleteResultError],
      [json({}), MalformedResponseError],
      [json({ files: 'x' }), MalformedResponseError],
      [json({ files: [{ id: 5, mimeType: PDF }] }), MalformedResponseError],
      [json({ files: [{ id: fid('f'), mimeType: PDF, size: '12abc' }] }), MalformedResponseError],
      [json({ files: [{ id: fid('f'), mimeType: PDF, size: -4 }] }), MalformedResponseError],
      [json({ files: [], nextPageToken: '' }), MalformedResponseError],
      [json({ files: [{ id: 'bad id', mimeType: FOLDER }] }), MalformedResponseError],
    ]
    for (const [res, type] of bad) {
      const fake = createFakeDrive({ items: [{ id: ROOT, mimeType: FOLDER }], script: [undefined as never, () => res] })
      const { client } = createTestClient(fake)
      await expect(scanFolder(client, ROOT, { now: NOW })).rejects.toBeInstanceOf(type as never)
    }
    let n = 0
    const loop = createFakeDrive({ items: [{ id: ROOT, mimeType: FOLDER }], script: [undefined as never, () => json({ files: [], nextPageToken: 'same' }), () => { n++; return json({ files: [], nextPageToken: 'same' }) }] })
    await expect(scanFolder(createTestClient(loop).client, ROOT)).rejects.toBeInstanceOf(MalformedResponseError)
    expect(n).toBe(1)
  })
  it('a token that expires mid-scan fails with the session error', async () => {
    let calls = 0
    const { client } = createTestClient(createFakeDrive({ items: tree(), serverPage: 2 }), { getToken: () => (++calls > 3 ? null : 'tok') })
    await expect(scanFolder(client, ROOT, { now: NOW })).rejects.toBeInstanceOf(AuthExpiredError)
  })
  it('a 401 mid-scan reports the session and fails', async () => {
    let reported = 0
    const fake = failing([() => json({}, 401)])
    const { client } = createTestClient(fake, { onUnauthorized: () => void reported++ })
    await expect(scanFolder(client, ROOT)).rejects.toBeInstanceOf(AuthExpiredError)
    expect(reported).toBe(1)
  })
  it('too many items or requests ends with ScanLimitError', async () => {
    const items = [{ id: ROOT, mimeType: FOLDER }, ...files(ROOT, 10, 'x')]
    await expect(scanFolder(createTestClient(createFakeDrive({ items })).client, ROOT, { limits: { maxItems: 5 } })).rejects.toBeInstanceOf(ScanLimitError)
    await expect(scanFolder(createTestClient(createFakeDrive({ items, serverPage: 1 })).client, ROOT, { limits: { maxRequests: 4 } })).rejects.toBeInstanceOf(ScanLimitError)
  })
  it('cancelling stops the requests', async () => {
    const c = new AbortController()
    const fake = createFakeDrive({ items: tree(), serverPage: 1, script: [undefined as never, undefined as never, () => { c.abort(); return json({ files: [] }) }] })
    const { client } = createTestClient(fake)
    await expect(scanFolder(client, ROOT, { signal: c.signal })).rejects.toBeInstanceOf(DriveAbortError)
    const after = fake.log.length
    await settle(() => fake.log.length)
    expect(fake.log).toHaveLength(after)
    expect(after).toBeLessThan(6)
  })
  it('an already aborted signal sends nothing', async () => {
    const c = new AbortController()
    c.abort()
    const fake = createFakeDrive({ items: tree() })
    await expect(scanFolder(createTestClient(fake).client, ROOT, { signal: c.signal })).rejects.toBeInstanceOf(DriveAbortError)
    expect(fake.log).toHaveLength(0)
  })
})

describe('scanFolder progress', () => {
  it('is throttled by the injected clock and always ends with the final totals', async () => {
    let t = 0
    const seen: number[] = []
    const items = [{ id: ROOT, mimeType: FOLDER }, ...files(ROOT, 10, 'p', 2)]
    await scan(items, { now: () => t, onProgress: (p) => seen.push(p.files) }, createFakeDrive({ items, serverPage: 2 }))
    expect(seen).toEqual([2, 10])
    seen.length = 0
    t = 0
    const tick = () => (t += 300)
    await scan(items, { now: tick, onProgress: (p) => seen.push(p.files) }, createFakeDrive({ items, serverPage: 2 }))
    expect(seen.at(-1)).toBe(10)
    expect(seen.length).toBeGreaterThan(3)
  })
})
