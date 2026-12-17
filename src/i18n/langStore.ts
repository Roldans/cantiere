import { normalizeProjects, PROJECTS_KEY } from '../storage'
import { DEFAULT_LANG, isLang, type Lang } from './index'

// Remembers the chosen language on this device. Nothing here ever throws.

export const LANG_KEY = 'cantiere.lang.v1'

export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>

const defaultStore = (): KeyValueStore | null => {
  try {
    return localStorage
  } catch {
    return null
  }
}

export function writeLang(lang: Lang, store: KeyValueStore | null = defaultStore()): void {
  try {
    store?.setItem(LANG_KEY, lang)
  } catch {
    // Storage unavailable or full: the choice still holds for this session.
  }
}

/** True when this device already holds at least one saved project (an existing, Italian-speaking user). */
function hasSavedProjects(store: KeyValueStore): boolean {
  try {
    const raw = store.getItem(PROJECTS_KEY)
    return raw ? normalizeProjects(JSON.parse(raw)).length > 0 : false
  } catch {
    return false
  }
}

/**
 * The language to start in, persisted so it never changes behind the user's back.
 * A stored valid choice wins. Otherwise (missing or invalid): Italian when saved projects already exist
 * (they predate the selector), English for everybody else. No browser-language detection.
 * Call it before the first render and before anything writes projects.
 */
export function resolveLang(store: KeyValueStore | null = defaultStore()): Lang {
  if (!store) return DEFAULT_LANG
  try {
    const stored = store.getItem(LANG_KEY)
    if (isLang(stored)) return stored
  } catch {
    return DEFAULT_LANG
  }
  const lang: Lang = hasSavedProjects(store) ? 'it' : DEFAULT_LANG
  writeLang(lang, store)
  return lang
}
