import type { DriveStats } from '../model'
import type { DriveClient } from './client'
import { DriveAbortError, FolderNotFoundError, IncompleteResultError, MalformedResponseError, ScanLimitError } from './errors'
import { childrenQuery, FOLDER_MIME, GOOGLE_NATIVE_PREFIX, isDriveId, MAX_PARENTS_PER_QUERY, SHORTCUT_MIME } from './query'
import { resourceKeyHeaders } from './resourceKeys'

// Counts the files below a folder. All or nothing: stats come back only when every page of every folder arrived
// intact. Any error, abort, repeated page token, malformed page or incompleteSearch throws and returns nothing.
// Requests run one at a time.

export interface ScanProgress {
  files: number
  bytes: number
  foldersPending: number
}

export interface ScanLimits {
  maxItems: number
  maxRequests: number
}

export const DEFAULT_LIMITS: ScanLimits = { maxItems: 200_000, maxRequests: 5_000 }
export const PAGE_SIZE = 1000
export const PROGRESS_INTERVAL_MS = 250

export interface ScanOptions {
  signal?: AbortSignal
  onProgress?: (p: ScanProgress) => void
  now?: () => number
  limits?: Partial<ScanLimits>
  resourceKeys?: ReadonlyMap<string, string>
  batchSize?: number
}

const asRecord = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

export async function scanFolder(client: DriveClient, rootId: string, opts: ScanOptions = {}): Promise<DriveStats> {
  // Ids that cannot be real (the sample project's "demo") never reach Drive.
  if (!isDriveId(rootId)) throw new FolderNotFoundError()
  const now = opts.now ?? Date.now
  const limits = { ...DEFAULT_LIMITS, ...opts.limits }
  const batchSize = Math.max(1, Math.min(opts.batchSize ?? MAX_PARENTS_PER_QUERY, MAX_PARENTS_PER_QUERY))
  const keys = opts.resourceKeys ?? new Map<string, string>()
  const { signal } = opts
  const check = () => {
    if (signal?.aborted) throw new DriveAbortError()
  }

  check()
  const root = asRecord(
    await client.requestJson({
      path: `/files/${rootId}`,
      query: { fields: 'id,mimeType,trashed', supportsAllDrives: true },
      headers: resourceKeyHeaders(keys, [rootId]),
      signal,
    }),
  )
  if (!root || root.mimeType !== FOLDER_MIME || root.trashed === true) throw new FolderNotFoundError()

  const queue: string[] = [rootId]
  const seenFolders = new Set<string>([rootId])
  const seenItems = new Set<string>()
  let files = 0
  let bytes = 0
  let requests = 1
  let lastProgress = Number.NEGATIVE_INFINITY
  const report = (force: boolean) => {
    if (!opts.onProgress) return
    const t = now()
    if (!force && t - lastProgress < PROGRESS_INTERVAL_MS) return
    lastProgress = t
    opts.onProgress({ files, bytes, foldersPending: queue.length })
  }

  while (queue.length > 0) {
    const batch = queue.splice(0, batchSize)
    const q = childrenQuery(batch)
    const tokens = new Set<string>()
    let pageToken: string | undefined
    do {
      check()
      if (++requests > limits.maxRequests) throw new ScanLimitError(limits.maxItems)
      const page = asRecord(
        await client.requestJson({
          path: '/files',
          query: {
            q,
            pageSize: PAGE_SIZE,
            pageToken,
            fields: 'nextPageToken,incompleteSearch,files(id,mimeType,size)',
            supportsAllDrives: true,
            includeItemsFromAllDrives: true,
          },
          headers: resourceKeyHeaders(keys, batch),
          signal,
        }),
      )
      if (!page || !Array.isArray(page.files)) throw new MalformedResponseError('no file list')
      if (page.incompleteSearch === true) throw new IncompleteResultError()
      for (const raw of page.files) {
        const f = asRecord(raw)
        if (!f || typeof f.id !== 'string' || !f.id || typeof f.mimeType !== 'string') throw new MalformedResponseError('bad item')
        if (seenItems.has(f.id)) continue
        seenItems.add(f.id)
        if (seenItems.size > limits.maxItems) throw new ScanLimitError(limits.maxItems)
        if (f.mimeType === FOLDER_MIME) {
          if (!isDriveId(f.id)) throw new MalformedResponseError('bad folder id')
          if (!seenFolders.has(f.id)) {
            seenFolders.add(f.id)
            queue.push(f.id)
          }
        } else if (f.mimeType === SHORTCUT_MIME) {
          // Neither followed nor counted: this is what prevents cycles and double counting.
        } else {
          let size = 0
          if (!f.mimeType.startsWith(GOOGLE_NATIVE_PREFIX) && f.size !== undefined) {
            size = typeof f.size === 'string' && /^\d+$/.test(f.size) ? Number(f.size) : Number.NaN
            if (!Number.isSafeInteger(size)) throw new MalformedResponseError('bad size')
          }
          files++
          bytes += size
          if (!Number.isSafeInteger(bytes)) throw new MalformedResponseError('size overflow')
        }
      }
      const next = page.nextPageToken
      if (next !== undefined && (typeof next !== 'string' || !next)) throw new MalformedResponseError('bad page token')
      if (typeof next === 'string') {
        if (tokens.has(next)) throw new MalformedResponseError('repeated page token')
        tokens.add(next)
      }
      pageToken = next as string | undefined
      report(false)
    } while (pageToken !== undefined)
  }
  check()
  report(true)
  return { fileCount: files, totalBytes: bytes, checkedAt: new Date(now()).toISOString() }
}
