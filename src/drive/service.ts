import type { DriveStats } from '../model'
import type { DriveClient } from './client'
import { FolderNotFoundError, FolderRejectedError, MalformedResponseError } from './errors'
import { browseQuery, folderSearchQuery, FOLDER_MIME, isDriveId, MY_DRIVE_ROOT, SHORTCUT_MIME } from './query'
import type { PageSource } from './pdfPages'
import { resourceKeyHeaders } from './resourceKeys'
import { scanFolder, type ScanProgress } from './scan'

// What the screens need from Drive: verify a folder, list or search folders, scan one. Built on the generic client.

export interface FolderRef {
  id: string
  name: string
}

export interface PickerEntry extends FolderRef {
  /** The entry was a shortcut; id is the folder it points to. */
  shortcut: boolean
}

export interface FolderPage {
  entries: PickerEntry[]
  nextPageToken?: string
  /** Drive said some results may be missing. */
  incomplete: boolean
}

export interface DriveService {
  /** Resource keys from pasted links. Held for the life of the page only. */
  readonly resourceKeys: Map<string, string>
  /** Checks that the id is a folder in the bin-free part of Drive; a shortcut to a folder is followed one hop. */
  getFolder(id: string, signal?: AbortSignal): Promise<FolderRef>
  listFolders(parentId: string, opts?: { pageToken?: string; signal?: AbortSignal }): Promise<FolderPage>
  searchFolders(text: string, opts?: { pageToken?: string; signal?: AbortSignal }): Promise<FolderPage>
  /** With `pages`, the pages of the PDFs are counted too. */
  scan(folderId: string, opts?: { pages?: boolean; signal?: AbortSignal; onProgress?: (p: ScanProgress) => void }): Promise<DriveStats>
}

const asRecord = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const SAFE_KEY = /^[A-Za-z0-9_-]{1,64}$/

export function createDriveService(client: DriveClient, deps: { now?: () => number; pages?: PageSource } = {}): DriveService {
  const resourceKeys = new Map<string, string>()
  const remember = (id: string, key: unknown) => {
    if (typeof key === 'string' && SAFE_KEY.test(key)) resourceKeys.set(id, key)
  }
  const nameOf = (v: unknown) => (typeof v === 'string' && v.trim() ? v : '')

  async function fetchItem(id: string, signal?: AbortSignal) {
    if (!isDriveId(id)) throw new FolderNotFoundError()
    const item = asRecord(
      await client.requestJson({
        path: `/files/${id}`,
        query: { fields: 'id,name,mimeType,trashed,resourceKey,shortcutDetails(targetId,targetMimeType,targetResourceKey)', supportsAllDrives: true },
        headers: resourceKeyHeaders(resourceKeys, [id]),
        signal,
      }),
    )
    if (!item || typeof item.mimeType !== 'string') throw new MalformedResponseError('bad item')
    return item
  }

  async function getFolder(id: string, signal?: AbortSignal): Promise<FolderRef> {
    let item = await fetchItem(id, signal)
    if (item.mimeType === SHORTCUT_MIME) {
      const d = asRecord(item.shortcutDetails)
      if (d?.targetMimeType !== FOLDER_MIME || !isDriveId(d.targetId)) throw new FolderRejectedError('notFolder')
      remember(d.targetId, d.targetResourceKey)
      item = await fetchItem(d.targetId, signal)
    }
    if (item.mimeType !== FOLDER_MIME) throw new FolderRejectedError('notFolder')
    if (item.trashed === true) throw new FolderRejectedError('trashed')
    if (typeof item.id !== 'string' || !isDriveId(item.id)) throw new MalformedResponseError('bad folder id')
    return { id: item.id, name: nameOf(item.name) }
  }

  async function listPage(q: string, pageSize: number, opts: { pageToken?: string; signal?: AbortSignal } = {}): Promise<FolderPage> {
    const page = asRecord(
      await client.requestJson({
        path: '/files',
        query: {
          q,
          pageSize,
          pageToken: opts.pageToken,
          orderBy: 'name',
          fields: 'nextPageToken,incompleteSearch,files(id,name,mimeType,shortcutDetails(targetId,targetMimeType,targetResourceKey))',
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
        },
        signal: opts.signal,
      }),
    )
    if (!page || !Array.isArray(page.files)) throw new MalformedResponseError('no file list')
    const entries: PickerEntry[] = []
    for (const raw of page.files) {
      const f = asRecord(raw)
      if (!f || typeof f.id !== 'string') continue
      if (f.mimeType === FOLDER_MIME && isDriveId(f.id)) entries.push({ id: f.id, name: nameOf(f.name), shortcut: false })
      else if (f.mimeType === SHORTCUT_MIME) {
        const d = asRecord(f.shortcutDetails)
        if (d?.targetMimeType === FOLDER_MIME && isDriveId(d.targetId)) {
          remember(d.targetId, d.targetResourceKey)
          entries.push({ id: d.targetId, name: nameOf(f.name), shortcut: true })
        }
      }
    }
    const next = typeof page.nextPageToken === 'string' && page.nextPageToken ? page.nextPageToken : undefined
    return { entries, nextPageToken: next, incomplete: page.incompleteSearch === true }
  }

  return {
    resourceKeys,
    getFolder,
    listFolders: (parentId, opts) => listPage(browseQuery(parentId === MY_DRIVE_ROOT ? MY_DRIVE_ROOT : parentId), 100, opts),
    searchFolders: (text, opts) => listPage(folderSearchQuery(text), 25, opts),
    scan: (folderId, opts = {}) => scanFolder(client, folderId, { ...opts, pages: opts.pages ? deps.pages : undefined, now: deps.now, resourceKeys }),
  }
}
