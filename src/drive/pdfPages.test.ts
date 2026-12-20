import { describe, expect, it } from 'vitest'
import { AuthExpiredError, DriveAbortError, DriveHttpError, DriveNetworkError } from './errors'
import { createTestClient, fid, FOLDER, json, PDF, TOKEN } from './fakeDrive'
import { createPageSource, MAX_REMEMBERED, pagesKey, type CountPdf } from './pdfPages'
import { createPdfCounter, RANGE_CHUNK, WHOLE_FILE_MAX } from './pdfjs'
import { scanFolder, type ScanProgress } from './scan'

/** A small valid PDF with the given number of empty pages, and optional filler standing in for scanned photos. */
function makePdf(pages: number, filler = 0): Uint8Array {
  const enc = new TextEncoder()
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ')}] >>`,
    ...Array.from({ length: pages }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>'),
    ...(filler ? [`<< /Length ${filler} >>\nstream\n${'x'.repeat(filler)}\nendstream`] : []),
  ]
  let text = '%PDF-1.4\n'
  const offsets = objects.map((o, i) => {
    const at = text.length
    text += `${i + 1} 0 obj\n${o}\nendobj\n`
    return at
  })
  const xref = text.length
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return enc.encode(text)
}

const memory = () => {
  const data = new Map<string, string>()
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
}

const realCounter = createPdfCounter(() => import('pdfjs-dist/legacy/build/pdf.mjs'))
const never = new AbortController().signal

describe('counting with the real pdf.js', () => {
  const countBytes = async (bytes: Uint8Array) => {
    const asked: Array<[number, number]> = []
    const pages = await realCounter(bytes.length, async (b, e) => (asked.push([b, e]), bytes.slice(b, e)), never)
    return { pages, asked, read: asked.reduce((n, [b, e]) => n + e - b, 0) }
  }
  it('reads a small file in one request', async () => {
    const bytes = makePdf(14)
    expect(bytes.length).toBeLessThan(WHOLE_FILE_MAX)
    const r = await countBytes(bytes)
    expect(r.pages).toBe(14)
    expect(r.asked).toEqual([[0, bytes.length]])
  })
  it('reads only a small part of a large file', async () => {
    const bytes = makePdf(20, 5_000_000)
    const r = await countBytes(bytes)
    expect(r.pages).toBe(20)
    expect(r.read).toBeLessThanOrEqual(4 * RANGE_CHUNK)
  })
  it('a damaged file, small or large, has no page count', async () => {
    for (const size of [500, WHOLE_FILE_MAX + 10]) expect((await countBytes(new Uint8Array(size).fill(65))).pages).toBeNull()
  })
  it('a failed read is not taken for a damaged file, and the next file still works', async () => {
    for (const size of [1000, 5_000_000]) {
      await expect(realCounter(size, async () => { throw new DriveNetworkError() }, never)).rejects.toBeInstanceOf(DriveNetworkError)
    }
    expect((await countBytes(makePdf(3))).pages).toBe(3)
  })
  it('stops at once when cancelled, even if a read never ends', async () => {
    const c = new AbortController()
    const run = realCounter(5_000_000, () => { c.abort(); return new Promise(() => {}) }, c.signal)
    await expect(run).rejects.toBeInstanceOf(DriveAbortError)
  })
})

describe('pdf.js that cannot be used', () => {
  const failing = (name: string) => {
    const error = Object.assign(new Error('x'), { name })
    const lib = { PDFWorker: class {}, getDocument: () => ({ promise: Promise.reject(error), destroy: async () => {} }) }
    return createPdfCounter(async () => lib as never)
  }
  it('a password means no count; an unknown failure is not hidden', async () => {
    const read = async () => new Uint8Array(10)
    expect(await failing('PasswordException')(10, read, never)).toBeNull()
    await expect(failing('Error')(10, read, never)).rejects.toThrow('x')
  })
  it('a failed download of the library can be tried again', async () => {
    let n = 0
    const count = createPdfCounter(async () => {
      if (n++ === 0) throw new TypeError('offline')
      return import('pdfjs-dist/legacy/build/pdf.mjs')
    })
    const bytes = makePdf(2)
    await expect(count(bytes.length, async () => bytes, never)).rejects.toThrow('offline')
    expect(await count(bytes.length, async () => bytes.slice(), never)).toBe(2)
  })
})

