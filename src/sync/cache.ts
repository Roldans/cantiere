import type { Project } from '../model'
import { normalizeProjects, PROJECTS_KEY } from '../storage'

// This device's copy of one account's projects, and the projects from before they were kept in Drive.
// Nothing here throws: without browser storage the app still works against Drive.

export interface CacheEntry {
  projects: Project[]
  editedAt: number
  /** Holds edits that Drive does not have yet. */
  dirty: boolean
  /** The Drive version this copy comes from; null when there was none. */
  seen: string | null
}

export interface SyncCache {
  read(): CacheEntry | null
  write(entry: CacheEntry): void
  /** Projects saved in this browser before they were kept in Drive, and not yet added to anyone's. */
  legacy(): Project[]
  legacyDone(): void
}

export const cacheKey = (account: string) => `cantiere.cache.v1.${account}`
export const LEGACY_DONE_KEY = 'cantiere.legacy.imported.v1'

export function createCache(store: Pick<Storage, 'getItem' | 'setItem'> | null, account: string): SyncCache {
  const get = (key: string): unknown => {
    try {
      return JSON.parse(store?.getItem(key) ?? 'null')
    } catch {
      return null
    }
  }
  const set = (key: string, value: string) => {
    try {
      store?.setItem(key, value)
    } catch {
      // Unavailable or full: Drive still gets the change.
    }
  }
  return {
    read() {
      const e = get(cacheKey(account)) as Partial<Record<keyof CacheEntry, unknown>> | null
      if (!e || typeof e !== 'object' || !Array.isArray(e.projects)) return null
      return {
        projects: normalizeProjects(e.projects),
        editedAt: typeof e.editedAt === 'number' && Number.isFinite(e.editedAt) ? e.editedAt : 0,
        dirty: e.dirty === true,
        seen: typeof e.seen === 'string' ? e.seen : null,
      }
    },
    write: (entry) => set(cacheKey(account), JSON.stringify(entry)),
    legacy: () => (get(LEGACY_DONE_KEY) === true ? [] : normalizeProjects(get(PROJECTS_KEY))),
    legacyDone: () => set(LEGACY_DONE_KEY, 'true'),
  }
}
