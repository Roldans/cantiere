import { describe, expect, it } from 'vitest'
import { AuthExpiredError, DriveHttpError, DriveNetworkError } from './errors'
import { EMPTY_FEED, feedError, feedFailed, feedFor, feedLoaded, feedLoading, type FeedState } from './folderFeed'
import type { FolderPage, PickerEntry } from './service'

const entry = (id: string, shortcut = false): PickerEntry => ({ id, name: id, shortcut })
const page = (ids: string[], extra: Partial<FolderPage> = {}): FolderPage => ({ entries: ids.map((id) => entry(id)), incomplete: false, ...extra })
const start: FeedState = { ...EMPTY_FEED, key: null }
const ids = (f: { entries: PickerEntry[] }) => f.entries.map((e) => e.id)

describe('folder feed', () => {
  it('a folder that fails to load never shows the folders of the one before it', () => {
    const a = feedLoaded(start, 'browse:a', undefined, page(['a1', 'a2'], { nextPageToken: 'tok-a', incomplete: true }))
    const b = feedFailed(a, 'browse:b', new DriveNetworkError())
    expect(b).toEqual({ ...EMPTY_FEED, key: 'browse:b', error: 'load' })
    expect(b.next).toBeUndefined()
  })
  it('the incomplete notice does not follow the user to another folder or search', () => {
    const a = feedLoaded(start, 'search:a', undefined, page(['a1'], { incomplete: true }))
    expect(a.incomplete).toBe(true)
    expect(feedLoaded(a, 'search:b', undefined, page(['b1'])).incomplete).toBe(false)
    expect(feedLoaded(a, 'search:a', undefined, page(['a1'])).incomplete).toBe(false)
  })
  it('later pages add new entries only, and keep the incomplete notice', () => {
    const one = feedLoaded(start, 'k', undefined, page(['a', 'b'], { nextPageToken: 't', incomplete: true }))
    const two = feedLoaded(feedLoading(one, 'k', 't'), 'k', 't', { entries: [entry('b'), entry('b', true), entry('c')], incomplete: false })
    expect(two.entries).toEqual([entry('a'), entry('b'), entry('b', true), entry('c')])
    expect(two).toMatchObject({ incomplete: true, loading: false, error: null })
    expect(two.next).toBeUndefined()
  })
  it('a failed later page keeps what is already listed, and retrying it does too', () => {
    const one = feedLoaded(start, 'k', undefined, page(['a'], { nextPageToken: 't' }))
    const failed = feedFailed(feedLoading(one, 'k', 't'), 'k', new AuthExpiredError())
    expect(ids(failed)).toEqual(['a'])
    expect(failed.error).toBe('auth')
    expect(feedLoading(failed, 'k', 't')).toMatchObject({ loading: true, error: null, next: 't' })
    expect(ids(feedLoading(failed, 'k', 't'))).toEqual(['a'])
    expect(feedLoading(failed, 'k', undefined)).toEqual({ ...EMPTY_FEED, key: 'k', loading: true })
  })
  it('reads as loading until the current key has an answer, and as empty without a key', () => {
    const a = feedLoaded(start, 'browse:a', undefined, page(['a1']))
    expect(feedFor(a, 'browse:a')).toBe(a)
    expect(feedFor(a, 'browse:b')).toEqual({ ...EMPTY_FEED, loading: true })
    expect(feedFor(a, null)).toEqual(EMPTY_FEED)
  })
  it('names the failures the user can act on', () => {
    expect(feedError(new AuthExpiredError())).toBe('auth')
    expect(feedError(new DriveHttpError(429, '', 'rate'))).toBe('rate')
    expect(feedError(new DriveHttpError(404, '', 'notFound'))).toBe('load')
  })
})