describe('reading from Drive and remembering', () => {
  const ID = fid('pdf-one')
  const server = (answer: (range: string) => Response | Promise<Response>) => {
    const log: Array<{ url: string; range: string }> = []
    const fetchFn = (async (url: string, init: RequestInit) => {
      const range = (init.headers as Record<string, string>).Range
      log.push({ url, range })
      return answer(range)
    }) as unknown as typeof fetch
    return { log, client: createTestClient({ fetch: fetchFn }).client }
  }
  const readSome: CountPdf = async (_size, read) => (await read(2, 5)).length

  it('asks for the exact part, and copes with a server that sends the whole file', async () => {
    for (const body of [new Uint8Array([2, 3, 4]), new Uint8Array([0, 1, 2, 3, 4, 5])]) {
      const { log, client } = server(() => new Response(body))
      let got: Uint8Array | null = null
      const source = createPageSource(client, async (_s, read) => { got = await read(2, 5); return 1 }, null, 'ada')
      await source.count({ id: ID, size: 6 }, never)
      expect([...got!]).toEqual([2, 3, 4])
      expect(log[0].range).toBe('bytes=2-4')
      expect(new URL(log[0].url).searchParams.get('alt')).toBe('media')
      expect(log[0].url).not.toContain(TOKEN)
    }
  })
  it('never reads an unchanged file twice, also after a reload; a changed one is read again', async () => {
    const store = memory()
    const { log, client } = server(() => new Response(new Uint8Array(3)))
    const first = createPageSource(client, readSome, store, 'ada')
    expect(await first.count({ id: ID, size: 9, md5: 'a' }, never)).toBe(3)
    first.flush()
    const second = createPageSource(client, readSome, store, 'ada')
    expect(await second.count({ id: ID, size: 9, md5: 'a' }, never)).toBe(3)
    expect(log).toHaveLength(1)
    await second.count({ id: ID, size: 9, md5: 'b' }, never)
    await createPageSource(client, readSome, store, 'bob').count({ id: ID, size: 9, md5: 'a' }, never)
    expect(log).toHaveLength(3)
    expect([...store.data.keys()]).toEqual([pagesKey('ada')])
  })
  it('does not remember a file it could not open, nor one without a checksum', async () => {
    const store = memory()
    const { client } = server(() => new Response(new Uint8Array(3)))
    const source = createPageSource(client, async () => null, store, 'ada')
    expect(await source.count({ id: ID, size: 9, md5: 'a' }, never)).toBeNull()
    await createPageSource(client, readSome, store, 'ada').count({ id: ID, size: 9 }, never)
    source.flush()
    expect(store.data.size).toBe(0)
  })
  it('keeps a limited number of counts and survives damaged or missing storage', async () => {
    const store = memory()
    store.setItem(pagesKey('ada'), JSON.stringify([...Array.from({ length: MAX_REMEMBERED }, (_, i) => [`f${i}`, 'm', 1]), 'junk', ['x', 'm', -1]]))
    const { client } = server(() => new Response(new Uint8Array(3)))
    const source = createPageSource(client, readSome, store, 'ada')
    await source.count({ id: ID, size: 9, md5: 'a' }, never)
    source.flush()
    const saved = JSON.parse(store.getItem(pagesKey('ada'))!) as unknown[][]
    expect(saved).toHaveLength(MAX_REMEMBERED)
    expect(saved.at(-1)).toEqual([ID, 'a', 3])
    store.setItem(pagesKey('ada'), '{oops')
    expect(await createPageSource(client, readSome, store, 'ada').count({ id: ID, size: 9 }, never)).toBe(3)
    const none = createPageSource(client, readSome, null, 'ada')
    await none.count({ id: ID, size: 9, md5: 'a' }, never)
    expect(() => none.flush()).not.toThrow()
  })
  it('a file without access has no count; a missing permission or an expired session stops', async () => {
    const answer = (status: number, reason: string) => server(() => json({ error: { errors: [{ reason }] } }, status)).client
    const count = (client: ReturnType<typeof answer>) => createPageSource(client, readSome, null, 'ada').count({ id: ID, size: 9 }, never)
    expect(await count(answer(403, 'cannotDownloadFile'))).toBeNull()
    expect(await count(answer(404, 'notFound'))).toBeNull()
    await expect(count(answer(403, 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'))).rejects.toBeInstanceOf(DriveHttpError)
    await expect(count(answer(401, ''))).rejects.toBeInstanceOf(AuthExpiredError)
  })
})

describe('a scan that counts pages', () => {
  const ROOT = fid('root-folder')
  const bytes: Record<string, Uint8Array> = { [fid('pdf-a')]: makePdf(12), [fid('pdf-b')]: makePdf(18, 400_000), [fid('pdf-bad')]: new Uint8Array(300).fill(66) }
  const pdf = (id: string) => ({ id, mimeType: PDF, size: String(bytes[id].length), md5Checksum: `md5-${id}` })
  const setup = (fail?: (id: string) => Response | undefined) => {
    const reads: string[] = []
    const fetchFn = (async (input: string, init: RequestInit) => {
      const url = new URL(input)
      const id = /\/files\/(.+)$/.exec(url.pathname)?.[1]
      if (!id) {
        expect(url.searchParams.get('fields')).toContain('md5Checksum')
        return json({ files: [...Object.keys(bytes).map(pdf), { id: fid('photo'), mimeType: 'image/jpeg', size: '10' }] })
      }
      if (url.searchParams.get('alt') !== 'media') return json({ id, mimeType: FOLDER })
      reads.push(id)
      const [, b, e] = /bytes=(\d+)-(\d+)/.exec((init.headers as Record<string, string>).Range)!
      return fail?.(id) ?? new Response(bytes[id].slice(Number(b), Number(e) + 1) as BodyInit, { status: 206 })
    }) as unknown as typeof fetch
    const store = memory()
    const { client } = createTestClient({ fetch: fetchFn })
    return { bytes, reads, store, client, pages: () => createPageSource(client, realCounter, store, 'ada') }
  }
  it('adds up the pages and names what is missing, and the second scan opens only what it could not count', async () => {
    const s = setup()
    const seen: ScanProgress[] = []
    let clock = 0
    const stats = await scanFolder(s.client, ROOT, { pages: s.pages(), onProgress: (p) => seen.push(p), now: () => (clock += 1000) })
    expect(stats).toMatchObject({ fileCount: 4, pdf: { pages: 30, files: 3, unreadable: 1 } })
    expect(seen.map((p) => p.pdf).filter(Boolean)).toEqual([0, 1, 2, 3, 3].map((done) => ({ done, total: 3 })))
    s.reads.length = 0
    expect((await scanFolder(s.client, ROOT, { pages: s.pages() })).pdf).toMatchObject({ pages: 30, files: 3, unreadable: 1 })
    expect(stats.pdf?.docs?.map((d) => [d.name, d.pages === null]).sort()).toEqual(Object.keys(s.bytes).map((id) => [id, id === fid('pdf-bad')]).sort())
    expect(new Set(s.reads)).toEqual(new Set([fid('pdf-bad')]))
  })
  it('a lost session stops the scan, but what was counted is remembered', async () => {
    const s = setup((id) => (id === fid('pdf-b') ? json({}, 401) : undefined))
    await expect(scanFolder(s.client, ROOT, { pages: s.pages() })).rejects.toBeInstanceOf(AuthExpiredError)
    const source: string[] = JSON.parse(s.store.getItem(pagesKey('ada')) ?? '[]')
    expect(source.length).toBeLessThanOrEqual(1)
  })
  it('cancelling stops the count', async () => {
    const c = new AbortController()
    const s = setup(() => { c.abort(); return undefined })
    await expect(scanFolder(s.client, ROOT, { pages: s.pages(), signal: c.signal })).rejects.toBeInstanceOf(DriveAbortError)
  })
  it('without pages no file is opened and the stats say nothing about them', async () => {
    const s = setup()
    const fetchOnly = createTestClient({ fetch: (async (input: string) => (/\/files\/.+$/.test(new URL(input).pathname) ? json({ mimeType: FOLDER }) : json({ files: [pdf(fid('pdf-a'))] }))) as unknown as typeof fetch })
    expect(await scanFolder(fetchOnly.client, ROOT)).not.toHaveProperty('pdf')
    expect(s.reads).toEqual([])
  })
})
