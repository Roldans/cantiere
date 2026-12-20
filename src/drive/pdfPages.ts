import type { DriveClient } from './client'
import { DriveAbortError, DriveHttpError, MalformedResponseError } from './errors'
import { isDriveId } from './query'

// Page counts of the PDFs in Drive. Reads only the parts of a file that say how many pages it has, keeps none of
// its content, and remembers the count per file and checksum, so an unchanged file is never read twice.

export interface PdfFile {
  id: string
  name?: string
  size: number
  /** Changes with the content. Without it the count is not remembered. */
  md5?: string
}

/** Bytes [begin, end) of one file. */
export type ReadRange = (begin: number, end: number) => Promise<Uint8Array>
/** The number of pages, or null when the file cannot be opened (damaged, or it needs a password). */
export type CountPdf = (size: number, read: ReadRange, signal: AbortSignal) => Promise<number | null>

export interface PageSource {
  count(file: PdfFile, signal: AbortSignal): Promise<number | null>
  /** Saves what was counted so far. Called after every scan, also a stopped one: the next scan starts from there. */
  flush(): void
}

export const pagesKey = (account: string) => `cantiere.pages.v1.${account}`
/** Oldest counts go first, so the browser storage the projects need is never used up by this. */
export const MAX_REMEMBERED = 5_000
const MIN_TIMEOUT_MS = 30_000
/** A large piece on a slow phone connection needs longer than an ordinary request: at least 50 KB per second. */
const SLOWEST_BYTES_PER_MS = 50

type Known = Map<string, [md5: string, pages: number]>
type Store = Pick<Storage, 'getItem' | 'setItem'>

function readKnown(store: Store | null, key: string): Known {
  const known: Known = new Map()
  try {
    const raw: unknown = JSON.parse(store?.getItem(key) ?? '[]')
    if (!Array.isArray(raw)) return known
    for (const e of raw) {
      if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string' && Number.isSafeInteger(e[2]) && e[2] > 0) known.set(e[0], [e[1], e[2]])
    }
  } catch {
    // Unreadable or no storage: everything is counted again.
  }
  return known
}

export function createPageSource(client: DriveClient, countPdf: CountPdf, store: Store | null, account: string): PageSource {
  const key = pagesKey(account)
  let known: Known | null = null
  let changed = false

  const reader = (id: string, signal: AbortSignal): ReadRange => async (begin, end) => {
    const bytes = await client.requestBytes({
      path: `/files/${id}`,
      query: { alt: 'media', supportsAllDrives: true },
      headers: { Range: `bytes=${begin}-${end - 1}` },
      timeoutMs: Math.max(MIN_TIMEOUT_MS, Math.ceil((end - begin) / SLOWEST_BYTES_PER_MS)),
      signal,
    })
    if (bytes.length === end - begin) return bytes
    // The whole file came back instead of the part.
    if (bytes.length >= end) return bytes.slice(begin, end)
    throw new MalformedResponseError('short file content')
  }

  return {
    async count(file, signal) {
      known ??= readKnown(store, key)
      const hit = known.get(file.id)
      if (hit && file.md5 && hit[0] === file.md5) return hit[1]
      if (!isDriveId(file.id) || file.size <= 0) return null
      let pages: number | null
      try {
        pages = await countPdf(file.size, reader(file.id, signal), signal)
      } catch (e) {
        if (signal.aborted) throw new DriveAbortError()
        // This one file may not be downloaded, or is gone since it was listed. Anything else stops the scan.
        if (e instanceof DriveHttpError && (e.kind === 'forbidden' || e.kind === 'notFound')) return null
        throw e
      }
      if (pages !== null && file.md5) {
        known.delete(file.id)
        known.set(file.id, [file.md5, pages])
        changed = true
      }
      return pages
    },
    flush() {
      if (!known || !changed) return
      changed = false
      try {
        store?.setItem(key, JSON.stringify([...known].slice(-MAX_REMEMBERED).map(([id, [md5, pages]]) => [id, md5, pages])))
      } catch {
        // Unavailable or full: the files are counted again next time.
      }
    },
  }
}
