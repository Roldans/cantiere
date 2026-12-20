import { describe, expect, it } from 'vitest'
import { decideSave } from '../duration'
import { DEFAULT_SETTINGS, type DriveStats, type Task } from '../model'
import { initialLinkState, linkReducer, type LinkEvent, type LinkState } from './linkDraft'

const stats = (files = 3, checkedAt = '2027-03-01T10:00:00.000Z'): DriveStats => ({ fileCount: files, totalBytes: files * 1000, checkedAt })
const base = (extra: Partial<Task> = {}): Task => ({ id: 't', name: 'Wall', start: '2027-03-01', end: '2027-03-05', progress: 0, dependsOn: [], fixedDates: true, ...extra })
const A = { id: 'folder-aaaaaaaa', name: 'A' }
const B = { id: 'folder-bbbbbbbb', name: 'B' }
const C = { id: 'folder-cccccccc', name: 'C' }

const run = (state: LinkState, ...events: LinkEvent[]) => events.reduce(linkReducer, state)
const pick = (run: number, folder = A, at = 0): LinkEvent => ({ type: 'pick', run, at, folder })
const scanned = (run: number, s = stats()): LinkEvent => ({ type: 'scanned', run, stats: s })
const failed = (run: number, kind: 'network' | 'tooBig' | 'cancelled' = 'network'): LinkEvent => ({ type: 'failed', run, kind, limit: 0 })

describe('first link', () => {
  it('success: linked, scanned, and the task follows the folder (not fixed)', () => {
    const s = run(initialLinkState(base()), pick(1), scanned(1))
    expect(s.draft).toMatchObject({ driveFolderId: A.id, driveFolderName: 'A', driveStats: stats(), fixedDates: false })
    expect(s.draft.start).toBe('2027-03-01')
    expect(s.scan).toEqual({ phase: 'idle' })
  })
  it('failure: linked without data, dates and mode untouched, the failure is on show', () => {
    const s = run(initialLinkState(base()), pick(1), failed(1))
    expect(s.draft).toMatchObject({ driveFolderId: A.id, fixedDates: true, start: '2027-03-01', end: '2027-03-05' })
    expect(s.draft.driveStats).toBeUndefined()
    expect(s.scan).toEqual({ phase: 'failed', kind: 'network', limit: 0 })
  })
  it('a rescan after a first failure then links it for real', () => {
    const s = run(initialLinkState(base()), pick(1), failed(1), { type: 'rescan', run: 2, at: 0 }, scanned(2))
    expect(s.draft).toMatchObject({ driveStats: stats(), fixedDates: false })
  })
  it('an empty folder is a valid scan with zero files', () => {
    const s = run(initialLinkState(base()), pick(1), scanned(1, stats(0)))
    expect(s.draft.driveStats?.fileCount).toBe(0)
    expect(s.scan.phase).toBe('idle')
  })
})

describe('changing the folder', () => {
  const fixedWithA = () => initialLinkState(base({ driveFolderId: A.id, driveFolderName: 'A', driveStats: stats(), fixedDates: true }))
  const autoWithA = () => initialLinkState(base({ driveFolderId: A.id, driveFolderName: 'A', driveStats: stats(), fixedDates: false }))

  it('a fixed task that changes folder drops the old data at once and keeps its dates', () => {
    const s = run(fixedWithA(), pick(1, B))
    expect(s.draft).toMatchObject({ driveFolderId: B.id, driveFolderName: 'B', start: '2027-03-01', end: '2027-03-05', fixedDates: true })
    expect(s.draft.driveStats).toBeUndefined()
    expect(s.scan.phase).toBe('running')
  })
  it('fixed task, new folder fails, then a rescan works: it stays fixed', () => {
    const afterFail = run(fixedWithA(), pick(1, B), failed(1))
    expect(afterFail.draft.driveStats).toBeUndefined()
    expect(afterFail.draft.fixedDates).toBe(true)
    const done = run(afterFail, { type: 'rescan', run: 2, at: 0 }, scanned(2, stats(9)))
    expect(done.draft).toMatchObject({ driveFolderId: B.id, driveStats: stats(9), fixedDates: true })
  })
  it('an automatic task that changes folder and succeeds stays automatic', () => {
    const s = run(autoWithA(), pick(1, B), scanned(1))
    expect(s.draft.fixedDates).toBe(false)
  })
  it('A to B to C: a failed B does not forget that A was fixed', () => {
    const s = run(fixedWithA(), pick(1, B), failed(1), pick(2, C), scanned(2, stats(7)))
    expect(s.draft).toMatchObject({ driveFolderId: C.id, driveFolderName: 'C', driveStats: stats(7), fixedDates: true })
  })
  it('A to B to C while B is still scanning: B is dropped, only C counts', () => {
    const s = run(fixedWithA(), pick(1, B), pick(2, C), scanned(1, stats(1)), scanned(2, stats(2)))
    expect(s.draft).toMatchObject({ driveFolderId: C.id, driveStats: stats(2), fixedDates: true })
  })
  it('choosing the same folder again keeps the old data until the new scan lands', () => {
    const s = run(autoWithA(), pick(1, { id: A.id, name: 'A renamed' }))
    expect(s.draft).toMatchObject({ driveFolderName: 'A renamed', driveStats: stats() })
    expect(run(s, scanned(1, stats(5))).draft.driveStats).toEqual(stats(5))
  })
})

