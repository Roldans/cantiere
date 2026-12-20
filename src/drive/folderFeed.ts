import { failureKind } from './errors'
import type { FolderPage, PickerEntry } from './service'

// The pages of folders the picker shows for one key (a folder being browsed, or a search). No React and no Drive
// in it. The rule that matters: nothing that belongs to one key is ever shown under another, not even when the
// new key fails to load, because the user could then link the wrong folder.

export type FeedError = 'load' | 'auth' | 'rate'

export interface Feed {
  entries: PickerEntry[]
  next?: string
  incomplete: boolean
  loading: boolean
  error: FeedError | null
}

export interface FeedState extends Feed {
  key: string | null
}

export const EMPTY_FEED: Feed = { entries: [], incomplete: false, loading: false, error: null }

export const feedError = (e: unknown): FeedError => {
  const kind = failureKind(e)
  return kind === 'auth' || kind === 'rate' ? kind : 'load'
}

/** What is already known for this key; nothing when the state belongs to another one. */
const own = (state: FeedState, key: string): FeedState => (state.key === key ? state : { ...EMPTY_FEED, key })

/** Show more and Try again: with a page token the pages so far stay, without one the list starts over. */
export function feedLoading(state: FeedState, key: string, pageToken: string | undefined): FeedState {
  return pageToken ? { ...own(state, key), loading: true, error: null } : { ...EMPTY_FEED, key, loading: true }
}

/** A first page replaces the list; a later one adds the entries not listed yet. */
export function feedLoaded(state: FeedState, key: string, pageToken: string | undefined, page: FolderPage): FeedState {
  const before = pageToken ? own(state, key) : EMPTY_FEED
  const added = page.entries.filter((n) => !before.entries.some((o) => o.id === n.id && o.shortcut === n.shortcut))
  return {
    key,
    entries: [...before.entries, ...added],
    next: page.nextPageToken,
    incomplete: before.incomplete || page.incomplete,
    loading: false,
    error: null,
  }
}

export function feedFailed(state: FeedState, key: string, e: unknown): FeedState {
  return { ...own(state, key), loading: false, error: feedError(e) }
}

/** What to show for the current key: until its first answer arrives it reads as loading, never as the previous key's pages. */
export function feedFor(state: FeedState, key: string | null): Feed {
  if (key === null) return EMPTY_FEED
  return state.key === key ? state : { ...EMPTY_FEED, loading: true }
}