describe('late and foreign results', () => {
  it('a result of an older run, or after unlink, cancel or a newer failure, changes nothing', () => {
    const start = run(initialLinkState(base()), pick(1, A), pick(2, B))
    expect(run(start, scanned(1))).toBe(start)
    expect(run(start, failed(1))).toBe(start)
    expect(run(start, { type: 'progress', run: 1, at: 9, files: 5, bytes: 5 })).toBe(start)
    const unlinked = run(start, { type: 'unlink', view: start.draft })
    expect(run(unlinked, scanned(2))).toBe(unlinked)
    const cancelled = run(start, { type: 'cancel' })
    expect(run(cancelled, scanned(2))).toBe(cancelled)
  })
  it('a result is not applied to a draft that is linked to another folder', () => {
    const s = run(initialLinkState(base()), pick(1, A))
    const moved = run(s, { type: 'edit', update: (d) => ({ ...d, driveFolderId: B.id }) }, scanned(1))
    expect(moved.draft.driveFolderId).toBe(B.id)
    expect(moved.draft.driveStats).toBeUndefined()
  })
  it('a scan that was cancelled shows the cancelled failure and keeps the link', () => {
    const s = run(initialLinkState(base()), pick(1), { type: 'cancel' })
    expect(s.scan).toEqual({ phase: 'failed', kind: 'cancelled', limit: 0 })
    expect(s.draft.driveFolderId).toBe(A.id)
    expect(run(initialLinkState(base()), { type: 'cancel' }).scan).toEqual({ phase: 'idle' })
  })
})

describe('unlink', () => {
  it('takes the dates the form was showing, pins them, and forgets the folder and any scan', () => {
    const linked = run(initialLinkState(base({ driveFolderId: A.id, driveStats: stats(), fixedDates: false })), pick(1, A))
    const view = decideSave(linked.draft, base(), DEFAULT_SETTINGS).task
    const s = run(linked, { type: 'unlink', view })
    expect(s.draft).toEqual({ ...base(), start: view.start, end: view.end, fixedDates: true })
    expect(Object.keys(s.draft)).not.toContain('driveFolderId')
    expect(s.scan).toEqual({ phase: 'idle' })
  })
  it('a pick after unlink starts fresh and becomes automatic', () => {
    const s = run(initialLinkState(base({ driveFolderId: A.id, driveStats: stats(), fixedDates: true })), pick(1, B), { type: 'unlink', view: base() }, pick(2, C), scanned(2))
    expect(s.draft.fixedDates).toBe(false)
  })
})

describe('progress', () => {
  it('the visible numbers follow every update; the announced ones at most every 5 seconds', () => {
    let s = run(initialLinkState(base()), pick(1, A, 1000))
    const announced: number[] = []
    for (let i = 1; i <= 40; i++) {
      s = run(s, { type: 'progress', run: 1, at: 1000 + i * 500, files: i * 10, bytes: i })
      if (s.scan.phase !== 'running') throw new Error('stopped')
      expect(s.scan.files).toBe(i * 10)
      announced.push(s.scan.announced.value.files)
    }
    expect(new Set(announced).size).toBeLessThanOrEqual(5)
    expect(announced[0]).toBe(0)
    expect(announced.at(-1)).toBeGreaterThan(0)
  })
})

describe('a failure after a folder change tells the truth', () => {
  it('has no data exactly when the draft has no stats', () => {
    const changed = run(initialLinkState(base({ driveFolderId: A.id, driveStats: stats(), fixedDates: false })), pick(1, B), failed(1))
    expect(Boolean(changed.draft.driveStats)).toBe(false)
    const rescanFail = run(initialLinkState(base({ driveFolderId: A.id, driveStats: stats(), fixedDates: false })), { type: 'rescan', run: 1, at: 0 }, failed(1))
    expect(Boolean(rescanFail.draft.driveStats)).toBe(true)
  })
})
